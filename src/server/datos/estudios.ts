import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { adjunto, atencion, estudio, paciente, usuario } from "@/db/schema";
import { esFechaIso } from "@/lib/agenda-fechas";
import { hoyISO, nombreCompleto } from "@/lib/formato";
import { auditarCtx, ErrorNoEncontrado, ErrorValidacion, exigir, type Contexto } from "../contexto";
import { validar } from "./pacientes";

export type TipoEstudio = (typeof estudio.$inferSelect)["tipo"];
export const ETIQUETA_TIPO_ESTUDIO: Record<TipoEstudio, string> = {
  LABORATORIO: "Laboratorio",
  IMAGEN: "Imagen",
  ANATOMIA_PATOLOGICA: "Anatomía patológica",
  OTRO: "Otro",
};
export const ETIQUETA_ESTADO_ESTUDIO = {
  SOLICITADO: "Solicitado",
  RESULTADO: "Con resultado",
  ANULADO: "Anulado",
} as const;

const opc = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();

export const estudioEsquema = z.object({
  pacienteId: z.uuid(),
  atencionId: z
    .union([z.literal(""), z.uuid()])
    .transform((v) => v || null)
    .nullish(),
  tipo: z.enum(["LABORATORIO", "IMAGEN", "ANATOMIA_PATOLOGICA", "OTRO"], {
    message: "Elige el tipo",
  }),
  descripcion: z.string().trim().min(3, "Indica el examen solicitado").max(500),
  indicacion: opc(1000),
  responsable: opc(200),
});

export const resultadoEsquema = z.object({
  fechaResultado: z
    .string()
    .refine(esFechaIso, "Fecha no válida")
    .refine((f) => f <= hoyISO(), "La fecha es futura"),
  informe: z.string().trim().min(3, "Resume el resultado").max(10000),
  responsable: opc(200),
});

export async function solicitarEstudio(ctx: Contexto, entrada: unknown): Promise<string> {
  const e = validar(estudioEsquema, entrada);
  await exigir(ctx, "estudio.solicitar", { accion: "ESTUDIO_SOLICITAR", pacienteId: e.pacienteId });
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, e.pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");
  if (e.atencionId) {
    const [a] = await ctx.db
      .select({ pacienteId: atencion.pacienteId })
      .from(atencion)
      .where(eq(atencion.id, e.atencionId));
    if (!a || a.pacienteId !== e.pacienteId) throw new ErrorNoEncontrado("Atención");
  }
  const [fila] = await ctx.db
    .insert(estudio)
    .values({
      pacienteId: e.pacienteId,
      atencionId: e.atencionId ?? null,
      profesionalId: ctx.usuario.id,
      tipo: e.tipo,
      descripcion: e.descripcion,
      indicacion: e.indicacion ?? null,
      responsable: e.responsable ?? null,
    })
    .returning({ id: estudio.id });
  await auditarCtx(ctx, {
    accion: "ESTUDIO_SOLICITAR",
    entidad: "estudio",
    entidadId: fila!.id,
    pacienteId: e.pacienteId,
    detalle: { tipo: e.tipo },
  });
  return fila!.id;
}

async function cargar(ctx: Contexto, id: string) {
  const [f] = await ctx.db
    .select({ e: estudio, p: paciente, profesional: usuario.nombre })
    .from(estudio)
    .innerJoin(paciente, eq(paciente.id, estudio.pacienteId))
    .innerJoin(usuario, eq(usuario.id, estudio.profesionalId))
    .where(eq(estudio.id, id));
  if (!f) throw new ErrorNoEncontrado("Estudio");
  return f;
}

export async function obtenerEstudio(ctx: Contexto, id: string, auditar = true) {
  const f = await cargar(ctx, id);
  await exigir(ctx, "clinico.leer", {
    accion: "ESTUDIO_LEER",
    entidad: "estudio",
    entidadId: id,
    pacienteId: f.e.pacienteId,
  });
  const archivos = await ctx.db
    .select()
    .from(adjunto)
    .where(and(eq(adjunto.estudioId, id), isNull(adjunto.retiradoEn)))
    .orderBy(asc(adjunto.creadoEn));
  if (auditar) {
    await auditarCtx(ctx, {
      accion: "ESTUDIO_LEER",
      entidad: "estudio",
      entidadId: id,
      pacienteId: f.e.pacienteId,
    });
  }
  return {
    ...f.e,
    paciente: nombreCompleto(f.p),
    documentoPaciente: `${f.p.tipoDocumento} ${f.p.numeroDocumento}`,
    nhc: f.p.nhc,
    profesional: f.profesional,
    archivos,
  };
}

export async function registrarResultado(ctx: Contexto, id: string, entrada: unknown) {
  const f = await cargar(ctx, id);
  await exigir(ctx, "estudio.resultado", {
    accion: "ESTUDIO_RESULTADO",
    entidad: "estudio",
    entidadId: id,
    pacienteId: f.e.pacienteId,
  });
  if (f.e.estado === "ANULADO") throw new ErrorValidacion("El estudio está anulado.");
  const r = validar(resultadoEsquema, entrada);
  await ctx.db
    .update(estudio)
    .set({
      estado: "RESULTADO",
      fechaResultado: r.fechaResultado,
      informe: r.informe,
      responsable: r.responsable ?? f.e.responsable,
      resultadoPor: ctx.usuario.id,
      actualizadoEn: sql`now()`,
    })
    .where(eq(estudio.id, id));
  await auditarCtx(ctx, {
    accion: f.e.estado === "RESULTADO" ? "ESTUDIO_RESULTADO_MODIFICAR" : "ESTUDIO_RESULTADO",
    entidad: "estudio",
    entidadId: id,
    pacienteId: f.e.pacienteId,
    // Solo nombres de campo: el contenido clínico no va a la auditoría.
    detalle: { campos: ["fechaResultado", "informe", "responsable"] },
  });
}

export async function anularEstudio(ctx: Contexto, id: string, motivo: string) {
  const f = await cargar(ctx, id);
  await exigir(ctx, "estudio.solicitar", {
    accion: "ESTUDIO_ANULAR",
    entidad: "estudio",
    entidadId: id,
    pacienteId: f.e.pacienteId,
  });
  if (f.e.estado !== "SOLICITADO") throw new ErrorValidacion("Solo se anulan estudios pendientes.");
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(estudio)
    .set({
      estado: "ANULADO",
      motivoAnulacion: motivo.trim().slice(0, 500),
      actualizadoEn: sql`now()`,
    })
    .where(eq(estudio.id, id));
  await auditarCtx(ctx, {
    accion: "ESTUDIO_ANULAR",
    entidad: "estudio",
    entidadId: id,
    pacienteId: f.e.pacienteId,
  });
}

export async function estudiosPaciente(ctx: Contexto, pacienteId: string, atencionId?: string) {
  await exigir(ctx, "clinico.leer", { accion: "ESTUDIO_LEER", pacienteId });
  return ctx.db
    .select({
      id: estudio.id,
      tipo: estudio.tipo,
      descripcion: estudio.descripcion,
      estado: estudio.estado,
      fechaSolicitud: estudio.fechaSolicitud,
      fechaResultado: estudio.fechaResultado,
      atencionId: estudio.atencionId,
      archivos: sql<number>`(SELECT count(*)::int FROM adjunto a WHERE a.estudio_id = "estudio"."id" AND a.retirado_en IS NULL)`,
    })
    .from(estudio)
    .where(
      and(
        eq(estudio.pacienteId, pacienteId),
        atencionId ? eq(estudio.atencionId, atencionId) : undefined,
      ),
    )
    .orderBy(desc(estudio.fechaSolicitud));
}

/** Estudios solicitados sin resultado (para «Hoy»). */
export async function estudiosPendientes(ctx: Contexto, limite = 20) {
  await exigir(ctx, "clinico.leer", { accion: "ESTUDIO_LEER" });
  const filas = await ctx.db
    .select({
      id: estudio.id,
      descripcion: estudio.descripcion,
      tipo: estudio.tipo,
      fechaSolicitud: estudio.fechaSolicitud,
      pacienteId: paciente.id,
      nombres: paciente.nombres,
      apellido1: paciente.apellido1,
      apellido2: paciente.apellido2,
      nhc: paciente.nhc,
    })
    .from(estudio)
    .innerJoin(paciente, eq(paciente.id, estudio.pacienteId))
    .where(and(eq(estudio.estado, "SOLICITADO"), eq(estudio.profesionalId, ctx.usuario.id)))
    .orderBy(asc(estudio.fechaSolicitud))
    .limit(limite);
  return filas.map((f) => ({ ...f, paciente: nombreCompleto(f) }));
}
