import { and, asc, desc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { cita, configuracion, listaEspera, paciente, recordatorio, usuario } from "@/db/schema";
import { esFechaIso, esHora, horaLocal, localAInstante, rangoDias } from "@/lib/agenda-fechas";
import { hoyISO, nombreCompleto } from "@/lib/formato";
import { auditarCtx, ErrorNoEncontrado, ErrorValidacion, exigir, type Contexto } from "../contexto";
import { cancelarRecordatorios, programarRecordatorio } from "../recordatorios/recordatorios";
import { crearBorrador } from "./atenciones";
import { validar } from "./pacientes";

export type EstadoCita = (typeof cita.$inferSelect)["estado"];

export const ETIQUETA_ESTADO_CITA: Record<EstadoCita, string> = {
  PROGRAMADA: "Programada",
  CONFIRMADA: "Confirmada",
  EN_ESPERA: "Llegó",
  EN_ATENCION: "En atención",
  ATENDIDA: "Atendida",
  NO_ASISTIO: "No asistió",
  CANCELADA: "Cancelada",
};

/** Transiciones permitidas desde la interfaz (EN_ATENCION y ATENDIDA las fija el flujo clínico). */
export const TRANSICIONES: Record<EstadoCita, EstadoCita[]> = {
  PROGRAMADA: ["CONFIRMADA", "EN_ESPERA", "NO_ASISTIO", "CANCELADA"],
  CONFIRMADA: ["EN_ESPERA", "NO_ASISTIO", "CANCELADA"],
  EN_ESPERA: ["NO_ASISTIO", "CANCELADA"],
  EN_ATENCION: [],
  ATENDIDA: [],
  NO_ASISTIO: [],
  CANCELADA: [],
};

const REPROGRAMABLES: EstadoCita[] = ["PROGRAMADA", "CONFIRMADA"];

/** Código de error de PostgreSQL (Drizzle lo envuelve en `cause`). */
function codigoBd(e: unknown): string | undefined {
  const x = e as { code?: string; cause?: { code?: string } };
  return x?.code ?? x?.cause?.code;
}

const textoOpc = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();

const horarioEsquema = z.object({
  fecha: z.string().refine(esFechaIso, "Fecha no válida"),
  hora: z.string().refine(esHora, "Hora no válida"),
  duracion: z.coerce
    .number({ message: "Duración no válida" })
    .int()
    .min(5, "Mínimo 5 minutos")
    .max(480, "Máximo 8 horas")
    .optional(),
});

export const citaEsquema = horarioEsquema.extend({
  pacienteId: z.uuid({ message: "Elige un paciente" }),
  profesionalId: z.uuid({ message: "Elige un profesional" }),
  motivo: textoOpc(200),
  notas: textoOpc(1000),
  esperaId: z
    .union([z.literal(""), z.uuid()])
    .transform((v) => v || null)
    .nullish(),
});

async function duracionDefecto(ctx: Contexto): Promise<number> {
  const [c] = await ctx.db
    .select({ d: configuracion.duracionCitaMinutos })
    .from(configuracion)
    .limit(1);
  return c?.d ?? 20;
}

async function exigirProfesionalActivo(ctx: Contexto, id: string) {
  const [u] = await ctx.db
    .select({ roles: usuario.roles, activo: usuario.activo })
    .from(usuario)
    .where(eq(usuario.id, id));
  if (!u || !u.activo || !u.roles.includes("PROFESIONAL")) {
    throw new ErrorValidacion("Revisa los campos marcados.", {
      profesionalId: "Profesional no válido",
    });
  }
}

function errorSolape(e: unknown): never {
  if (codigoBd(e) === "23P01") {
    throw new ErrorValidacion("El horario se cruza con otra cita de ese profesional.", {
      hora: "Horario ocupado",
    });
  }
  throw e;
}

export async function crearCita(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "agenda.gestionar", { accion: "CITA_CREAR" });
  const c = validar(citaEsquema, entrada);
  await exigirProfesionalActivo(ctx, c.profesionalId);
  const inicio = localAInstante(c.fecha, c.hora);
  const fin = new Date(inicio.getTime() + (c.duracion ?? (await duracionDefecto(ctx))) * 60000);
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, c.pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");

  let id = "";
  try {
    id = await ctx.db.transaction(async (tx) => {
      const [fila] = await tx
        .insert(cita)
        .values({
          pacienteId: c.pacienteId,
          profesionalId: c.profesionalId,
          inicio,
          fin,
          motivo: c.motivo ?? null,
          notas: c.notas ?? null,
          creadoPor: ctx.usuario.id,
        })
        .returning({ id: cita.id });
      if (c.esperaId) {
        const r = await tx
          .update(listaEspera)
          .set({
            estado: "CITADO",
            citaId: fila!.id,
            resueltoEn: sql`now()`,
            actualizadoEn: sql`now()`,
          })
          .where(
            and(
              eq(listaEspera.id, c.esperaId),
              eq(listaEspera.pacienteId, c.pacienteId),
              eq(listaEspera.estado, "PENDIENTE"),
            ),
          )
          .returning({ id: listaEspera.id });
        if (!r.length)
          throw new ErrorValidacion("La solicitud de la lista de espera ya no está pendiente.");
      }
      return fila!.id;
    });
  } catch (e) {
    errorSolape(e);
  }
  await programarRecordatorio(ctx.db, id);
  await auditarCtx(ctx, {
    accion: "CITA_CREAR",
    entidad: "cita",
    entidadId: id,
    pacienteId: c.pacienteId,
    detalle: { inicio: inicio.toISOString(), deEspera: !!c.esperaId },
  });
  return id;
}

async function cargarCita(ctx: Contexto, id: string) {
  const [c] = await ctx.db.select().from(cita).where(eq(cita.id, id));
  if (!c) throw new ErrorNoEncontrado("Cita");
  return c;
}

export async function reprogramarCita(ctx: Contexto, id: string, entrada: unknown): Promise<void> {
  const c = await cargarCita(ctx, id);
  await exigir(ctx, "agenda.gestionar", {
    accion: "CITA_REPROGRAMAR",
    entidad: "cita",
    entidadId: id,
    pacienteId: c.pacienteId,
  });
  if (!REPROGRAMABLES.includes(c.estado)) {
    throw new ErrorValidacion("Solo se reprograman citas programadas o confirmadas.");
  }
  const h = validar(horarioEsquema, entrada);
  const inicio = localAInstante(h.fecha, h.hora);
  const duracion = h.duracion ?? Math.round((c.fin.getTime() - c.inicio.getTime()) / 60000);
  const fin = new Date(inicio.getTime() + duracion * 60000);
  try {
    await ctx.db
      .update(cita)
      .set({ inicio, fin, estado: "PROGRAMADA", actualizadoEn: sql`now()` })
      .where(eq(cita.id, id));
  } catch (e) {
    errorSolape(e);
  }
  await programarRecordatorio(ctx.db, id);
  await auditarCtx(ctx, {
    accion: "CITA_REPROGRAMAR",
    entidad: "cita",
    entidadId: id,
    pacienteId: c.pacienteId,
    detalle: { antes: c.inicio.toISOString(), despues: inicio.toISOString() },
  });
}

export async function cambiarEstadoCita(
  ctx: Contexto,
  id: string,
  estado: EstadoCita,
  motivo?: string,
): Promise<void> {
  const c = await cargarCita(ctx, id);
  await exigir(ctx, "agenda.gestionar", {
    accion: "CITA_ESTADO",
    entidad: "cita",
    entidadId: id,
    pacienteId: c.pacienteId,
  });
  if (!TRANSICIONES[c.estado].includes(estado)) {
    throw new ErrorValidacion(
      `No se puede pasar de «${ETIQUETA_ESTADO_CITA[c.estado]}» a «${ETIQUETA_ESTADO_CITA[estado]}».`,
    );
  }
  const m = motivo?.trim() ?? "";
  if (estado === "CANCELADA" && m.length < 3) {
    throw new ErrorValidacion("Indica el motivo de la cancelación.", {
      motivo: "Motivo obligatorio",
    });
  }
  await ctx.db
    .update(cita)
    .set({
      estado,
      motivoCancelacion: estado === "CANCELADA" ? m.slice(0, 300) : c.motivoCancelacion,
      llegadaEn: estado === "EN_ESPERA" ? sql`now()` : c.llegadaEn,
      actualizadoEn: sql`now()`,
    })
    .where(and(eq(cita.id, id), eq(cita.estado, c.estado)));
  if (estado === "CANCELADA" || estado === "NO_ASISTIO" || estado === "EN_ESPERA") {
    await cancelarRecordatorios(ctx.db, [id]);
  }
  await auditarCtx(ctx, {
    accion: "CITA_ESTADO",
    entidad: "cita",
    entidadId: id,
    pacienteId: c.pacienteId,
    detalle: { de: c.estado, a: estado, ...(m ? { motivo: m.slice(0, 300) } : {}) },
  });
}

/**
 * «Atender»: crea (o reabre) el borrador de atención de la cita y la marca
 * EN_ATENCION. Al firmar la atención, la cita pasa a ATENDIDA.
 */
export async function atenderCita(ctx: Contexto, id: string): Promise<string> {
  const c = await cargarCita(ctx, id);
  await exigir(ctx, "clinico.escribir", {
    accion: "CITA_ATENDER",
    entidad: "cita",
    entidadId: id,
    pacienteId: c.pacienteId,
  });
  if (c.atencionId) return c.atencionId;
  if (!["PROGRAMADA", "CONFIRMADA", "EN_ESPERA"].includes(c.estado)) {
    throw new ErrorValidacion("Esta cita ya no admite atención.");
  }
  const atencionId = await crearBorrador(ctx, c.pacienteId, "CONSULTA");
  await ctx.db
    .update(cita)
    .set({
      estado: "EN_ATENCION",
      atencionId,
      llegadaEn: c.llegadaEn ?? sql`now()`,
      actualizadoEn: sql`now()`,
    })
    .where(eq(cita.id, id));
  await cancelarRecordatorios(ctx.db, [id]);
  await auditarCtx(ctx, {
    accion: "CITA_ATENDER",
    entidad: "cita",
    entidadId: id,
    pacienteId: c.pacienteId,
    detalle: { atencionId },
  });
  return atencionId;
}

export const admisionEsquema = z.object({
  pacienteId: z.uuid({ message: "Elige un paciente" }),
  profesionalId: z.uuid({ message: "Elige un profesional" }),
  motivo: textoOpc(200),
  notas: textoOpc(1000),
});

/**
 * Admisión sin cita: el paciente llega sin reserva y pasa directamente a la
 * sala de espera («Llegó») del profesional elegido. Queda como una cita con
 * `sinReserva`, que no bloquea horario ni genera recordatorios.
 */
export async function admitirSinCita(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "agenda.gestionar", { accion: "ADMISION_SIN_CITA" });
  const a = validar(admisionEsquema, entrada);
  await exigirProfesionalActivo(ctx, a.profesionalId);
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, a.pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");

  // Evita duplicados: ya está en el consultorio o tiene cita hoy.
  const { desde, hasta } = rangoDias(hoyISO());
  const hoy = await ctx.db
    .select({ id: cita.id, estado: cita.estado, inicio: cita.inicio, sinReserva: cita.sinReserva })
    .from(cita)
    .where(
      and(
        eq(cita.pacienteId, a.pacienteId),
        gte(cita.inicio, desde),
        lt(cita.inicio, hasta),
        inArray(cita.estado, ["PROGRAMADA", "CONFIRMADA", "EN_ESPERA", "EN_ATENCION"]),
      ),
    );
  const presente = hoy.find((c) => c.estado === "EN_ESPERA" || c.estado === "EN_ATENCION");
  if (presente) {
    throw new ErrorValidacion(
      "El paciente ya está en el consultorio (sala de espera o en atención).",
    );
  }
  const reservada = hoy.find((c) => c.estado === "PROGRAMADA" || c.estado === "CONFIRMADA");
  if (reservada) {
    throw new ErrorValidacion(
      `El paciente tiene cita hoy a las ${horaLocal(reservada.inicio)}: marca «Llegó» en esa cita.`,
    );
  }

  const inicio = new Date();
  const fin = new Date(inicio.getTime() + (await duracionDefecto(ctx)) * 60000);
  const [fila] = await ctx.db
    .insert(cita)
    .values({
      pacienteId: a.pacienteId,
      profesionalId: a.profesionalId,
      inicio,
      fin,
      estado: "EN_ESPERA",
      llegadaEn: inicio,
      sinReserva: true,
      motivo: a.motivo ?? null,
      notas: a.notas ?? null,
      creadoPor: ctx.usuario.id,
    })
    .returning({ id: cita.id });
  await auditarCtx(ctx, {
    accion: "ADMISION_SIN_CITA",
    entidad: "cita",
    entidadId: fila!.id,
    pacienteId: a.pacienteId,
    detalle: { profesionalId: a.profesionalId },
  });
  return fila!.id;
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

export interface CitaVista {
  id: string;
  inicio: Date;
  fin: Date;
  estado: EstadoCita;
  motivo: string | null;
  notas: string | null;
  atencionId: string | null;
  pacienteId: string;
  paciente: string;
  nhc: string;
  telefono: string | null;
  profesionalId: string;
  profesional: string;
  motivoCancelacion: string | null;
  /** Admisión sin cita (llegó sin reserva). */
  sinReserva: boolean;
  llegadaEn: Date | null;
}

const columnasCita = {
  id: cita.id,
  inicio: cita.inicio,
  fin: cita.fin,
  estado: cita.estado,
  motivo: cita.motivo,
  notas: cita.notas,
  atencionId: cita.atencionId,
  motivoCancelacion: cita.motivoCancelacion,
  sinReserva: cita.sinReserva,
  llegadaEn: cita.llegadaEn,
  pacienteId: paciente.id,
  nombres: paciente.nombres,
  apellido1: paciente.apellido1,
  apellido2: paciente.apellido2,
  nhc: paciente.nhc,
  telefono: paciente.telefono,
  profesionalId: usuario.id,
  profesional: usuario.nombre,
};

type FilaCita = {
  [K in keyof typeof columnasCita]: (typeof columnasCita)[K]["_"]["data"] | null;
};

function aVista(f: FilaCita): CitaVista {
  return {
    id: f.id!,
    inicio: f.inicio!,
    fin: f.fin!,
    estado: f.estado!,
    motivo: f.motivo,
    notas: f.notas,
    atencionId: f.atencionId,
    motivoCancelacion: f.motivoCancelacion,
    sinReserva: f.sinReserva ?? false,
    llegadaEn: f.llegadaEn,
    pacienteId: f.pacienteId!,
    paciente: nombreCompleto({
      nombres: f.nombres!,
      apellido1: f.apellido1!,
      apellido2: f.apellido2,
    }),
    nhc: f.nhc!,
    telefono: f.telefono,
    profesionalId: f.profesionalId!,
    profesional: f.profesional!,
  };
}

/** Citas en un rango [desde, hasta). Las canceladas se incluyen solo si se piden. */
export async function listarCitas(
  ctx: Contexto,
  f: { desde: Date; hasta: Date; profesionalId?: string | null; incluirCanceladas?: boolean },
): Promise<CitaVista[]> {
  await exigir(ctx, "agenda.leer", { accion: "AGENDA_LEER" });
  const filas = await ctx.db
    .select(columnasCita)
    .from(cita)
    .innerJoin(paciente, eq(paciente.id, cita.pacienteId))
    .innerJoin(usuario, eq(usuario.id, cita.profesionalId))
    .where(
      and(
        gte(cita.inicio, f.desde),
        lt(cita.inicio, f.hasta),
        f.profesionalId ? eq(cita.profesionalId, f.profesionalId) : undefined,
        f.incluirCanceladas ? undefined : ne(cita.estado, "CANCELADA"),
      ),
    )
    .orderBy(asc(cita.inicio));
  return filas.map(aVista);
}

export async function obtenerCita(ctx: Contexto, id: string) {
  await exigir(ctx, "agenda.leer", { accion: "CITA_LEER", entidad: "cita", entidadId: id });
  const [f] = await ctx.db
    .select(columnasCita)
    .from(cita)
    .innerJoin(paciente, eq(paciente.id, cita.pacienteId))
    .innerJoin(usuario, eq(usuario.id, cita.profesionalId))
    .where(eq(cita.id, id));
  if (!f) throw new ErrorNoEncontrado("Cita");
  const recordatorios = await ctx.db
    .select({
      canal: recordatorio.canal,
      estado: recordatorio.estado,
      programadoPara: recordatorio.programadoPara,
      enviadoEn: recordatorio.enviadoEn,
      detalle: recordatorio.detalle,
    })
    .from(recordatorio)
    .where(eq(recordatorio.citaId, id));
  return { ...aVista(f), recordatorios };
}

export async function citasPaciente(ctx: Contexto, pacienteId: string): Promise<CitaVista[]> {
  await exigir(ctx, "agenda.leer", { accion: "AGENDA_LEER", pacienteId });
  const filas = await ctx.db
    .select(columnasCita)
    .from(cita)
    .innerJoin(paciente, eq(paciente.id, cita.pacienteId))
    .innerJoin(usuario, eq(usuario.id, cita.profesionalId))
    .where(eq(cita.pacienteId, pacienteId))
    .orderBy(desc(cita.inicio))
    .limit(100);
  return filas.map(aVista);
}

export async function profesionalesActivos(ctx: Contexto) {
  return ctx.db
    .select({ id: usuario.id, nombre: usuario.nombre })
    .from(usuario)
    .where(and(eq(usuario.activo, true), sql`'PROFESIONAL' = ANY(${usuario.roles})`))
    .orderBy(asc(usuario.nombre));
}

// ---------------------------------------------------------------------------
// Lista de espera
// ---------------------------------------------------------------------------

export const esperaEsquema = z.object({
  pacienteId: z.uuid({ message: "Elige un paciente" }),
  motivo: z.string().trim().min(3, "Indica el motivo").max(300),
  prioridad: z.enum(["NORMAL", "ALTA"]).default("NORMAL"),
  preferencia: textoOpc(200),
});

export async function agregarEspera(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "agenda.gestionar", { accion: "ESPERA_AGREGAR" });
  const e = validar(esperaEsquema, entrada);
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, e.pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");
  const [fila] = await ctx.db
    .insert(listaEspera)
    .values({
      pacienteId: e.pacienteId,
      motivo: e.motivo,
      prioridad: e.prioridad,
      preferencia: e.preferencia ?? null,
      creadoPor: ctx.usuario.id,
    })
    .returning({ id: listaEspera.id });
  await auditarCtx(ctx, {
    accion: "ESPERA_AGREGAR",
    entidad: "lista_espera",
    entidadId: fila!.id,
    pacienteId: e.pacienteId,
  });
  return fila!.id;
}

export async function descartarEspera(ctx: Contexto, id: string, motivo: string) {
  const [e] = await ctx.db.select().from(listaEspera).where(eq(listaEspera.id, id));
  if (!e) throw new ErrorNoEncontrado("Solicitud");
  await exigir(ctx, "agenda.gestionar", {
    accion: "ESPERA_DESCARTAR",
    entidad: "lista_espera",
    entidadId: id,
    pacienteId: e.pacienteId,
  });
  if (e.estado !== "PENDIENTE") throw new ErrorValidacion("La solicitud ya no está pendiente.");
  if (motivo.trim().length < 3)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(listaEspera)
    .set({
      estado: "DESCARTADO",
      motivoDescarte: motivo.trim().slice(0, 300),
      resueltoEn: sql`now()`,
      actualizadoEn: sql`now()`,
    })
    .where(eq(listaEspera.id, id));
  await auditarCtx(ctx, {
    accion: "ESPERA_DESCARTAR",
    entidad: "lista_espera",
    entidadId: id,
    pacienteId: e.pacienteId,
  });
}

export interface EsperaVista {
  id: string;
  pacienteId: string;
  paciente: string;
  nhc: string;
  telefono: string | null;
  motivo: string;
  prioridad: "NORMAL" | "ALTA";
  preferencia: string | null;
  creadoEn: Date;
}

export async function listarEspera(ctx: Contexto): Promise<EsperaVista[]> {
  await exigir(ctx, "agenda.leer", { accion: "AGENDA_LEER" });
  const filas = await ctx.db
    .select({
      id: listaEspera.id,
      pacienteId: paciente.id,
      nombres: paciente.nombres,
      apellido1: paciente.apellido1,
      apellido2: paciente.apellido2,
      nhc: paciente.nhc,
      telefono: paciente.telefono,
      motivo: listaEspera.motivo,
      prioridad: listaEspera.prioridad,
      preferencia: listaEspera.preferencia,
      creadoEn: listaEspera.creadoEn,
    })
    .from(listaEspera)
    .innerJoin(paciente, eq(paciente.id, listaEspera.pacienteId))
    .where(eq(listaEspera.estado, "PENDIENTE"))
    .orderBy(desc(sql`${listaEspera.prioridad} = 'ALTA'`), asc(listaEspera.creadoEn));
  return filas.map((f) => ({ ...f, paciente: nombreCompleto(f) }));
}

export async function obtenerEspera(ctx: Contexto, id: string) {
  await exigir(ctx, "agenda.leer", { accion: "AGENDA_LEER" });
  const [e] = await ctx.db.select().from(listaEspera).where(eq(listaEspera.id, id));
  if (!e) throw new ErrorNoEncontrado("Solicitud");
  return e;
}

/** Ids de las citas activas de un conjunto de pacientes (para avisos en la ficha). */
export async function proximaCitaPaciente(ctx: Contexto, pacienteId: string) {
  await exigir(ctx, "agenda.leer", { accion: "AGENDA_LEER", pacienteId });
  const [c] = await ctx.db
    .select({ id: cita.id, inicio: cita.inicio, estado: cita.estado })
    .from(cita)
    .where(
      and(
        eq(cita.pacienteId, pacienteId),
        gte(cita.inicio, sql`now()`),
        inArray(cita.estado, ["PROGRAMADA", "CONFIRMADA"]),
      ),
    )
    .orderBy(asc(cita.inicio))
    .limit(1);
  return c ?? null;
}
