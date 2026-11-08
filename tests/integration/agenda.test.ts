import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { localAInstante, sumarDias } from "@/lib/agenda-fechas";
import { hoyISO } from "@/lib/formato";
import { ErrorPermiso, ErrorValidacion } from "@/server/contexto";
import {
  agregarEspera,
  atenderCita,
  cambiarEstadoCita,
  crearCita,
  descartarEspera,
  listarCitas,
  listarEspera,
  obtenerCita,
  reprogramarCita,
} from "@/server/datos/agenda";
import {
  agregarDiagnostico,
  descartarBorrador,
  firmarAtencion,
  guardarBorrador,
} from "@/server/datos/atenciones";
import {
  correoDesdeEnv,
  telefonoInternacional,
  whatsappDesdeEnv,
  type Adaptadores,
} from "@/server/recordatorios/adaptadores";
import { construirMensaje, procesarRecordatorios } from "@/server/recordatorios/recordatorios";
import { errorBd, idPaciente, prepararEntorno, ultimosEventos, type Entorno } from "./entorno";

let e: Entorno;
let pac: string;
let pac2: string;
const manana = sumarDias(hoyISO(), 1);
const pasado = sumarDias(hoyISO(), 2);

beforeAll(async () => {
  e = await prepararEntorno();
  pac = await idPaciente(e.admin, "HC-00002");
  pac2 = await idPaciente(e.admin, "HC-00003");
});
afterAll(async () => {
  await e?.cerrar();
});

const prof = () => e.usuarios.profesional.usuarioId;
const nueva = (hora: string, extra: Record<string, unknown> = {}, fecha = manana) =>
  crearCita(e.ctx("asistente"), {
    pacienteId: pac,
    profesionalId: prof(),
    fecha,
    hora,
    duracion: 30,
    motivo: "Control de presión",
    ...extra,
  });

async function estadoCita(id: string) {
  const [r] = await e.admin.$client<{ estado: string; atencion_id: string | null }[]>`
    SELECT estado, atencion_id FROM cita WHERE id = ${id}`;
  return r!;
}

describe("citas", () => {
  it("el asistente crea una cita en hora de Lima y queda auditada", async () => {
    const id = await nueva("09:00");
    const c = await obtenerCita(e.ctx("asistente"), id);
    expect(c.inicio.toISOString()).toBe(localAInstante(manana, "09:00").toISOString());
    expect(c.fin.getTime() - c.inicio.getTime()).toBe(30 * 60000);
    expect(c.estado).toBe("PROGRAMADA");
    const [ev] = await ultimosEventos(e.admin, 1);
    expect(ev).toMatchObject({ accion: "CITA_CREAR", paciente_id: pac });
  });

  it("la base impide solapes del mismo profesional y la app lo explica", async () => {
    await expect(nueva("09:15")).rejects.toThrow(/se cruza con otra cita/);
    // Contiguas sí: [09:00, 09:30) y [09:30, 10:00).
    await expect(nueva("09:30")).resolves.toBeTypeOf("string");
  });

  it("una cita cancelada libera el horario; cancelar exige motivo", async () => {
    const id = await nueva("11:00");
    await expect(cambiarEstadoCita(e.ctx("asistente"), id, "CANCELADA", "")).rejects.toThrow(
      ErrorValidacion,
    );
    await cambiarEstadoCita(e.ctx("asistente"), id, "CANCELADA", "El paciente viaja");
    await expect(nueva("11:00")).resolves.toBeTypeOf("string");
    // Las canceladas no aparecen por defecto.
    const { desde, hasta } = {
      desde: localAInstante(manana, "00:00"),
      hasta: localAInstante(pasado, "00:00"),
    };
    const lista = await listarCitas(e.ctx("asistente"), { desde, hasta });
    expect(lista.some((c) => c.id === id)).toBe(false);
    const todas = await listarCitas(e.ctx("asistente"), { desde, hasta, incluirCanceladas: true });
    expect(todas.find((c) => c.id === id)?.motivoCancelacion).toBe("El paciente viaja");
  });

  it("rechaza transiciones no permitidas", async () => {
    const id = await nueva("12:00");
    await cambiarEstadoCita(e.ctx("asistente"), id, "NO_ASISTIO");
    await expect(cambiarEstadoCita(e.ctx("asistente"), id, "CONFIRMADA")).rejects.toThrow(
      /No se puede pasar/,
    );
  });

  it("reprogramar mueve la cita y respeta los solapes", async () => {
    const id = await nueva("13:00");
    await reprogramarCita(e.ctx("asistente"), id, { fecha: pasado, hora: "08:00" });
    const c = await obtenerCita(e.ctx("asistente"), id);
    expect(c.inicio.toISOString()).toBe(localAInstante(pasado, "08:00").toISOString());
    await expect(
      reprogramarCita(e.ctx("asistente"), id, { fecha: manana, hora: "09:10" }),
    ).rejects.toThrow(/se cruza/);
  });

  it("las citas no se borran (ni siquiera el propietario)", async () => {
    const id = await nueva("14:00");
    expect(await errorBd(e.admin.execute(sql`DELETE FROM cita WHERE id = ${id}`))).toMatch(
      /no admite DELETE/,
    );
  });

  it("el administrador no accede a la agenda", async () => {
    await expect(
      listarCitas(e.ctx("admin"), { desde: new Date(0), hasta: new Date() }),
    ).rejects.toThrow(ErrorPermiso);
  });
});

describe("flujo de consulta desde la cita", () => {
  it("llegó → atender crea el borrador; firmar marca la cita atendida", async () => {
    const id = await nueva("15:00", {}, hoyISO());
    await cambiarEstadoCita(e.ctx("asistente"), id, "EN_ESPERA");
    // El asistente no puede atender (no escribe historia clínica).
    await expect(atenderCita(e.ctx("asistente"), id)).rejects.toThrow(ErrorPermiso);
    const atencionId = await atenderCita(e.ctx("profesional"), id);
    expect(await estadoCita(id)).toEqual({ estado: "EN_ATENCION", atencion_id: atencionId });
    // Atender de nuevo reabre el mismo borrador.
    expect(await atenderCita(e.ctx("profesional"), id)).toBe(atencionId);
    await guardarBorrador(e.ctx("profesional"), atencionId, { motivo: "Control" });
    await agregarDiagnostico(e.ctx("profesional"), atencionId, { cie10: "I10", tipo: "R" });
    await firmarAtencion(e.ctx("profesional"), atencionId);
    expect((await estadoCita(id)).estado).toBe("ATENDIDA");
  });

  it("descartar el borrador devuelve la cita a «llegó»", async () => {
    const id = await nueva("16:00", {}, hoyISO());
    const atencionId = await atenderCita(e.ctx("profesional"), id);
    await descartarBorrador(e.ctx("profesional"), atencionId, "Abierta por error");
    expect(await estadoCita(id)).toEqual({ estado: "EN_ESPERA", atencion_id: null });
  });
});

describe("lista de espera", () => {
  it("agregar, dar cita (pasa a CITADO) y descartar con motivo", async () => {
    const a = await agregarEspera(e.ctx("asistente"), {
      pacienteId: pac2,
      motivo: "Primera consulta",
      prioridad: "ALTA",
      preferencia: "mañanas",
    });
    const b = await agregarEspera(e.ctx("asistente"), { pacienteId: pac, motivo: "Control" });
    const lista = await listarEspera(e.ctx("asistente"));
    expect(lista[0]?.id).toBe(a); // la prioridad alta va primero
    const citaId = await crearCita(e.ctx("asistente"), {
      pacienteId: pac2,
      profesionalId: prof(),
      fecha: pasado,
      hora: "17:00",
      esperaId: a,
    });
    const [r] = await e.admin.$client<{ estado: string; cita_id: string }[]>`
      SELECT estado, cita_id FROM lista_espera WHERE id = ${a}`;
    expect(r).toEqual({ estado: "CITADO", cita_id: citaId });
    await expect(descartarEspera(e.ctx("asistente"), b, "")).rejects.toThrow(ErrorValidacion);
    await descartarEspera(e.ctx("asistente"), b, "Ya no lo necesita");
    expect((await listarEspera(e.ctx("asistente"))).map((x) => x.id)).not.toContain(b);
  });
});

describe("recordatorios (sin datos clínicos)", () => {
  const enviados: { canal: string; destino: string; texto: string }[] = [];
  const falso = (canal: "EMAIL" | "WHATSAPP", habilitado = true, falla = false) => ({
    canal,
    habilitado,
    motivo: habilitado ? undefined : "Faltan credenciales",
    enviar: vi.fn(async (destino: string, m: { texto: string }) => {
      if (falla) throw new Error("SMTP caído");
      enviados.push({ canal, destino, texto: m.texto });
    }),
  });

  async function activar(canal: "EMAIL" | "WHATSAPP" | "NINGUNO", consentido = true) {
    await e.admin
      .$client`UPDATE configuracion SET recordatorios_activos = true, recordatorio_horas_antes = 24`;
    await e.admin.$client`
      UPDATE paciente SET recordatorio_canal = ${canal},
        recordatorio_consentido_en = ${consentido ? new Date().toISOString() : null},
        email = 'paciente.ficticio@ejemplo.invalid'
      WHERE id = ${pac}`;
  }
  const recordatorios = (citaId: string) =>
    e.admin.$client<{ estado: string; canal: string; intentos: number; detalle: string | null }[]>`
      SELECT estado, canal, intentos, detalle FROM recordatorio WHERE cita_id = ${citaId}`;

  it("sin consentimiento del paciente no se programa nada", async () => {
    await activar("EMAIL", false);
    const id = await nueva("07:00", {}, sumarDias(hoyISO(), 3));
    expect(await recordatorios(id)).toEqual([]);
  });

  it("con consentimiento se envía el mensaje, que no incluye el motivo de la cita", async () => {
    await activar("EMAIL");
    const id = await nueva("07:30", { motivo: "Resultado de VIH" }, sumarDias(hoyISO(), 3));
    expect(await recordatorios(id)).toMatchObject([{ estado: "PENDIENTE", canal: "EMAIL" }]);
    const ad: Adaptadores = { EMAIL: falso("EMAIL"), WHATSAPP: falso("WHATSAPP") };
    const futuro = new Date(localAInstante(sumarDias(hoyISO(), 3), "07:30").getTime() - 3600000);
    const r = await procesarRecordatorios(e.app, ad, futuro);
    expect(r.enviados).toBeGreaterThanOrEqual(1);
    const m = enviados.at(-1)!;
    expect(m.destino).toBe("paciente.ficticio@ejemplo.invalid");
    expect(m.texto).toMatch(/Le recordamos su cita/);
    expect(m.texto).not.toMatch(/VIH|presión|Control/i);
    expect((await recordatorios(id))[0]?.estado).toBe("ENVIADO");
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({ accion: "RECORDATORIO_ENVIADO" });
  });

  it("canal sin credenciales: OMITIDO; errores: reintenta y luego ERROR", async () => {
    await activar("WHATSAPP");
    const id = await nueva("08:00", {}, sumarDias(hoyISO(), 4));
    let futuro = new Date(localAInstante(sumarDias(hoyISO(), 4), "08:00").getTime() - 3 * 3600000);
    await procesarRecordatorios(
      e.app,
      { EMAIL: falso("EMAIL"), WHATSAPP: falso("WHATSAPP", false) },
      futuro,
    );
    expect((await recordatorios(id))[0]).toMatchObject({ estado: "OMITIDO" });
    expect((await recordatorios(id))[0]?.detalle).toMatch(/Canal desactivado/);

    await activar("EMAIL");
    const id2 = await nueva("08:30", {}, sumarDias(hoyISO(), 4));
    const roto = { EMAIL: falso("EMAIL", true, true), WHATSAPP: falso("WHATSAPP") };
    for (let i = 0; i < 3; i++) {
      await procesarRecordatorios(e.app, roto, futuro);
      futuro = new Date(futuro.getTime() + 16 * 60000);
    }
    expect((await recordatorios(id2))[0]).toMatchObject({ estado: "ERROR", intentos: 3 });
  });

  it("cancelar la cita cancela el recordatorio pendiente", async () => {
    await activar("EMAIL");
    const id = await nueva("09:00", {}, sumarDias(hoyISO(), 5));
    await cambiarEstadoCita(e.ctx("asistente"), id, "CANCELADA", "Reprogramará");
    expect((await recordatorios(id))[0]?.estado).toBe("CANCELADO");
  });

  it("construirMensaje solo usa nombre de pila, consultorio, fecha y hora", () => {
    const m = construirMensaje({
      nombres: "María José",
      consultorio: "Consultorio Demo",
      telefonoConsultorio: "999 000 111",
      inicio: localAInstante("2026-11-09", "10:30"),
    });
    expect(m.texto).toBe(
      "Hola María. Le recordamos su cita en Consultorio Demo el lunes, 9 de noviembre a las 10:30. Si no puede asistir, llame al 999 000 111.",
    );
    expect(m.variables).toEqual(["María", "Consultorio Demo", "lunes, 9 de noviembre", "10:30"]);
  });

  it("los adaptadores se desactivan si faltan credenciales", () => {
    expect(correoDesdeEnv({}).habilitado).toBe(false);
    expect(correoDesdeEnv({}).motivo).toMatch(/SMTP_HOST/);
    expect(whatsappDesdeEnv({}).habilitado).toBe(false);
    expect(
      correoDesdeEnv({ SMTP_HOST: "smtp.ejemplo.invalid", SMTP_FROM: "a@b.invalid" }).habilitado,
    ).toBe(true);
  });

  it("WhatsApp envía una plantilla con 4 variables y el teléfono en formato internacional", async () => {
    const llamadas: { url: string; body: unknown; auth: string | null }[] = [];
    const fetchFalso = (async (url: string, init: RequestInit) => {
      llamadas.push({
        url,
        body: JSON.parse(String(init.body)),
        auth: new Headers(init.headers).get("authorization"),
      });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const w = whatsappDesdeEnv(
      {
        WHATSAPP_API_URL: "https://graph.ejemplo.invalid/v21.0/",
        WHATSAPP_TOKEN: "token-ficticio",
        WHATSAPP_PHONE_ID: "123",
      },
      fetchFalso,
    );
    await w.enviar("999 000 111", {
      asunto: "",
      texto: "",
      variables: ["Ana", "Demo", "lunes", "10:00"],
    });
    expect(llamadas[0]?.url).toBe("https://graph.ejemplo.invalid/v21.0/123/messages");
    expect(llamadas[0]?.auth).toBe("Bearer token-ficticio");
    expect(llamadas[0]?.body).toMatchObject({
      to: "51999000111",
      type: "template",
      template: { name: "recordatorio_cita", language: { code: "es" } },
    });
    expect(telefonoInternacional("12345")).toBeNull();
  });
});
