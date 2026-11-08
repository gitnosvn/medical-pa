/**
 * Canales de recordatorio. Cada adaptador se desactiva solo si faltan sus
 * credenciales en .env: el sistema funciona igual sin ellos y registra el
 * recordatorio como OMITIDO. Los mensajes nunca contienen datos clínicos.
 */
import nodemailer from "nodemailer";

export interface MensajeRecordatorio {
  asunto: string;
  texto: string;
  /** Variables para plantillas de WhatsApp: [nombre, consultorio, fecha, hora]. */
  variables: [string, string, string, string];
}

export interface Adaptador {
  canal: "EMAIL" | "WHATSAPP";
  habilitado: boolean;
  /** Motivo de desactivación (para mostrarlo en Ajustes). */
  motivo?: string;
  enviar(destino: string, m: MensajeRecordatorio): Promise<void>;
}

export type Adaptadores = Record<"EMAIL" | "WHATSAPP", Adaptador>;

type Env = Record<string, string | undefined>;

const faltan = (env: Env, claves: string[]) => claves.filter((k) => !env[k]?.trim());

export function correoDesdeEnv(env: Env = process.env): Adaptador {
  const ausentes = faltan(env, ["SMTP_HOST", "SMTP_FROM"]);
  if (ausentes.length) {
    return {
      canal: "EMAIL",
      habilitado: false,
      motivo: `Faltan ${ausentes.join(", ")}`,
      enviar: async () => {
        throw new Error("Correo desactivado");
      },
    };
  }
  const puerto = Number(env.SMTP_PORT ?? 587);
  const transporte = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: puerto,
    secure: puerto === 465,
    requireTLS: puerto !== 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? "" } : undefined,
  });
  return {
    canal: "EMAIL",
    habilitado: true,
    enviar: async (destino, m) => {
      await transporte.sendMail({
        from: env.SMTP_FROM,
        to: destino,
        subject: m.asunto,
        text: m.texto,
      });
    },
  };
}

/** Teléfono peruano a formato internacional sin "+" (9 dígitos móviles → 51XXXXXXXXX). */
export function telefonoInternacional(telefono: string): string | null {
  const d = telefono.replace(/\D/g, "");
  if (/^9\d{8}$/.test(d)) return `51${d}`;
  if (/^519\d{8}$/.test(d)) return d;
  if (d.length >= 10 && d.length <= 15 && telefono.trim().startsWith("+")) return d;
  return null;
}

/**
 * WhatsApp Business Cloud API. Los mensajes iniciados por el consultorio exigen
 * una plantilla aprobada (WHATSAPP_PLANTILLA) con 4 variables:
 * nombre, consultorio, fecha y hora.
 */
export function whatsappDesdeEnv(env: Env = process.env, fetchFn: typeof fetch = fetch): Adaptador {
  const ausentes = faltan(env, ["WHATSAPP_API_URL", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID"]);
  if (ausentes.length) {
    return {
      canal: "WHATSAPP",
      habilitado: false,
      motivo: `Faltan ${ausentes.join(", ")}`,
      enviar: async () => {
        throw new Error("WhatsApp desactivado");
      },
    };
  }
  const url = `${env.WHATSAPP_API_URL!.replace(/\/$/, "")}/${env.WHATSAPP_PHONE_ID}/messages`;
  return {
    canal: "WHATSAPP",
    habilitado: true,
    enviar: async (destino, m) => {
      const to = telefonoInternacional(destino);
      if (!to) throw new Error("Teléfono no válido para WhatsApp");
      const r = await fetchFn(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "template",
          template: {
            name: env.WHATSAPP_PLANTILLA || "recordatorio_cita",
            language: { code: env.WHATSAPP_IDIOMA || "es" },
            components: [
              {
                type: "body",
                parameters: m.variables.map((text) => ({ type: "text", text })),
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) throw new Error(`WhatsApp respondió ${r.status}`);
    },
  };
}

export function adaptadoresDesdeEnv(env: Env = process.env): Adaptadores {
  return { EMAIL: correoDesdeEnv(env), WHATSAPP: whatsappDesdeEnv(env) };
}
