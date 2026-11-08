import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { cita, configuracion, paciente, recordatorio } from "@/db/schema";
import { fechaLarga, instanteALocal } from "@/lib/agenda-fechas";
import { auditar } from "../contexto";
import type { Adaptadores, MensajeRecordatorio } from "./adaptadores";

const ESTADOS_ACTIVOS = ["PROGRAMADA", "CONFIRMADA"] as const;
export const MAX_INTENTOS = 3;
const REINTENTO_MINUTOS = 15;

/**
 * Mensaje de recordatorio. Solo nombre de pila, consultorio, fecha y hora:
 * nunca el motivo de la cita ni datos clínicos.
 */
export function construirMensaje(d: {
  nombres: string;
  consultorio: string;
  telefonoConsultorio: string | null;
  inicio: Date;
}): MensajeRecordatorio {
  const { fecha, hora } = instanteALocal(d.inicio);
  const nombre = d.nombres.split(/\s+/)[0] ?? d.nombres;
  const dia = fechaLarga(fecha);
  const contacto = d.telefonoConsultorio
    ? ` Si no puede asistir, llame al ${d.telefonoConsultorio}.`
    : "";
  return {
    asunto: `Recordatorio de cita · ${d.consultorio}`,
    texto: `Hola ${nombre}. Le recordamos su cita en ${d.consultorio} el ${dia} a las ${hora}.${contacto}`,
    variables: [nombre, d.consultorio, dia, hora],
  };
}

/**
 * (Re)programa el recordatorio de una cita según la configuración y el
 * consentimiento del paciente. Si no corresponde, cancela el pendiente.
 */
export async function programarRecordatorio(db: Db, citaId: string): Promise<void> {
  const [f] = await db
    .select({
      inicio: cita.inicio,
      estado: cita.estado,
      canal: paciente.recordatorioCanal,
      consentido: paciente.recordatorioConsentidoEn,
    })
    .from(cita)
    .innerJoin(paciente, eq(paciente.id, cita.pacienteId))
    .where(eq(cita.id, citaId));
  const [conf] = await db
    .select({
      activos: configuracion.recordatoriosActivos,
      horas: configuracion.recordatorioHorasAntes,
    })
    .from(configuracion)
    .limit(1);
  const corresponde =
    f &&
    conf?.activos &&
    f.canal !== "NINGUNO" &&
    f.consentido &&
    (ESTADOS_ACTIVOS as readonly string[]).includes(f.estado) &&
    f.inicio > new Date();

  await db
    .update(recordatorio)
    .set({ estado: "CANCELADO", actualizadoEn: sql`now()` })
    .where(
      and(
        eq(recordatorio.citaId, citaId),
        eq(recordatorio.estado, "PENDIENTE"),
        corresponde ? sql`${recordatorio.canal} <> ${f.canal}` : sql`true`,
      ),
    );
  if (!corresponde) return;
  const programado = new Date(Math.max(Date.now(), f.inicio.getTime() - conf.horas * 3600 * 1000));
  await db
    .insert(recordatorio)
    .values({ citaId, canal: f.canal as "EMAIL" | "WHATSAPP", programadoPara: programado })
    .onConflictDoUpdate({
      target: [recordatorio.citaId, recordatorio.canal],
      set: {
        programadoPara: programado,
        estado: "PENDIENTE",
        intentos: 0,
        enviadoEn: null,
        detalle: null,
        actualizadoEn: sql`now()`,
      },
    });
}

export interface ResultadoProceso {
  enviados: number;
  omitidos: number;
  errores: number;
  cancelados: number;
}

/**
 * Envía los recordatorios vencidos. Cada uno se procesa en su propia
 * transacción con FOR UPDATE SKIP LOCKED (seguro con varios procesos).
 */
export async function procesarRecordatorios(
  db: Db,
  adaptadores: Adaptadores,
  ahora: Date = new Date(),
  limite = 50,
): Promise<ResultadoProceso> {
  const r: ResultadoProceso = { enviados: 0, omitidos: 0, errores: 0, cancelados: 0 };
  const [conf] = await db
    .select({ nombre: configuracion.nombreConsultorio, telefono: configuracion.telefono })
    .from(configuracion)
    .limit(1);
  const ids = await db
    .select({ id: recordatorio.id })
    .from(recordatorio)
    .where(and(eq(recordatorio.estado, "PENDIENTE"), lte(recordatorio.programadoPara, ahora)))
    .orderBy(recordatorio.programadoPara)
    .limit(limite);

  for (const { id } of ids) {
    await db.transaction(async (tx) => {
      const [fila] = await tx
        .select({
          r: recordatorio,
          inicio: cita.inicio,
          estadoCita: cita.estado,
          pacienteId: paciente.id,
          nombres: paciente.nombres,
          email: paciente.email,
          telefono: paciente.telefono,
          canalPaciente: paciente.recordatorioCanal,
          consentido: paciente.recordatorioConsentidoEn,
        })
        .from(recordatorio)
        .innerJoin(cita, eq(cita.id, recordatorio.citaId))
        .innerJoin(paciente, eq(paciente.id, cita.pacienteId))
        .where(and(eq(recordatorio.id, id), eq(recordatorio.estado, "PENDIENTE")))
        .for("update", { of: recordatorio, skipLocked: true });
      if (!fila) return;

      const marcar = (estado: "ENVIADO" | "OMITIDO" | "CANCELADO" | "ERROR", detalle?: string) =>
        tx
          .update(recordatorio)
          .set({
            estado,
            detalle: detalle ?? null,
            enviadoEn: estado === "ENVIADO" ? ahora : null,
            actualizadoEn: sql`now()`,
          })
          .where(eq(recordatorio.id, id));

      if (
        !(ESTADOS_ACTIVOS as readonly string[]).includes(fila.estadoCita) ||
        fila.inicio <= ahora ||
        !fila.consentido ||
        fila.canalPaciente !== fila.r.canal
      ) {
        await marcar("CANCELADO", "La cita ya no está activa o se retiró el consentimiento");
        r.cancelados++;
        return;
      }
      const adaptador = adaptadores[fila.r.canal as "EMAIL" | "WHATSAPP"];
      if (!adaptador.habilitado) {
        await marcar("OMITIDO", `Canal desactivado: ${adaptador.motivo ?? "sin credenciales"}`);
        r.omitidos++;
        return;
      }
      const destino = fila.r.canal === "EMAIL" ? fila.email : fila.telefono;
      if (!destino) {
        await marcar("OMITIDO", "El paciente no tiene destino para este canal");
        r.omitidos++;
        return;
      }
      const mensaje = construirMensaje({
        nombres: fila.nombres,
        consultorio: conf?.nombre ?? "el consultorio",
        telefonoConsultorio: conf?.telefono ?? null,
        inicio: fila.inicio,
      });
      try {
        await adaptador.enviar(destino, mensaje);
        await marcar("ENVIADO");
        r.enviados++;
        await auditar(tx as unknown as Db, null, "tareas", {
          accion: "RECORDATORIO_ENVIADO",
          entidad: "cita",
          entidadId: fila.r.citaId,
          pacienteId: fila.pacienteId,
          detalle: { canal: fila.r.canal },
        });
      } catch (e) {
        const intentos = fila.r.intentos + 1;
        const detalle = (e instanceof Error ? e.message : "Error desconocido").slice(0, 200);
        await tx
          .update(recordatorio)
          .set(
            intentos >= MAX_INTENTOS
              ? { estado: "ERROR", intentos, detalle, actualizadoEn: sql`now()` }
              : {
                  intentos,
                  detalle,
                  programadoPara: new Date(ahora.getTime() + REINTENTO_MINUTOS * 60000),
                  actualizadoEn: sql`now()`,
                },
          )
          .where(eq(recordatorio.id, id));
        r.errores++;
      }
    });
  }
  return r;
}

/** Cancela los recordatorios pendientes de varias citas (al cancelar o reprogramar). */
export async function cancelarRecordatorios(db: Db, citaIds: string[]): Promise<void> {
  if (!citaIds.length) return;
  await db
    .update(recordatorio)
    .set({ estado: "CANCELADO", actualizadoEn: sql`now()` })
    .where(and(inArray(recordatorio.citaId, citaIds), eq(recordatorio.estado, "PENDIENTE")));
}
