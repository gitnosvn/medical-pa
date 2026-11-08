import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  adjunto,
  atencion,
  cie10,
  cita,
  consentimiento,
  documento,
  estudio,
  receta,
  diagnostico,
  paciente,
  usuario,
  versionClinica,
} from "@/db/schema";
import { jsonCanonico } from "@/lib/json-canonico";
import { auditarCtx, ErrorNoEncontrado, ErrorValidacion, exigir, type Contexto } from "../contexto";
import { sha256 } from "../cripto";
import { validar } from "./pacientes";

// ---------------------------------------------------------------------------
// Contenido clínico
// ---------------------------------------------------------------------------

const texto = (max = 10000) =>
  z
    .string()
    .max(max)
    .transform((v) => (v.trim() === "" ? null : v))
    .nullish();

const numero = (min: number, max: number) =>
  z
    .union([z.literal(""), z.coerce.number().min(min).max(max)])
    .transform((v) => (v === "" ? null : v))
    .nullish();

export const signosEsquema = z
  .object({
    paSistolica: numero(40, 300),
    paDiastolica: numero(20, 200),
    fc: numero(20, 250),
    fr: numero(4, 80),
    temperatura: numero(30, 45),
    saturacion: numero(50, 100),
    peso: numero(0.3, 400),
    talla: numero(20, 250),
  })
  .partial();

export const contenidoEsquema = z.object({
  tipo: z.enum(["CONSULTA", "CONTROL"]).default("CONSULTA"),
  motivo: texto(2000),
  tiempoEnfermedad: texto(200),
  anamnesis: texto(),
  funcionesBiologicas: texto(2000),
  signosVitales: signosEsquema.nullish(),
  examenFisico: texto(),
  plan: texto(),
  indicaciones: texto(),
  proximaCita: z
    .union([z.literal(""), z.iso.date()])
    .transform((v) => v || null)
    .nullish(),
});

export type ContenidoAtencion = z.output<typeof contenidoEsquema>;

export const diagnosticoEsquema = z.object({
  cie10: z.string().trim().toUpperCase(),
  descripcion: z.string().trim().max(500).optional(),
  tipo: z.enum(["P", "D", "R"]),
});

export interface DiagnosticoVista {
  id?: string;
  cie10: string;
  descripcion: string;
  tipo: "P" | "D" | "R";
}

/** Contenido completo que se sella y versiona (incluye diagnósticos). */
export interface ContenidoFirmado extends ContenidoAtencion {
  diagnosticos: DiagnosticoVista[];
}

export const ETIQUETA_TIPO_DX = { P: "Presuntivo", D: "Definitivo", R: "Repetitivo" } as const;

/** IMC calculado al consultar (no se almacena). */
export function imc(peso?: number | null, tallaCm?: number | null): number | null {
  if (!peso || !tallaCm) return null;
  const m = tallaCm / 100;
  return Math.round((peso / (m * m)) * 10) / 10;
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

export interface VersionVista {
  version: number;
  fecha: Date;
  autor: string;
  colegiatura: string | null;
  motivo: string;
  sello: string;
  contenido: ContenidoFirmado;
}

export interface AtencionVista {
  id: string;
  pacienteId: string;
  pacienteNombre: string;
  profesionalId: string;
  profesional: string;
  fechaHora: Date;
  estado: "BORRADOR" | "FIRMADA";
  firmadaEn: Date | null;
  colegiaturaFirma: string | null;
  firmaHash: string | null;
  actualizadoEn: Date;
  /** Contenido vigente: borrador actual o última versión firmada. */
  contenido: ContenidoFirmado;
  versiones: VersionVista[];
}

async function cargar(ctx: Contexto, id: string) {
  const [fila] = await ctx.db
    .select({ a: atencion, profesional: usuario.nombre, p: paciente })
    .from(atencion)
    .innerJoin(usuario, eq(usuario.id, atencion.profesionalId))
    .innerJoin(paciente, eq(paciente.id, atencion.pacienteId))
    .where(eq(atencion.id, id))
    .limit(1);
  if (!fila) throw new ErrorNoEncontrado("Atención");
  return fila;
}

function contenidoDe(a: typeof atencion.$inferSelect, dx: DiagnosticoVista[]): ContenidoFirmado {
  return {
    tipo: a.tipo,
    motivo: a.motivo,
    tiempoEnfermedad: a.tiempoEnfermedad,
    anamnesis: a.anamnesis,
    funcionesBiologicas: a.funcionesBiologicas,
    signosVitales: (a.signosVitales as ContenidoAtencion["signosVitales"]) ?? null,
    examenFisico: a.examenFisico,
    plan: a.plan,
    indicaciones: a.indicaciones,
    proximaCita: a.proximaCita,
    diagnosticos: dx,
  };
}

export async function obtenerAtencion(ctx: Contexto, id: string): Promise<AtencionVista> {
  const fila = await cargar(ctx, id);
  await exigir(ctx, "clinico.leer", {
    accion: "ATENCION_LEER",
    entidad: "atencion",
    entidadId: id,
    pacienteId: fila.a.pacienteId,
  });
  const dx = await ctx.db
    .select({
      id: diagnostico.id,
      cie10: diagnostico.cie10,
      descripcion: diagnostico.descripcion,
      tipo: diagnostico.tipo,
    })
    .from(diagnostico)
    .where(eq(diagnostico.atencionId, id))
    .orderBy(asc(diagnostico.orden));
  const versiones = await ctx.db
    .select({ v: versionClinica, autor: usuario.nombre })
    .from(versionClinica)
    .innerJoin(usuario, eq(usuario.id, versionClinica.autorId))
    .where(and(eq(versionClinica.entidad, "atencion"), eq(versionClinica.entidadId, id)))
    .orderBy(desc(versionClinica.version));
  const vistas: VersionVista[] = versiones.map(({ v, autor }) => ({
    version: v.version,
    fecha: v.fecha,
    autor,
    colegiatura: v.colegiatura,
    motivo: v.motivo,
    sello: v.selloHash,
    contenido: v.contenido as ContenidoFirmado,
  }));
  await auditarCtx(ctx, {
    accion: "ATENCION_LEER",
    entidad: "atencion",
    entidadId: id,
    pacienteId: fila.a.pacienteId,
  });
  return {
    id,
    pacienteId: fila.a.pacienteId,
    pacienteNombre: `${fila.p.nombres} ${fila.p.apellido1} ${fila.p.apellido2 ?? ""}`.trim(),
    profesionalId: fila.a.profesionalId,
    profesional: fila.profesional,
    fechaHora: fila.a.fechaHora,
    estado: fila.a.estado,
    firmadaEn: fila.a.firmadaEn,
    colegiaturaFirma: fila.a.colegiaturaFirma,
    firmaHash: fila.a.firmaHash,
    actualizadoEn: fila.a.actualizadoEn,
    contenido: vistas[0]?.contenido ?? contenidoDe(fila.a, dx),
    versiones: vistas,
  };
}

export async function pendientesDeFirma(ctx: Contexto) {
  await exigir(ctx, "clinico.leer");
  return ctx.db
    .select({
      id: atencion.id,
      fechaHora: atencion.fechaHora,
      pacienteId: paciente.id,
      paciente: sql<string>`concat_ws(' ', ${paciente.nombres}, ${paciente.apellido1}, ${paciente.apellido2})`,
      nhc: paciente.nhc,
      motivo: atencion.motivo,
    })
    .from(atencion)
    .innerJoin(paciente, eq(paciente.id, atencion.pacienteId))
    .where(and(eq(atencion.estado, "BORRADOR"), eq(atencion.profesionalId, ctx.usuario.id)))
    .orderBy(desc(atencion.fechaHora))
    .limit(50);
}

// ---------------------------------------------------------------------------
// Borrador
// ---------------------------------------------------------------------------

function exigirProfesional(ctx: Contexto) {
  if (!ctx.usuario.roles.includes("PROFESIONAL")) {
    throw new ErrorValidacion("Solo un profesional puede registrar atenciones.");
  }
}

export async function crearBorrador(
  ctx: Contexto,
  pacienteId: string,
  tipo: "CONSULTA" | "CONTROL" = "CONSULTA",
): Promise<string> {
  await exigir(ctx, "clinico.escribir", { accion: "ATENCION_CREAR", pacienteId });
  exigirProfesional(ctx);
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");
  const [fila] = await ctx.db
    .insert(atencion)
    .values({ pacienteId, profesionalId: ctx.usuario.id, tipo })
    .returning({ id: atencion.id });
  await auditarCtx(ctx, {
    accion: "ATENCION_CREAR",
    entidad: "atencion",
    entidadId: fila!.id,
    pacienteId,
    detalle: { tipo },
  });
  return fila!.id;
}

async function borradorPropio(ctx: Contexto, id: string, accion: string) {
  const fila = await cargar(ctx, id);
  await exigir(ctx, "clinico.escribir", {
    accion,
    entidad: "atencion",
    entidadId: id,
    pacienteId: fila.a.pacienteId,
  });
  if (fila.a.estado !== "BORRADOR") {
    throw new ErrorValidacion("La atención está firmada. Registra una corrección.");
  }
  if (fila.a.profesionalId !== ctx.usuario.id) {
    await auditarCtx(ctx, {
      accion,
      entidad: "atencion",
      entidadId: id,
      pacienteId: fila.a.pacienteId,
      resultado: "DENEGADO",
      detalle: { motivo: "no_es_autor" },
    });
    throw new ErrorValidacion("Solo el profesional autor puede editar este borrador.");
  }
  return fila;
}

/** Guarda el borrador en el servidor (autoguardado). Devuelve la hora de guardado. */
export async function guardarBorrador(ctx: Contexto, id: string, entrada: unknown): Promise<Date> {
  const fila = await borradorPropio(ctx, id, "ATENCION_GUARDAR");
  const c = validar(contenidoEsquema, entrada);
  const cambiados = (Object.keys(c) as (keyof ContenidoAtencion)[]).filter(
    (k) =>
      jsonCanonico(c[k] ?? null) !== jsonCanonico((fila.a as Record<string, unknown>)[k] ?? null),
  );
  const [r] = await ctx.db
    .update(atencion)
    .set({
      tipo: c.tipo,
      motivo: c.motivo ?? null,
      tiempoEnfermedad: c.tiempoEnfermedad ?? null,
      anamnesis: c.anamnesis ?? null,
      funcionesBiologicas: c.funcionesBiologicas ?? null,
      signosVitales: c.signosVitales ?? null,
      examenFisico: c.examenFisico ?? null,
      plan: c.plan ?? null,
      indicaciones: c.indicaciones ?? null,
      proximaCita: c.proximaCita ?? null,
      actualizadoEn: sql`now()`,
    })
    .where(eq(atencion.id, id))
    .returning({ t: atencion.actualizadoEn });
  if (cambiados.length) {
    await auditarCtx(ctx, {
      accion: "ATENCION_GUARDAR",
      entidad: "atencion",
      entidadId: id,
      pacienteId: fila.a.pacienteId,
      detalle: { campos: cambiados },
    });
  }
  return r!.t;
}

export async function agregarDiagnostico(ctx: Contexto, atencionId: string, entrada: unknown) {
  const fila = await borradorPropio(ctx, atencionId, "DIAGNOSTICO_AGREGAR");
  const d = validar(diagnosticoEsquema, entrada);
  const [codigo] = await ctx.db.select().from(cie10).where(eq(cie10.codigo, d.cie10)).limit(1);
  if (!codigo || !codigo.activo) {
    throw new ErrorValidacion("Código CIE-10 no encontrado en el catálogo.", {
      cie10: "Código no válido",
    });
  }
  const [n] = await ctx.db
    .select({ max: sql<number>`coalesce(max(${diagnostico.orden}), 0)::int` })
    .from(diagnostico)
    .where(eq(diagnostico.atencionId, atencionId));
  await ctx.db.insert(diagnostico).values({
    atencionId,
    cie10: codigo.codigo,
    descripcion: d.descripcion || codigo.descripcion,
    tipo: d.tipo,
    orden: (n?.max ?? 0) + 1,
  });
  await auditarCtx(ctx, {
    accion: "DIAGNOSTICO_AGREGAR",
    entidad: "atencion",
    entidadId: atencionId,
    pacienteId: fila.a.pacienteId,
    detalle: { cie10: codigo.codigo, tipo: d.tipo },
  });
}

export async function quitarDiagnostico(ctx: Contexto, diagnosticoId: string) {
  const [d] = await ctx.db
    .select()
    .from(diagnostico)
    .where(eq(diagnostico.id, diagnosticoId))
    .limit(1);
  if (!d) throw new ErrorNoEncontrado("Diagnóstico");
  const fila = await borradorPropio(ctx, d.atencionId, "DIAGNOSTICO_QUITAR");
  await ctx.db.delete(diagnostico).where(eq(diagnostico.id, diagnosticoId));
  await auditarCtx(ctx, {
    accion: "DIAGNOSTICO_QUITAR",
    entidad: "atencion",
    entidadId: d.atencionId,
    pacienteId: fila.a.pacienteId,
    detalle: { cie10: d.cie10 },
  });
}

/** Acción destructiva sobre un borrador (nunca sobre una atención firmada). */
export async function descartarBorrador(
  ctx: Contexto,
  id: string,
  motivo: string,
): Promise<string> {
  const fila = await borradorPropio(ctx, id, "ATENCION_DESCARTAR");
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  const [emitidos] = await ctx.db.execute<{ n: number }>(sql`
    SELECT (SELECT count(*) FROM ${receta} WHERE ${receta.atencionId} = ${id} AND ${receta.estado} <> 'BORRADOR')
         + (SELECT count(*) FROM ${documento} WHERE ${documento.atencionId} = ${id})
         + (SELECT count(*) FROM ${consentimiento} WHERE ${consentimiento.atencionId} = ${id}) AS n`);
  if (Number(emitidos?.n ?? 0) > 0) {
    throw new ErrorValidacion(
      "El borrador tiene recetas o documentos emitidos: fírmalo en lugar de descartarlo.",
    );
  }
  await ctx.db.transaction(async (tx) => {
    await tx.update(adjunto).set({ atencionId: null }).where(eq(adjunto.atencionId, id));
    await tx.update(estudio).set({ atencionId: null }).where(eq(estudio.atencionId, id));
    await tx.update(receta).set({ atencionId: null }).where(eq(receta.atencionId, id));
    // La cita vuelve a «en espera»: el paciente sigue en el consultorio.
    await tx
      .update(cita)
      .set({ atencionId: null, estado: "EN_ESPERA", actualizadoEn: sql`now()` })
      .where(eq(cita.atencionId, id));
    await tx.delete(diagnostico).where(eq(diagnostico.atencionId, id));
    await tx.delete(atencion).where(eq(atencion.id, id));
  });
  await auditarCtx(ctx, {
    accion: "ATENCION_DESCARTAR",
    entidad: "atencion",
    entidadId: id,
    pacienteId: fila.a.pacienteId,
    detalle: { motivo: motivo.trim().slice(0, 300) },
  });
  return fila.a.pacienteId;
}

// ---------------------------------------------------------------------------
// Firma y correcciones
// ---------------------------------------------------------------------------

function sello(datos: Record<string, unknown>): string {
  return sha256(jsonCanonico(datos));
}

function exigirFirmante(ctx: Contexto) {
  exigirProfesional(ctx);
  if (!ctx.usuario.colegiatura) {
    throw new ErrorValidacion("Tu usuario no tiene colegiatura registrada; no puedes firmar.");
  }
}

function validarParaFirma(c: ContenidoFirmado) {
  const campos: Record<string, string> = {};
  if (!c.motivo) campos.motivo = "El motivo de consulta es obligatorio para firmar";
  if (c.diagnosticos.length === 0) campos.diagnosticos = "Registra al menos un diagnóstico CIE-10";
  if (Object.keys(campos).length) throw new ErrorValidacion("Faltan datos para firmar.", campos);
}

/**
 * Firma la atención: registra fecha y hora, profesional, colegiatura y un sello
 * SHA-256 del contenido. Desde ese momento la base de datos la hace inmutable.
 */
export async function firmarAtencion(ctx: Contexto, id: string): Promise<void> {
  const fila = await cargar(ctx, id);
  await exigir(ctx, "atencion.firmar", {
    accion: "ATENCION_FIRMAR",
    entidad: "atencion",
    entidadId: id,
    pacienteId: fila.a.pacienteId,
  });
  exigirFirmante(ctx);
  if (fila.a.estado === "FIRMADA") throw new ErrorValidacion("La atención ya está firmada.");
  if (fila.a.profesionalId !== ctx.usuario.id) {
    throw new ErrorValidacion("Solo el profesional autor puede firmar esta atención.");
  }
  const dx = await ctx.db
    .select({
      cie10: diagnostico.cie10,
      descripcion: diagnostico.descripcion,
      tipo: diagnostico.tipo,
    })
    .from(diagnostico)
    .where(eq(diagnostico.atencionId, id))
    .orderBy(asc(diagnostico.orden));
  const contenido = contenidoDe(fila.a, dx);
  validarParaFirma(contenido);
  const firmadaEn = new Date();
  const hash = sello({
    atencionId: id,
    pacienteId: fila.a.pacienteId,
    contenido,
    profesionalId: ctx.usuario.id,
    colegiatura: ctx.usuario.colegiatura,
    firmadaEn: firmadaEn.toISOString(),
  });
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(atencion)
      .set({
        estado: "FIRMADA",
        firmadaEn,
        firmadaPor: ctx.usuario.id,
        colegiaturaFirma: ctx.usuario.colegiatura,
        nombreFirma: ctx.usuario.nombre,
        firmaHash: hash,
        actualizadoEn: sql`now()`,
      })
      .where(and(eq(atencion.id, id), eq(atencion.estado, "BORRADOR")));
    await tx.insert(versionClinica).values({
      entidad: "atencion",
      entidadId: id,
      version: 1,
      contenido,
      autorId: ctx.usuario.id,
      colegiatura: ctx.usuario.colegiatura,
      fecha: firmadaEn,
      motivo: "Firma original",
      selloHash: hash,
    });
    // La cita asociada (si la hay) queda atendida.
    await tx
      .update(cita)
      .set({ estado: "ATENDIDA", actualizadoEn: sql`now()` })
      .where(and(eq(cita.atencionId, id), eq(cita.estado, "EN_ATENCION")));
  });
  await auditarCtx(ctx, {
    accion: "ATENCION_FIRMAR",
    entidad: "atencion",
    entidadId: id,
    pacienteId: fila.a.pacienteId,
    detalle: { sello: hash },
  });
}

export const correccionEsquema = z.object({
  motivo: z
    .string()
    .trim()
    .min(10, "Explica el motivo de la corrección (mínimo 10 caracteres)")
    .max(1000),
  contenido: contenidoEsquema,
  diagnosticos: z.array(diagnosticoEsquema).min(1, "Registra al menos un diagnóstico"),
});

/**
 * Corrige una atención firmada sin modificarla: añade una versión nueva con
 * autor, fecha, motivo y un sello encadenado al de la versión anterior.
 */
export async function corregirAtencion(
  ctx: Contexto,
  id: string,
  entrada: unknown,
): Promise<number> {
  const fila = await cargar(ctx, id);
  await exigir(ctx, "atencion.firmar", {
    accion: "ATENCION_CORREGIR",
    entidad: "atencion",
    entidadId: id,
    pacienteId: fila.a.pacienteId,
  });
  exigirFirmante(ctx);
  if (fila.a.estado !== "FIRMADA")
    throw new ErrorValidacion("Solo se corrigen atenciones firmadas.");
  let e: z.output<typeof correccionEsquema>;
  try {
    e = validar(correccionEsquema, entrada);
  } catch (err) {
    // El motivo de la corrección no debe confundirse con el motivo de consulta.
    if (err instanceof ErrorValidacion) {
      const campos: Record<string, string> = {};
      for (const [k, v] of Object.entries(err.campos)) {
        campos[k === "motivo" ? "motivoCorreccion" : k.replace(/^contenido./, "")] = v;
      }
      throw new ErrorValidacion(err.message, campos);
    }
    throw err;
  }
  const codigos = await ctx.db.select().from(cie10);
  const catalogo = new Map(codigos.map((c) => [c.codigo, c]));
  const dx: DiagnosticoVista[] = e.diagnosticos.map((d, i) => {
    const c = catalogo.get(d.cie10);
    if (!c?.activo) {
      throw new ErrorValidacion("Código CIE-10 no válido.", {
        [`diagnosticos.${i}`]: `${d.cie10} no está en el catálogo`,
      });
    }
    return { cie10: c.codigo, descripcion: d.descripcion || c.descripcion, tipo: d.tipo };
  });
  const contenido: ContenidoFirmado = { ...e.contenido, diagnosticos: dx };
  validarParaFirma(contenido);

  const version = await ctx.db.transaction(async (tx) => {
    // Bloqueo de la fila para numerar versiones sin carreras.
    await tx.execute(sql`SELECT id FROM atencion WHERE id = ${id} FOR UPDATE`);
    const [ultima] = await tx
      .select()
      .from(versionClinica)
      .where(and(eq(versionClinica.entidad, "atencion"), eq(versionClinica.entidadId, id)))
      .orderBy(desc(versionClinica.version))
      .limit(1);
    if (!ultima) throw new Error("Atención firmada sin versión original");
    if (jsonCanonico(ultima.contenido) === jsonCanonico(contenido)) {
      throw new ErrorValidacion("La corrección no cambia el contenido.");
    }
    const fecha = new Date();
    const nueva = ultima.version + 1;
    await tx.insert(versionClinica).values({
      entidad: "atencion",
      entidadId: id,
      version: nueva,
      contenido,
      autorId: ctx.usuario.id,
      colegiatura: ctx.usuario.colegiatura,
      fecha,
      motivo: e.motivo,
      selloHash: sello({
        anterior: ultima.selloHash,
        version: nueva,
        contenido,
        autorId: ctx.usuario.id,
        colegiatura: ctx.usuario.colegiatura,
        fecha: fecha.toISOString(),
        motivo: e.motivo,
      }),
    });
    return nueva;
  });
  await auditarCtx(ctx, {
    accion: "ATENCION_CORREGIR",
    entidad: "atencion",
    entidadId: id,
    pacienteId: fila.a.pacienteId,
    detalle: { version, motivo: e.motivo.slice(0, 300) },
  });
  return version;
}

/** Búsqueda en el catálogo CIE-10 por código o descripción (sin tildes). */
export async function buscarCie10(ctx: Contexto, q: string, limite = 15) {
  await exigir(ctx, "clinico.leer");
  const t = q.trim();
  if (t.length < 1) return [];
  const codigo = t.toUpperCase().replace(/\s/g, "");
  return ctx.db
    .select({ codigo: cie10.codigo, descripcion: cie10.descripcion })
    .from(cie10)
    .where(
      and(
        eq(cie10.activo, true),
        sql`(${cie10.codigo} LIKE ${codigo + "%"}
          OR public.f_unaccent(lower(${cie10.descripcion})) LIKE '%' || public.f_unaccent(lower(${t})) || '%'
          OR ${t} <% public.f_unaccent(lower(${cie10.descripcion})))`,
      ),
    )
    .orderBy(sql`${cie10.codigo} LIKE ${codigo + "%"} DESC`, cie10.codigo)
    .limit(limite);
}
