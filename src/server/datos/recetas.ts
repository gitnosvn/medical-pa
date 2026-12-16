import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  antecedente,
  atencion,
  medicamento,
  paciente,
  receta,
  recetaLinea,
  recetaPlantilla,
  usuario,
} from "@/db/schema";
import { nombreCompleto } from "@/lib/formato";
import { jsonCanonico } from "@/lib/json-canonico";
import { detectarAlergias, type AvisoAlergia } from "../clinico/alergias";
import { auditarCtx, ErrorNoEncontrado, ErrorValidacion, exigir, type Contexto } from "../contexto";
import { sha256 } from "../cripto";
import { validar } from "./pacientes";

const opc = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();

export const lineaEsquema = z.object({
  medicamentoId: z
    .union([z.literal(""), z.uuid()])
    .transform((v) => v || null)
    .nullish(),
  medicamentoTexto: z.string().trim().min(2, "Medicamento obligatorio").max(300),
  dosis: z.string().trim().min(1, "Dosis obligatoria").max(100),
  frecuencia: z.string().trim().min(1, "Frecuencia obligatoria").max(100),
  via: opc(50),
  duracion: z.string().trim().min(1, "Duración obligatoria").max(100),
  cantidad: opc(50),
  indicaciones: opc(500),
});
export type LineaReceta = z.output<typeof lineaEsquema>;

export const recetaEsquema = z.object({
  indicacionesGenerales: opc(2000),
  lineas: z.array(lineaEsquema).max(30, "Máximo 30 medicamentos por receta").default([]),
});

export interface RecetaVista {
  id: string;
  numero: number | null;
  estado: "BORRADOR" | "EMITIDA" | "ANULADA";
  pacienteId: string;
  paciente: string;
  documentoPaciente: string;
  nhc: string;
  edad: string | null;
  atencionId: string | null;
  profesionalId: string;
  profesional: string;
  colegiatura: string | null;
  indicacionesGenerales: string | null;
  emitidaEn: Date | null;
  selloHash: string | null;
  anuladaEn: Date | null;
  motivoAnulacion: string | null;
  alergiasConfirmadas: unknown;
  creadoEn: Date;
  lineas: (LineaReceta & { id: string; orden: number })[];
}

async function cargar(ctx: Contexto, id: string) {
  const [f] = await ctx.db
    .select({ r: receta, p: paciente, profesional: usuario.nombre })
    .from(receta)
    .innerJoin(paciente, eq(paciente.id, receta.pacienteId))
    .innerJoin(usuario, eq(usuario.id, receta.profesionalId))
    .where(eq(receta.id, id));
  if (!f) throw new ErrorNoEncontrado("Receta");
  return f;
}

function exigirProfesional(ctx: Contexto) {
  if (!ctx.usuario.roles.includes("PROFESIONAL")) {
    throw new ErrorValidacion("Solo un profesional puede recetar.");
  }
}

export async function crearReceta(
  ctx: Contexto,
  datos: { pacienteId: string; atencionId?: string | null },
): Promise<string> {
  await exigir(ctx, "receta.emitir", { accion: "RECETA_CREAR", pacienteId: datos.pacienteId });
  exigirProfesional(ctx);
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, datos.pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");
  if (datos.atencionId) {
    const [a] = await ctx.db
      .select({ pacienteId: atencion.pacienteId })
      .from(atencion)
      .where(eq(atencion.id, datos.atencionId));
    if (!a || a.pacienteId !== datos.pacienteId) throw new ErrorNoEncontrado("Atención");
  }
  const [fila] = await ctx.db
    .insert(receta)
    .values({
      pacienteId: datos.pacienteId,
      atencionId: datos.atencionId ?? null,
      profesionalId: ctx.usuario.id,
    })
    .returning({ id: receta.id });
  await auditarCtx(ctx, {
    accion: "RECETA_CREAR",
    entidad: "receta",
    entidadId: fila!.id,
    pacienteId: datos.pacienteId,
  });
  return fila!.id;
}

export async function obtenerReceta(
  ctx: Contexto,
  id: string,
  auditar = true,
): Promise<RecetaVista> {
  const f = await cargar(ctx, id);
  await exigir(ctx, "clinico.leer", {
    accion: "RECETA_LEER",
    entidad: "receta",
    entidadId: id,
    pacienteId: f.r.pacienteId,
  });
  const lineas = await ctx.db
    .select()
    .from(recetaLinea)
    .where(eq(recetaLinea.recetaId, id))
    .orderBy(asc(recetaLinea.orden));
  if (auditar) {
    await auditarCtx(ctx, {
      accion: "RECETA_LEER",
      entidad: "receta",
      entidadId: id,
      pacienteId: f.r.pacienteId,
    });
  }
  return {
    id,
    numero: f.r.numero,
    estado: f.r.estado,
    pacienteId: f.r.pacienteId,
    paciente: nombreCompleto(f.p),
    documentoPaciente: `${f.p.tipoDocumento} ${f.p.numeroDocumento}`,
    nhc: f.p.nhc,
    edad: null,
    atencionId: f.r.atencionId,
    profesionalId: f.r.profesionalId,
    profesional: f.r.nombreProfesional ?? f.profesional,
    colegiatura: f.r.colegiatura,
    indicacionesGenerales: f.r.indicacionesGenerales,
    emitidaEn: f.r.emitidaEn,
    selloHash: f.r.selloHash,
    anuladaEn: f.r.anuladaEn,
    motivoAnulacion: f.r.motivoAnulacion,
    alergiasConfirmadas: f.r.alergiasConfirmadas,
    creadoEn: f.r.creadoEn,
    lineas: lineas.map((l) => ({
      id: l.id,
      orden: l.orden,
      medicamentoId: l.medicamentoId,
      medicamentoTexto: l.medicamentoTexto,
      dosis: l.dosis,
      frecuencia: l.frecuencia,
      via: l.via,
      duracion: l.duracion,
      cantidad: l.cantidad,
      indicaciones: l.indicaciones,
    })),
  };
}

async function borradorPropio(ctx: Contexto, id: string, accion: string) {
  const f = await cargar(ctx, id);
  await exigir(ctx, "receta.emitir", {
    accion,
    entidad: "receta",
    entidadId: id,
    pacienteId: f.r.pacienteId,
  });
  if (f.r.estado !== "BORRADOR") throw new ErrorValidacion("La receta ya fue emitida.");
  if (f.r.profesionalId !== ctx.usuario.id) {
    throw new ErrorValidacion("Solo el profesional autor puede editar esta receta.");
  }
  return f;
}

async function reemplazarLineas(ctx: Contexto, id: string, lineas: LineaReceta[]) {
  const ids = lineas.map((l) => l.medicamentoId).filter((x): x is string => !!x);
  if (ids.length) {
    const existentes = await ctx.db
      .select({ id: medicamento.id })
      .from(medicamento)
      .where(inArray(medicamento.id, ids));
    if (existentes.length !== new Set(ids).size)
      throw new ErrorValidacion("Medicamento no válido.");
  }
  await ctx.db.transaction(async (tx) => {
    await tx.delete(recetaLinea).where(eq(recetaLinea.recetaId, id));
    if (lineas.length) {
      await tx.insert(recetaLinea).values(
        lineas.map((l, i) => ({
          recetaId: id,
          orden: i + 1,
          medicamentoId: l.medicamentoId ?? null,
          medicamentoTexto: l.medicamentoTexto,
          dosis: l.dosis,
          frecuencia: l.frecuencia,
          via: l.via ?? null,
          duracion: l.duracion,
          cantidad: l.cantidad ?? null,
          indicaciones: l.indicaciones ?? null,
        })),
      );
    }
  });
}

/** Guarda el borrador completo (indicaciones y líneas). */
export async function guardarReceta(ctx: Contexto, id: string, entrada: unknown): Promise<void> {
  const f = await borradorPropio(ctx, id, "RECETA_GUARDAR");
  const e = validar(recetaEsquema, entrada);
  await ctx.db
    .update(receta)
    .set({ indicacionesGenerales: e.indicacionesGenerales ?? null, actualizadoEn: sql`now()` })
    .where(eq(receta.id, id));
  await reemplazarLineas(ctx, id, e.lineas);
  await auditarCtx(ctx, {
    accion: "RECETA_GUARDAR",
    entidad: "receta",
    entidadId: id,
    pacienteId: f.r.pacienteId,
    detalle: { lineas: e.lineas.length },
  });
}

/** Avisos de alergia de una receta (borrador o emitida) frente a las alergias activas. */
export async function avisosAlergia(ctx: Contexto, id: string): Promise<AvisoAlergia[]> {
  const f = await cargar(ctx, id);
  await exigir(ctx, "clinico.leer", { accion: "RECETA_LEER", entidad: "receta", entidadId: id });
  const alergias = await ctx.db
    .select({ id: antecedente.id, descripcion: antecedente.descripcion })
    .from(antecedente)
    .where(
      and(
        eq(antecedente.pacienteId, f.r.pacienteId),
        eq(antecedente.tipo, "ALERGIA"),
        eq(antecedente.estado, "ACTIVO"),
      ),
    );
  const lineas = await ctx.db
    .select({
      orden: recetaLinea.orden,
      texto: recetaLinea.medicamentoTexto,
      dci: medicamento.dci,
      grupos: medicamento.gruposAlergia,
    })
    .from(recetaLinea)
    .leftJoin(medicamento, eq(medicamento.id, recetaLinea.medicamentoId))
    .where(eq(recetaLinea.recetaId, id))
    .orderBy(asc(recetaLinea.orden));
  return detectarAlergias(
    alergias,
    lineas.map((l) => ({ orden: l.orden, texto: l.texto, dci: l.dci, grupos: l.grupos ?? [] })),
  );
}

export const emitirEsquema = z.object({
  confirmarAlergias: z
    .union([z.boolean(), z.literal("on"), z.literal("true")])
    .optional()
    .transform((v) => v === true || v === "on" || v === "true"),
  justificacion: z.string().trim().max(500).optional().default(""),
});

/**
 * Emite la receta: número correlativo, sello SHA-256 y datos del profesional.
 * Si hay avisos de alergia, exige confirmación explícita con justificación.
 */
export async function emitirReceta(
  ctx: Contexto,
  id: string,
  entrada: unknown = {},
): Promise<number> {
  const f = await borradorPropio(ctx, id, "RECETA_EMITIR");
  if (!ctx.usuario.colegiatura) {
    throw new ErrorValidacion(
      "Tu usuario no tiene colegiatura registrada; no puedes emitir recetas.",
    );
  }
  const e = validar(emitirEsquema, entrada);
  const r = await obtenerReceta(ctx, id, false);
  if (!r.lineas.length) {
    throw new ErrorValidacion("Agrega al menos un medicamento.", { lineas: "Receta vacía" });
  }
  const avisos = await avisosAlergia(ctx, id);
  if (avisos.length && (!e.confirmarAlergias || e.justificacion.length < 5)) {
    await auditarCtx(ctx, {
      accion: "RECETA_AVISO_ALERGIA",
      entidad: "receta",
      entidadId: id,
      pacienteId: f.r.pacienteId,
      resultado: "DENEGADO",
      detalle: { avisos: avisos.length },
    });
    throw new ErrorValidacion(
      "La receta incluye medicamentos que coinciden con alergias registradas del paciente.",
      {
        alergias: avisos
          .map((a) => `${a.medicamento}: alergia a «${a.alergia}» (${a.motivo})`)
          .join(" · "),
        justificacion: "Para emitirla igualmente, confirma y justifica la decisión",
      },
    );
  }
  const confirmadas = avisos.length
    ? { avisos, justificacion: e.justificacion, confirmadoPor: ctx.usuario.id }
    : null;
  const [{ n }] = (await ctx.db.execute<{ n: string }>(
    sql`SELECT nextval('receta_numero_seq')::text AS n`,
  )) as unknown as [{ n: string }];
  const numero = Number(n);
  const emitidaEn = new Date();
  const sello = sha256(
    jsonCanonico({
      recetaId: id,
      numero,
      pacienteId: f.r.pacienteId,
      atencionId: f.r.atencionId,
      profesionalId: ctx.usuario.id,
      colegiatura: ctx.usuario.colegiatura,
      emitidaEn: emitidaEn.toISOString(),
      indicacionesGenerales: r.indicacionesGenerales,
      lineas: r.lineas.map(({ id: _id, ...l }) => l),
      alergiasConfirmadas: confirmadas,
    }),
  );
  await ctx.db
    .update(receta)
    .set({
      estado: "EMITIDA",
      numero,
      emitidaEn,
      nombreProfesional: ctx.usuario.nombre,
      colegiatura: ctx.usuario.colegiatura,
      selloHash: sello,
      alergiasConfirmadas: confirmadas,
      actualizadoEn: sql`now()`,
    })
    .where(and(eq(receta.id, id), eq(receta.estado, "BORRADOR")));
  await auditarCtx(ctx, {
    accion: "RECETA_EMITIR",
    entidad: "receta",
    entidadId: id,
    pacienteId: f.r.pacienteId,
    detalle: { numero, sello, alergiasConfirmadas: avisos.length },
  });
  return numero;
}

export async function anularReceta(ctx: Contexto, id: string, motivo: string): Promise<void> {
  const f = await cargar(ctx, id);
  await exigir(ctx, "receta.emitir", {
    accion: "RECETA_ANULAR",
    entidad: "receta",
    entidadId: id,
    pacienteId: f.r.pacienteId,
  });
  if (f.r.estado !== "EMITIDA") throw new ErrorValidacion("Solo se anulan recetas emitidas.");
  if (f.r.profesionalId !== ctx.usuario.id) {
    throw new ErrorValidacion("Solo el profesional que la emitió puede anularla.");
  }
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(receta)
    .set({
      estado: "ANULADA",
      anuladaEn: sql`now()`,
      anuladaPor: ctx.usuario.id,
      motivoAnulacion: motivo.trim().slice(0, 500),
      actualizadoEn: sql`now()`,
    })
    .where(eq(receta.id, id));
  await auditarCtx(ctx, {
    accion: "RECETA_ANULAR",
    entidad: "receta",
    entidadId: id,
    pacienteId: f.r.pacienteId,
    detalle: { motivo: motivo.trim().slice(0, 300) },
  });
}

export async function descartarReceta(ctx: Contexto, id: string): Promise<string> {
  const f = await borradorPropio(ctx, id, "RECETA_DESCARTAR");
  await ctx.db.transaction(async (tx) => {
    await tx.delete(recetaLinea).where(eq(recetaLinea.recetaId, id));
    await tx.delete(receta).where(eq(receta.id, id));
  });
  await auditarCtx(ctx, {
    accion: "RECETA_DESCARTAR",
    entidad: "receta",
    entidadId: id,
    pacienteId: f.r.pacienteId,
  });
  return f.r.pacienteId;
}

export interface RecetaResumen {
  id: string;
  numero: number | null;
  estado: "BORRADOR" | "EMITIDA" | "ANULADA";
  fecha: Date;
  profesional: string;
  profesionalId: string;
  atencionId: string | null;
  medicamentos: string[];
}

export async function recetasPaciente(
  ctx: Contexto,
  pacienteId: string,
  atencionId?: string,
): Promise<RecetaResumen[]> {
  await exigir(ctx, "clinico.leer", { accion: "RECETA_LEER", pacienteId });
  const filas = await ctx.db
    .select({ r: receta, profesional: usuario.nombre })
    .from(receta)
    .innerJoin(usuario, eq(usuario.id, receta.profesionalId))
    .where(
      and(
        eq(receta.pacienteId, pacienteId),
        atencionId ? eq(receta.atencionId, atencionId) : undefined,
      ),
    )
    .orderBy(desc(receta.creadoEn));
  if (!filas.length) return [];
  const lineas = await ctx.db
    .select({ recetaId: recetaLinea.recetaId, texto: recetaLinea.medicamentoTexto })
    .from(recetaLinea)
    .where(
      inArray(
        recetaLinea.recetaId,
        filas.map((f) => f.r.id),
      ),
    )
    .orderBy(asc(recetaLinea.orden));
  return filas.map(({ r, profesional }) => ({
    id: r.id,
    numero: r.numero,
    estado: r.estado,
    fecha: r.emitidaEn ?? r.creadoEn,
    profesional: r.nombreProfesional ?? profesional,
    profesionalId: r.profesionalId,
    atencionId: r.atencionId,
    medicamentos: lineas.filter((l) => l.recetaId === r.id).map((l) => l.texto),
  }));
}

// ---------------------------------------------------------------------------
// Plantillas de receta
// ---------------------------------------------------------------------------

export async function listarPlantillasReceta(ctx: Contexto) {
  await exigir(ctx, "receta.emitir", { accion: "RECETA_PLANTILLAS" });
  return ctx.db
    .select({
      id: recetaPlantilla.id,
      nombre: recetaPlantilla.nombre,
      lineas: recetaPlantilla.lineas,
    })
    .from(recetaPlantilla)
    .where(and(eq(recetaPlantilla.profesionalId, ctx.usuario.id), eq(recetaPlantilla.activa, true)))
    .orderBy(asc(recetaPlantilla.nombre));
}

export async function guardarPlantillaReceta(ctx: Contexto, recetaId: string, nombre: string) {
  await exigir(ctx, "receta.emitir", { accion: "RECETA_PLANTILLA_CREAR" });
  const n = nombre.trim();
  if (n.length < 3)
    throw new ErrorValidacion("Indica un nombre.", { nombre: "Nombre obligatorio" });
  const r = await obtenerReceta(ctx, recetaId, false);
  if (!r.lineas.length) throw new ErrorValidacion("La receta no tiene medicamentos.");
  const [fila] = await ctx.db
    .insert(recetaPlantilla)
    .values({
      profesionalId: ctx.usuario.id,
      nombre: n.slice(0, 100),
      lineas: r.lineas.map(({ id: _id, orden: _o, ...l }) => l),
      indicacionesGenerales: r.indicacionesGenerales,
    })
    .returning({ id: recetaPlantilla.id });
  await auditarCtx(ctx, {
    accion: "RECETA_PLANTILLA_CREAR",
    entidad: "receta_plantilla",
    entidadId: fila!.id,
  });
  return fila!.id;
}

/** Añade las líneas de una plantilla al borrador. */
export async function aplicarPlantillaReceta(ctx: Contexto, recetaId: string, plantillaId: string) {
  await borradorPropio(ctx, recetaId, "RECETA_GUARDAR");
  const [p] = await ctx.db
    .select()
    .from(recetaPlantilla)
    .where(
      and(eq(recetaPlantilla.id, plantillaId), eq(recetaPlantilla.profesionalId, ctx.usuario.id)),
    );
  if (!p) throw new ErrorNoEncontrado("Plantilla");
  const actual = await obtenerReceta(ctx, recetaId, false);
  const nuevas = z.array(lineaEsquema).parse(p.lineas);
  await reemplazarLineas(ctx, recetaId, [
    ...actual.lineas.map(({ id: _id, orden: _o, ...l }) => l),
    ...nuevas,
  ]);
  if (!actual.indicacionesGenerales && p.indicacionesGenerales) {
    await ctx.db
      .update(receta)
      .set({ indicacionesGenerales: p.indicacionesGenerales })
      .where(eq(receta.id, recetaId));
  }
}

export async function desactivarPlantillaReceta(ctx: Contexto, plantillaId: string) {
  await exigir(ctx, "receta.emitir", { accion: "RECETA_PLANTILLA_DESACTIVAR" });
  await ctx.db
    .update(recetaPlantilla)
    .set({ activa: false, actualizadoEn: sql`now()` })
    .where(
      and(eq(recetaPlantilla.id, plantillaId), eq(recetaPlantilla.profesionalId, ctx.usuario.id)),
    );
}
