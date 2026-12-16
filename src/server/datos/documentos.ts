import { and, asc, desc, eq, inArray, max, sql } from "drizzle-orm";
import { z } from "zod";
import {
  atencion,
  configuracion,
  consentimiento,
  diagnostico,
  documento,
  paciente,
  plantillaDocumento,
  responsable,
} from "@/db/schema";
import { MARCADORES } from "@/db/plantillas";
import { esFechaIso } from "@/lib/agenda-fechas";
import { edadTexto, esMenor, fechaCorta, fechaHora, hoyISO, nombreCompleto } from "@/lib/formato";
import { jsonCanonico } from "@/lib/json-canonico";
import { mostrarRegistro } from "@/lib/registro";
import {
  auditarCtx,
  ErrorNoEncontrado,
  ErrorValidacion,
  exigir,
  puede,
  type Contexto,
} from "../contexto";
import { sha256 } from "../cripto";
import { validar } from "./pacientes";

export type TipoDocumento = (typeof documento.$inferSelect)["tipo"];

export const ETIQUETA_TIPO_DOCUMENTO: Record<TipoDocumento, string> = {
  JUSTIFICANTE: "Justificante de asistencia",
  DESCANSO_MEDICO: "Descanso médico",
  INFORME_MEDICO: "Informe médico",
  CONSTANCIA: "Constancia",
  ALTA: "Informe de alta",
  CONSENTIMIENTO: "Consentimiento informado",
};

/** Tipos sin datos clínicos: los puede emitir el Asistente. */
export const TIPOS_ADMINISTRATIVOS: TipoDocumento[] = ["JUSTIFICANTE"];
/** Tipos que se emiten desde el formulario general (el consentimiento tiene el suyo). */
export const TIPOS_EMITIBLES: TipoDocumento[] = [
  "JUSTIFICANTE",
  "DESCANSO_MEDICO",
  "INFORME_MEDICO",
  "CONSTANCIA",
  "ALTA",
];

/** Campos propios de cada tipo ({{campo.x}} en las plantillas). */
export const CAMPOS_TIPO: Record<
  TipoDocumento,
  { clave: string; etiqueta: string; tipo: "texto" | "fecha" | "hora" | "numero" | "area" }[]
> = {
  JUSTIFICANTE: [
    { clave: "hora_llegada", etiqueta: "Hora de llegada", tipo: "hora" },
    { clave: "hora_salida", etiqueta: "Hora de salida", tipo: "hora" },
  ],
  DESCANSO_MEDICO: [
    { clave: "dias", etiqueta: "Días de descanso", tipo: "numero" },
    { clave: "desde", etiqueta: "Desde", tipo: "fecha" },
    { clave: "hasta", etiqueta: "Hasta", tipo: "fecha" },
  ],
  INFORME_MEDICO: [
    { clave: "resumen", etiqueta: "Resumen", tipo: "area" },
    { clave: "recomendaciones", etiqueta: "Recomendaciones", tipo: "area" },
  ],
  CONSTANCIA: [{ clave: "detalle", etiqueta: "Detalle", tipo: "area" }],
  ALTA: [
    { clave: "evolucion", etiqueta: "Evolución y tratamiento", tipo: "area" },
    { clave: "indicaciones", etiqueta: "Indicaciones al alta", tipo: "area" },
  ],
  CONSENTIMIENTO: [],
};

const MARCADORES_CLINICOS = new Set(["atencion.diagnosticos"]);

/** Sustituye {{marcador}}; los desconocidos quedan como «[marcador]» para que se vean. */
export function renderizar(cuerpo: string, valores: Record<string, string>): string {
  return cuerpo.replace(/\{\{\s*([a-z_.]+)\s*\}\}/g, (_, k: string) =>
    k in valores ? valores[k]! : `[${k}]`,
  );
}

/** Marcadores no admitidos en un cuerpo de plantilla. */
export function marcadoresDesconocidos(cuerpo: string, tipo: TipoDocumento): string[] {
  const validos = new Set<string>([
    ...MARCADORES,
    ...CAMPOS_TIPO[tipo].map((c) => `campo.${c.clave}`),
    ...(tipo === "CONSENTIMIENTO"
      ? [
          "campo.firmante",
          "campo.en_calidad",
          "campo.procedimiento",
          "campo.riesgos",
          "campo.alternativas",
        ]
      : []),
  ]);
  return [...cuerpo.matchAll(/\{\{\s*([a-z_.]+)\s*\}\}/g)]
    .map((m) => m[1]!)
    .filter((k) => !validos.has(k));
}

function formatearCampo(valor: string, tipo: string): string {
  if (tipo === "fecha" && esFechaIso(valor)) return fechaCorta(valor);
  return valor;
}

/** Valores de los marcadores para un paciente (y atención, si la hay). */
async function valoresBase(
  ctx: Contexto,
  pacienteId: string,
  atencionId: string | null | undefined,
): Promise<Record<string, string>> {
  const [p] = await ctx.db.select().from(paciente).where(eq(paciente.id, pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");
  const [conf] = await ctx.db.select().from(configuracion).limit(1);
  const v: Record<string, string> = {
    "paciente.nombre": nombreCompleto(p),
    "paciente.documento": `${p.tipoDocumento} ${p.numeroDocumento}`,
    "paciente.nhc": p.nhc,
    "paciente.edad": edadTexto(p.fechaNac),
    hoy: fechaCorta(hoyISO()),
    "profesional.nombre": ctx.usuario.nombre,
    "profesional.colegiatura": mostrarRegistro(ctx.usuario.colegiatura),
    "consultorio.nombre": conf?.nombreConsultorio ?? "",
    "consultorio.direccion": conf?.direccion ?? "",
    "atencion.fecha": fechaCorta(hoyISO()),
    "atencion.diagnosticos": "—",
  };
  if (atencionId) {
    const [a] = await ctx.db
      .select({ pacienteId: atencion.pacienteId, fecha: atencion.fechaHora })
      .from(atencion)
      .where(eq(atencion.id, atencionId));
    if (!a || a.pacienteId !== pacienteId) throw new ErrorNoEncontrado("Atención");
    v["atencion.fecha"] = fechaHora(a.fecha);
    if (puede(ctx, "clinico.leer")) {
      const dx = await ctx.db
        .select({ cie10: diagnostico.cie10, descripcion: diagnostico.descripcion })
        .from(diagnostico)
        .where(eq(diagnostico.atencionId, atencionId))
        .orderBy(asc(diagnostico.orden));
      if (dx.length)
        v["atencion.diagnosticos"] = dx.map((d) => `${d.cie10} ${d.descripcion}`).join("; ");
    }
  }
  if (!puede(ctx, "clinico.leer")) {
    for (const k of MARCADORES_CLINICOS) v[k] = "[restringido]";
  }
  return v;
}

function permisoTipo(tipo: TipoDocumento) {
  return TIPOS_ADMINISTRATIVOS.includes(tipo) ? "documento.administrativo" : "documento.emitir";
}

// ---------------------------------------------------------------------------
// Plantillas
// ---------------------------------------------------------------------------

/** Última versión activa de cada plantilla (por tipo). */
export async function plantillasVigentes(ctx: Contexto, tipo?: TipoDocumento) {
  const ultimas = ctx.db
    .select({
      tipo: plantillaDocumento.tipo,
      nombre: plantillaDocumento.nombre,
      v: max(plantillaDocumento.version).as("v"),
    })
    .from(plantillaDocumento)
    .groupBy(plantillaDocumento.tipo, plantillaDocumento.nombre)
    .as("u");
  return ctx.db
    .select({
      id: plantillaDocumento.id,
      tipo: plantillaDocumento.tipo,
      nombre: plantillaDocumento.nombre,
      version: plantillaDocumento.version,
      titulo: plantillaDocumento.titulo,
      cuerpo: plantillaDocumento.cuerpo,
      activa: plantillaDocumento.activa,
      creadoEn: plantillaDocumento.creadoEn,
    })
    .from(plantillaDocumento)
    .innerJoin(
      ultimas,
      and(
        eq(ultimas.tipo, plantillaDocumento.tipo),
        eq(ultimas.nombre, plantillaDocumento.nombre),
        eq(ultimas.v, plantillaDocumento.version),
      ),
    )
    .where(tipo ? eq(plantillaDocumento.tipo, tipo) : undefined)
    .orderBy(asc(plantillaDocumento.tipo), asc(plantillaDocumento.nombre));
}

export async function historialPlantilla(ctx: Contexto, tipo: TipoDocumento, nombre: string) {
  await exigir(ctx, "plantillas.gestionar", { accion: "PLANTILLA_LEER" });
  return ctx.db
    .select()
    .from(plantillaDocumento)
    .where(and(eq(plantillaDocumento.tipo, tipo), eq(plantillaDocumento.nombre, nombre)))
    .orderBy(desc(plantillaDocumento.version));
}

export const plantillaEsquema = z.object({
  tipo: z.enum([
    "JUSTIFICANTE",
    "DESCANSO_MEDICO",
    "INFORME_MEDICO",
    "CONSTANCIA",
    "ALTA",
    "CONSENTIMIENTO",
  ]),
  nombre: z.string().trim().min(3, "Nombre obligatorio").max(100),
  titulo: z.string().trim().min(3, "Título obligatorio").max(150),
  cuerpo: z.string().trim().min(10, "Escribe el texto").max(20000),
});

/** Crea una plantilla nueva o la siguiente versión de una existente (nunca edita). */
export async function guardarPlantilla(ctx: Contexto, entrada: unknown): Promise<number> {
  await exigir(ctx, "plantillas.gestionar", { accion: "PLANTILLA_GUARDAR" });
  const p = validar(plantillaEsquema, entrada);
  const desconocidos = marcadoresDesconocidos(p.cuerpo, p.tipo);
  if (desconocidos.length) {
    throw new ErrorValidacion("La plantilla usa marcadores no admitidos.", {
      cuerpo: `No admitidos: ${desconocidos.map((d) => `{{${d}}}`).join(", ")}`,
    });
  }
  const [u] = await ctx.db
    .select({ v: max(plantillaDocumento.version) })
    .from(plantillaDocumento)
    .where(and(eq(plantillaDocumento.tipo, p.tipo), eq(plantillaDocumento.nombre, p.nombre)));
  const version = (u?.v ?? 0) + 1;
  const [fila] = await ctx.db
    .insert(plantillaDocumento)
    .values({ ...p, version, creadoPor: ctx.usuario.id })
    .returning({ id: plantillaDocumento.id });
  await auditarCtx(ctx, {
    accion: "PLANTILLA_GUARDAR",
    entidad: "plantilla_documento",
    entidadId: fila!.id,
    detalle: { tipo: p.tipo, nombre: p.nombre, version },
  });
  return version;
}

export async function cambiarActivaPlantilla(ctx: Contexto, id: string, activa: boolean) {
  await exigir(ctx, "plantillas.gestionar", {
    accion: "PLANTILLA_ACTIVA",
    entidad: "plantilla_documento",
    entidadId: id,
  });
  await ctx.db.update(plantillaDocumento).set({ activa }).where(eq(plantillaDocumento.id, id));
  await auditarCtx(ctx, {
    accion: "PLANTILLA_ACTIVA",
    entidad: "plantilla_documento",
    entidadId: id,
    detalle: { activa },
  });
}

// ---------------------------------------------------------------------------
// Documentos
// ---------------------------------------------------------------------------

export const prepararEsquema = z.object({
  pacienteId: z.uuid(),
  atencionId: z
    .union([z.literal(""), z.uuid()])
    .transform((v) => v || null)
    .nullish(),
  plantillaId: z.uuid({ message: "Elige una plantilla" }),
  campos: z.record(z.string(), z.string().max(5000)).optional().default({}),
});

/** Genera el texto de un documento a partir de su plantilla (sin guardar nada). */
export async function prepararDocumento(ctx: Contexto, entrada: unknown) {
  const e = validar(prepararEsquema, entrada);
  const [pl] = await ctx.db
    .select()
    .from(plantillaDocumento)
    .where(eq(plantillaDocumento.id, e.plantillaId));
  if (!pl || !pl.activa) throw new ErrorNoEncontrado("Plantilla");
  await exigir(ctx, permisoTipo(pl.tipo), {
    accion: "DOCUMENTO_PREPARAR",
    pacienteId: e.pacienteId,
  });
  const valores = await valoresBase(ctx, e.pacienteId, e.atencionId);
  for (const c of CAMPOS_TIPO[pl.tipo]) {
    valores[`campo.${c.clave}`] = formatearCampo(e.campos[c.clave]?.trim() ?? "", c.tipo) || "____";
  }
  return { plantilla: pl, titulo: pl.titulo, cuerpo: renderizar(pl.cuerpo, valores) };
}

export const emitirDocumentoEsquema = z.object({
  pacienteId: z.uuid(),
  atencionId: z
    .union([z.literal(""), z.uuid()])
    .transform((v) => v || null)
    .nullish(),
  plantillaId: z.uuid(),
  titulo: z.string().trim().min(3, "Título obligatorio").max(150),
  cuerpo: z.string().trim().min(10, "El documento está vacío").max(20000),
});

function selloDocumento(d: Record<string, unknown>) {
  return sha256(jsonCanonico(d));
}

async function insertarDocumento(
  ctx: Contexto,
  d: {
    pacienteId: string;
    atencionId: string | null;
    tipo: TipoDocumento;
    plantillaId: string | null;
    plantillaVersion: number | null;
    titulo: string;
    cuerpo: string;
  },
  tx: Pick<Contexto["db"], "insert"> = ctx.db,
) {
  const emitidoEn = new Date();
  const sello = selloDocumento({
    ...d,
    emitidoPor: ctx.usuario.id,
    colegiatura: ctx.usuario.colegiatura,
    emitidoEn: emitidoEn.toISOString(),
  });
  const [fila] = await tx
    .insert(documento)
    .values({
      ...d,
      emitidoPor: ctx.usuario.id,
      nombreProfesional: ctx.usuario.nombre,
      colegiatura: ctx.usuario.colegiatura,
      emitidoEn,
      selloHash: sello,
    })
    .returning({ id: documento.id });
  return { id: fila!.id, sello };
}

/** Emite el documento con el texto final (revisado por el usuario). Queda sellado. */
export async function emitirDocumento(ctx: Contexto, entrada: unknown): Promise<string> {
  const e = validar(emitirDocumentoEsquema, entrada);
  const [pl] = await ctx.db
    .select()
    .from(plantillaDocumento)
    .where(eq(plantillaDocumento.id, e.plantillaId));
  if (!pl || !pl.activa) throw new ErrorNoEncontrado("Plantilla");
  if (pl.tipo === "CONSENTIMIENTO") {
    throw new ErrorValidacion("Los consentimientos se generan desde su propio formulario.");
  }
  await exigir(ctx, permisoTipo(pl.tipo), {
    accion: "DOCUMENTO_EMITIR",
    pacienteId: e.pacienteId,
    detalle: { tipo: pl.tipo },
  });
  if (pl.tipo !== "JUSTIFICANTE" && !ctx.usuario.colegiatura) {
    throw new ErrorValidacion(
      "Tu usuario no tiene colegiatura registrada; no puedes emitir este documento.",
    );
  }
  await valoresBase(ctx, e.pacienteId, e.atencionId); // valida paciente y atención
  if (/\{\{[^}]*\}\}|\[[a-z]+\.[a-z_]+\]/.test(e.cuerpo)) {
    throw new ErrorValidacion("Quedan marcadores sin completar en el texto.", {
      cuerpo: "Revisa los textos entre corchetes o llaves",
    });
  }
  const { id, sello } = await insertarDocumento(ctx, {
    pacienteId: e.pacienteId,
    atencionId: e.atencionId ?? null,
    tipo: pl.tipo,
    plantillaId: pl.id,
    plantillaVersion: pl.version,
    titulo: e.titulo,
    cuerpo: e.cuerpo,
  });
  await auditarCtx(ctx, {
    accion: "DOCUMENTO_EMITIR",
    entidad: "documento",
    entidadId: id,
    pacienteId: e.pacienteId,
    detalle: { tipo: pl.tipo, plantillaVersion: pl.version, sello },
  });
  return id;
}

async function cargarDocumento(ctx: Contexto, id: string) {
  const [d] = await ctx.db.select().from(documento).where(eq(documento.id, id));
  if (!d) throw new ErrorNoEncontrado("Documento");
  return d;
}

/** Lectura: los administrativos con paciente.leer; el resto exige lectura clínica. */
export async function obtenerDocumento(ctx: Contexto, id: string, auditar = true) {
  const d = await cargarDocumento(ctx, id);
  await exigir(ctx, TIPOS_ADMINISTRATIVOS.includes(d.tipo) ? "paciente.leer" : "clinico.leer", {
    accion: "DOCUMENTO_LEER",
    entidad: "documento",
    entidadId: id,
    pacienteId: d.pacienteId,
  });
  const [p] = await ctx.db.select().from(paciente).where(eq(paciente.id, d.pacienteId));
  if (auditar) {
    await auditarCtx(ctx, {
      accion: "DOCUMENTO_LEER",
      entidad: "documento",
      entidadId: id,
      pacienteId: d.pacienteId,
    });
  }
  return { ...d, paciente: nombreCompleto(p!), nhc: p!.nhc };
}

export async function anularDocumento(ctx: Contexto, id: string, motivo: string) {
  const d = await cargarDocumento(ctx, id);
  await exigir(ctx, permisoTipo(d.tipo), {
    accion: "DOCUMENTO_ANULAR",
    entidad: "documento",
    entidadId: id,
    pacienteId: d.pacienteId,
  });
  if (d.anuladoEn) throw new ErrorValidacion("El documento ya está anulado.");
  if (d.emitidoPor !== ctx.usuario.id)
    throw new ErrorValidacion("Solo quien lo emitió puede anularlo.");
  if (d.tipo === "CONSENTIMIENTO")
    throw new ErrorValidacion("Un consentimiento se revoca, no se anula.");
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(documento)
    .set({
      anuladoEn: sql`now()`,
      anuladoPor: ctx.usuario.id,
      motivoAnulacion: motivo.trim().slice(0, 500),
    })
    .where(eq(documento.id, id));
  await auditarCtx(ctx, {
    accion: "DOCUMENTO_ANULAR",
    entidad: "documento",
    entidadId: id,
    pacienteId: d.pacienteId,
  });
}

export async function documentosPaciente(ctx: Contexto, pacienteId: string, atencionId?: string) {
  await exigir(ctx, "paciente.leer", { accion: "DOCUMENTO_LEER", pacienteId });
  const clinico = puede(ctx, "clinico.leer");
  return ctx.db
    .select({
      id: documento.id,
      tipo: documento.tipo,
      titulo: documento.titulo,
      emitidoEn: documento.emitidoEn,
      nombreProfesional: documento.nombreProfesional,
      anuladoEn: documento.anuladoEn,
      atencionId: documento.atencionId,
    })
    .from(documento)
    .where(
      and(
        eq(documento.pacienteId, pacienteId),
        atencionId ? eq(documento.atencionId, atencionId) : undefined,
        clinico ? undefined : inArray(documento.tipo, TIPOS_ADMINISTRATIVOS),
      ),
    )
    .orderBy(desc(documento.emitidoEn));
}

// ---------------------------------------------------------------------------
// Consentimientos
// ---------------------------------------------------------------------------

export const consentimientoEsquema = z.object({
  pacienteId: z.uuid(),
  atencionId: z
    .union([z.literal(""), z.uuid()])
    .transform((v) => v || null)
    .nullish(),
  plantillaId: z.uuid({ message: "Elige una plantilla" }),
  procedimiento: z.string().trim().min(3, "Describe el procedimiento").max(1000),
  riesgos: z.string().trim().min(3, "Describe los riesgos").max(3000),
  alternativas: z
    .string()
    .trim()
    .max(2000)
    .transform((v) => (v === "" ? null : v))
    .nullish(),
  /** "PACIENTE" o el id de un responsable registrado. */
  firmante: z.string().min(1, "Indica quién firma"),
});

/**
 * Genera el consentimiento (documento sellado + registro pendiente de firma).
 * En menores firma obligatoriamente un responsable registrado.
 */
export async function crearConsentimiento(ctx: Contexto, entrada: unknown): Promise<string> {
  const e = validar(consentimientoEsquema, entrada);
  await exigir(ctx, "documento.emitir", {
    accion: "CONSENTIMIENTO_CREAR",
    pacienteId: e.pacienteId,
  });
  if (!ctx.usuario.colegiatura) {
    throw new ErrorValidacion("Tu usuario no tiene colegiatura registrada.");
  }
  const [pl] = await ctx.db
    .select()
    .from(plantillaDocumento)
    .where(eq(plantillaDocumento.id, e.plantillaId));
  if (!pl || !pl.activa || pl.tipo !== "CONSENTIMIENTO") throw new ErrorNoEncontrado("Plantilla");
  const [p] = await ctx.db.select().from(paciente).where(eq(paciente.id, e.pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");

  let firmante = nombreCompleto(p);
  let firmanteDocumento: string | null = `${p.tipoDocumento} ${p.numeroDocumento}`;
  let parentesco: string | null = null;
  if (e.firmante === "PACIENTE") {
    if (esMenor(p.fechaNac)) {
      throw new ErrorValidacion("El paciente es menor de edad: debe firmar un responsable.", {
        firmante: "Elige un responsable",
      });
    }
  } else {
    const [r] = await ctx.db
      .select()
      .from(responsable)
      .where(and(eq(responsable.id, e.firmante), eq(responsable.pacienteId, p.id)));
    if (!r)
      throw new ErrorValidacion("Revisa los campos marcados.", {
        firmante: "Responsable no válido",
      });
    firmante = r.nombre;
    firmanteDocumento = r.numeroDocumento ? `${r.tipoDocumento} ${r.numeroDocumento}` : null;
    parentesco = r.parentesco;
  }

  const valores = await valoresBase(ctx, e.pacienteId, e.atencionId);
  Object.assign(valores, {
    "campo.firmante": `${firmante}${firmanteDocumento ? `, con ${firmanteDocumento}` : ""}`,
    "campo.en_calidad": parentesco
      ? `, en calidad de ${parentesco.toLowerCase()} del paciente`
      : "",
    "campo.procedimiento": e.procedimiento,
    "campo.riesgos": e.riesgos,
    "campo.alternativas": e.alternativas ?? "Ninguna indicada",
  });
  const cuerpo = renderizar(pl.cuerpo, valores);

  const id = await ctx.db.transaction(async (tx) => {
    const doc = await insertarDocumento(
      ctx,
      {
        pacienteId: p.id,
        atencionId: e.atencionId ?? null,
        tipo: "CONSENTIMIENTO",
        plantillaId: pl.id,
        plantillaVersion: pl.version,
        titulo: pl.titulo,
        cuerpo,
      },
      tx,
    );
    const [c] = await tx
      .insert(consentimiento)
      .values({
        pacienteId: p.id,
        atencionId: e.atencionId ?? null,
        documentoId: doc.id,
        procedimiento: e.procedimiento,
        riesgos: e.riesgos,
        alternativas: e.alternativas ?? null,
        firmante,
        firmanteDocumento,
        parentesco,
        creadoPor: ctx.usuario.id,
      })
      .returning({ id: consentimiento.id });
    return c!.id;
  });
  await auditarCtx(ctx, {
    accion: "CONSENTIMIENTO_CREAR",
    entidad: "consentimiento",
    entidadId: id,
    pacienteId: p.id,
    detalle: { representante: !!parentesco },
  });
  return id;
}

export async function obtenerConsentimiento(ctx: Contexto, id: string) {
  const [c] = await ctx.db.select().from(consentimiento).where(eq(consentimiento.id, id));
  if (!c) throw new ErrorNoEncontrado("Consentimiento");
  await exigir(ctx, "clinico.leer", {
    accion: "CONSENTIMIENTO_LEER",
    entidad: "consentimiento",
    entidadId: id,
    pacienteId: c.pacienteId,
  });
  return c;
}

export async function revocarConsentimiento(ctx: Contexto, id: string, motivo: string) {
  const [c] = await ctx.db.select().from(consentimiento).where(eq(consentimiento.id, id));
  if (!c) throw new ErrorNoEncontrado("Consentimiento");
  await exigir(ctx, "consentimiento.registrar", {
    accion: "CONSENTIMIENTO_REVOCAR",
    entidad: "consentimiento",
    entidadId: id,
    pacienteId: c.pacienteId,
  });
  if (c.estado === "REVOCADO") throw new ErrorValidacion("Ya está revocado.");
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(consentimiento)
    .set({
      estado: "REVOCADO",
      revocadoEn: sql`now()`,
      motivoRevocacion: motivo.trim().slice(0, 500),
      actualizadoEn: sql`now()`,
    })
    .where(eq(consentimiento.id, id));
  await auditarCtx(ctx, {
    accion: "CONSENTIMIENTO_REVOCAR",
    entidad: "consentimiento",
    entidadId: id,
    pacienteId: c.pacienteId,
  });
}

/** Consentimientos de un paciente. El Asistente los ve (sin texto) para cargar la firma. */
export async function consentimientosPaciente(ctx: Contexto, pacienteId: string) {
  await exigir(ctx, "paciente.leer", { accion: "CONSENTIMIENTO_LEER", pacienteId });
  const clinico = puede(ctx, "clinico.leer");
  const filas = await ctx.db
    .select()
    .from(consentimiento)
    .where(eq(consentimiento.pacienteId, pacienteId))
    .orderBy(desc(consentimiento.creadoEn));
  return filas.map((c) => ({
    id: c.id,
    documentoId: c.documentoId,
    estado: c.estado,
    firmante: c.firmante,
    parentesco: c.parentesco,
    creadoEn: c.creadoEn,
    firmadoEn: c.firmadoEn,
    revocadoEn: c.revocadoEn,
    procedimiento: clinico ? c.procedimiento : null,
  }));
}

/** Consentimiento asociado a un documento (si lo es). */
export async function consentimientoDeDocumento(ctx: Contexto, documentoId: string) {
  await exigir(ctx, "clinico.leer", {
    accion: "CONSENTIMIENTO_LEER",
    entidad: "documento",
    entidadId: documentoId,
  });
  const [c] = await ctx.db
    .select()
    .from(consentimiento)
    .where(eq(consentimiento.documentoId, documentoId));
  return c ?? null;
}
