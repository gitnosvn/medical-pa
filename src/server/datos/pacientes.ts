import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { buscarPacientes } from "@/db/busqueda";
import {
  adjunto,
  antecedente,
  atencion,
  configuracion,
  diagnostico,
  paciente,
  responsable,
  usuario,
  versionClinica,
} from "@/db/schema";
import { edadTexto, esMenor, hoyISO, nombreCompleto } from "@/lib/formato";
import {
  auditarCtx,
  ErrorNoEncontrado,
  ErrorValidacion,
  exigir,
  puede,
  type Contexto,
} from "../contexto";

// ---------------------------------------------------------------------------
// Validación de entrada
// ---------------------------------------------------------------------------

const textoOpc = z
  .string()
  .trim()
  .max(500)
  .transform((v) => (v === "" ? null : v))
  .nullish();

export const TIPOS_DOCUMENTO = ["DNI", "CE", "PAS", "CPP", "CNV", "OTRO"] as const;

export const responsableEsquema = z.object({
  nombre: z.string().trim().min(3, "Nombre del responsable obligatorio").max(200),
  tipoDocumento: z.enum(TIPOS_DOCUMENTO),
  numeroDocumento: z.string().trim().min(3, "Documento del responsable obligatorio").max(20),
  parentesco: z.string().trim().min(2, "Parentesco obligatorio").max(60),
  telefono: textoOpc,
  domicilio: textoOpc,
});

export const pacienteEsquema = z
  .object({
    tipoDocumento: z.enum(TIPOS_DOCUMENTO),
    numeroDocumento: z.string().trim().max(20).optional().default(""),
    sinDocumento: z.boolean().default(false),
    nombres: z.string().trim().min(1, "Nombres obligatorios").max(120),
    apellido1: z.string().trim().min(1, "Primer apellido obligatorio").max(80),
    apellido2: textoOpc,
    sexo: z.enum(["F", "M", "X"], { message: "Sexo obligatorio" }),
    fechaNac: z.iso.date({ message: "Fecha de nacimiento no válida" }),
    telefono: z
      .string()
      .trim()
      .max(20)
      .regex(/^[0-9+ ()-]*$/, "Teléfono no válido")
      .transform((v) => (v === "" ? null : v.replace(/[\s()-]/g, "")))
      .nullish(),
    email: z
      .union([z.literal(""), z.email("Correo no válido")])
      .transform((v) => (v === "" ? null : v))
      .nullish(),
    domicilio: textoOpc,
    estadoCivil: textoOpc,
    instruccion: textoOpc,
    ocupacion: textoOpc,
    grupoSanguineo: z
      .enum(["", "A", "B", "AB", "O"])
      .transform((v) => v || null)
      .nullish(),
    factorRh: z
      .enum(["", "+", "-"])
      .transform((v) => v || null)
      .nullish(),
    seguro: textoOpc,
    /** Canal de recordatorios y consentimiento explícito del paciente. */
    recordatorioCanal: z.enum(["NINGUNO", "EMAIL", "WHATSAPP"]).optional().default("NINGUNO"),
    recordatorioConsentimiento: z.boolean().optional().default(false),
    responsable: responsableEsquema.optional(),
  })
  .superRefine((p, c) => {
    if (p.recordatorioCanal !== "NINGUNO" && !p.recordatorioConsentimiento) {
      c.addIssue({
        code: "custom",
        path: ["recordatorioConsentimiento"],
        message: "Marca el consentimiento del paciente o elige «Ninguno»",
      });
    }
    if (p.recordatorioCanal === "EMAIL" && !p.email) {
      c.addIssue({
        code: "custom",
        path: ["email"],
        message: "Indica el correo para los recordatorios",
      });
    }
    if (p.recordatorioCanal === "WHATSAPP" && !p.telefono) {
      c.addIssue({
        code: "custom",
        path: ["telefono"],
        message: "Indica el teléfono para los recordatorios",
      });
    }
    if (p.fechaNac > hoyISO()) {
      c.addIssue({
        code: "custom",
        path: ["fechaNac"],
        message: "La fecha de nacimiento es futura",
      });
    }
    if (!p.sinDocumento) {
      if (!p.numeroDocumento) {
        c.addIssue({
          code: "custom",
          path: ["numeroDocumento"],
          message: "Número de documento obligatorio (o marca «sin documento»)",
        });
      } else if (p.tipoDocumento === "DNI" && !/^[0-9]{8}$/.test(p.numeroDocumento)) {
        c.addIssue({
          code: "custom",
          path: ["numeroDocumento"],
          message: "El DNI tiene 8 dígitos",
        });
      }
    }
  });

export type PacienteEntrada = z.input<typeof pacienteEsquema>;

function erroresZod(e: z.ZodError): Record<string, string> {
  const campos: Record<string, string> = {};
  for (const i of e.issues) {
    const k = i.path.join(".");
    campos[k] ??= i.message;
  }
  return campos;
}

export function validar<T extends z.ZodType>(esquema: T, datos: unknown): z.output<T> {
  const r = esquema.safeParse(datos);
  if (!r.success) throw new ErrorValidacion("Revisa los campos marcados.", erroresZod(r.error));
  return r.data;
}

// ---------------------------------------------------------------------------
// Pacientes
// ---------------------------------------------------------------------------

async function siguienteNhc(ctx: Contexto): Promise<string> {
  const [c] = await ctx.db
    .select({ prefijo: configuracion.prefijoNhc })
    .from(configuracion)
    .limit(1);
  for (let i = 0; i < 20; i++) {
    const [r] = await ctx.db.execute<{ n: string }>(
      sql`SELECT nextval('paciente_nhc_seq')::text AS n`,
    );
    const nhc = `${c?.prefijo ?? ""}${r!.n.padStart(5, "0")}`;
    const [existe] = await ctx.db
      .select({ id: paciente.id })
      .from(paciente)
      .where(eq(paciente.nhc, nhc))
      .limit(1);
    if (!existe) return nhc;
  }
  throw new Error("No se pudo generar un número de historia libre");
}

export async function crearPaciente(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "paciente.editar", { accion: "PACIENTE_CREAR" });
  const p = validar(pacienteEsquema, entrada);
  if (esMenor(p.fechaNac) && !p.responsable) {
    throw new ErrorValidacion("Un menor de edad requiere un responsable.", {
      "responsable.nombre": "Responsable obligatorio para menores de edad",
    });
  }
  let numeroDocumento = p.numeroDocumento;
  let tipoDocumento = p.tipoDocumento;
  if (p.sinDocumento) {
    const [r] = await ctx.db.execute<{ n: string }>(
      sql`SELECT nextval('paciente_provisional_seq')::text AS n`,
    );
    numeroDocumento = `PROV-${r!.n.padStart(5, "0")}`;
    tipoDocumento = "OTRO";
  } else {
    const [dup] = await ctx.db
      .select({ nhc: paciente.nhc })
      .from(paciente)
      .where(
        and(
          eq(paciente.tipoDocumento, tipoDocumento),
          eq(paciente.numeroDocumento, numeroDocumento),
          eq(paciente.documentoProvisional, false),
        ),
      )
      .limit(1);
    if (dup) {
      throw new ErrorValidacion("Ya existe un paciente con ese documento.", {
        numeroDocumento: `Ya registrado en la historia ${dup.nhc}`,
      });
    }
  }
  const nhc = await siguienteNhc(ctx);
  const id = await ctx.db.transaction(async (tx) => {
    const [fila] = await tx
      .insert(paciente)
      .values({
        nhc,
        tipoDocumento,
        numeroDocumento,
        documentoProvisional: p.sinDocumento,
        nombres: p.nombres,
        apellido1: p.apellido1,
        apellido2: p.apellido2 ?? null,
        sexo: p.sexo,
        fechaNac: p.fechaNac,
        telefono: p.telefono ?? null,
        email: p.email ?? null,
        domicilio: p.domicilio ?? null,
        estadoCivil: p.estadoCivil ?? null,
        instruccion: p.instruccion ?? null,
        ocupacion: p.ocupacion ?? null,
        grupoSanguineo: p.grupoSanguineo ?? null,
        factorRh: p.factorRh ?? null,
        seguro: p.seguro ?? null,
        recordatorioCanal: p.recordatorioCanal,
        recordatorioConsentidoEn: p.recordatorioCanal !== "NINGUNO" ? new Date() : null,
      })
      .returning({ id: paciente.id });
    if (p.responsable) {
      await tx.insert(responsable).values({ pacienteId: fila!.id, ...p.responsable });
    }
    return fila!.id;
  });
  await auditarCtx(ctx, {
    accion: "PACIENTE_CREAR",
    entidad: "paciente",
    entidadId: id,
    pacienteId: id,
    detalle: { nhc, provisional: p.sinDocumento, conResponsable: !!p.responsable },
  });
  return id;
}

const CAMPOS_EDITABLES = [
  "nombres",
  "apellido1",
  "apellido2",
  "sexo",
  "fechaNac",
  "telefono",
  "email",
  "domicilio",
  "estadoCivil",
  "instruccion",
  "ocupacion",
  "grupoSanguineo",
  "factorRh",
  "seguro",
] as const;

export async function actualizarPaciente(
  ctx: Contexto,
  id: string,
  entrada: unknown,
): Promise<void> {
  await exigir(ctx, "paciente.editar", { accion: "PACIENTE_EDITAR", pacienteId: id });
  const p = validar(pacienteEsquema, entrada);
  const [actual] = await ctx.db.select().from(paciente).where(eq(paciente.id, id)).limit(1);
  if (!actual) throw new ErrorNoEncontrado("Paciente");
  const cambios: Record<string, unknown> = {};
  for (const k of CAMPOS_EDITABLES) {
    const nuevo = (p as Record<string, unknown>)[k] ?? null;
    if ((actual as Record<string, unknown>)[k] !== nuevo) cambios[k] = nuevo;
  }
  // Recordatorios: la fecha de consentimiento se conserva mientras siga vigente.
  if (p.recordatorioCanal !== actual.recordatorioCanal) {
    cambios.recordatorioCanal = p.recordatorioCanal;
    cambios.recordatorioConsentidoEn =
      p.recordatorioCanal === "NINGUNO" ? null : (actual.recordatorioConsentidoEn ?? new Date());
  }
  // Documento: se puede completar un provisional o corregir el número.
  if (
    !p.sinDocumento &&
    (actual.numeroDocumento !== p.numeroDocumento || actual.tipoDocumento !== p.tipoDocumento)
  ) {
    cambios.tipoDocumento = p.tipoDocumento;
    cambios.numeroDocumento = p.numeroDocumento;
    cambios.documentoProvisional = false;
  }
  if (esMenor(p.fechaNac)) {
    const [r] = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(responsable)
      .where(eq(responsable.pacienteId, id));
    if (!r?.n && !p.responsable) {
      throw new ErrorValidacion("Un menor de edad requiere un responsable.", {
        "responsable.nombre": "Responsable obligatorio para menores de edad",
      });
    }
    if (!r?.n && p.responsable) {
      await ctx.db.insert(responsable).values({ pacienteId: id, ...p.responsable });
    }
  }
  if (Object.keys(cambios).length === 0) return;
  await ctx.db
    .update(paciente)
    .set({ ...cambios, actualizadoEn: sql`now()` })
    .where(eq(paciente.id, id));
  // Se registran los nombres de campo, no los valores (minimiza datos personales en la auditoría).
  await auditarCtx(ctx, {
    accion: "PACIENTE_EDITAR",
    entidad: "paciente",
    entidadId: id,
    pacienteId: id,
    detalle: { campos: Object.keys(cambios) },
  });
}

export interface PacienteLista {
  id: string;
  nhc: string;
  nombreCompleto: string;
  documento: string;
  edad: string;
  telefono: string | null;
}

export async function listarPacientes(
  ctx: Contexto,
  q = "",
  limite = 50,
): Promise<PacienteLista[]> {
  await exigir(ctx, "paciente.leer");
  let ids: string[] | null = null;
  if (q.trim().length >= 2) {
    ids = (await buscarPacientes(ctx.db, q, limite)).map((r) => r.id);
    if (ids.length === 0) return [];
  }
  const filas = await ctx.db
    .select()
    .from(paciente)
    .where(ids ? inArray(paciente.id, ids) : undefined)
    .orderBy(desc(paciente.actualizadoEn))
    .limit(limite);
  const orden = ids ? new Map(ids.map((id, i) => [id, i])) : null;
  if (orden) filas.sort((a, b) => orden.get(a.id)! - orden.get(b.id)!);
  return filas.map((p) => ({
    id: p.id,
    nhc: p.nhc,
    nombreCompleto: nombreCompleto(p, "apellidos"),
    documento: `${p.tipoDocumento} ${p.numeroDocumento}`,
    edad: edadTexto(p.fechaNac),
    telefono: p.telefono,
  }));
}

// ---------------------------------------------------------------------------
// Ficha
// ---------------------------------------------------------------------------

export type Paciente = typeof paciente.$inferSelect;
export type Antecedente = typeof antecedente.$inferSelect;
export type Responsable = typeof responsable.$inferSelect;

export interface EventoLinea {
  tipo: "atencion" | "adjunto";
  id: string;
  fecha: Date;
  titulo: string;
  detalle: string | null;
  estado?: string;
  restringido: boolean;
}

export interface Ficha {
  paciente: Paciente;
  edad: string;
  menor: boolean;
  responsables: Responsable[];
  alertas: Antecedente[];
  antecedentes: Antecedente[] | null; // null: sin permiso clínico
  linea: EventoLinea[];
  adjuntos: (typeof adjunto.$inferSelect)[];
  verClinico: boolean;
}

export const TIPOS_ALERTA = ["ALERGIA", "RIESGO"] as const;

/** Ficha del paciente. Registra la lectura de la historia en la auditoría. */
export async function obtenerFicha(ctx: Contexto, id: string): Promise<Ficha> {
  await exigir(ctx, "paciente.leer", { accion: "HISTORIA_LEER", pacienteId: id });
  const [p] = await ctx.db.select().from(paciente).where(eq(paciente.id, id)).limit(1);
  if (!p) throw new ErrorNoEncontrado("Paciente");
  const verClinico = puede(ctx, "clinico.leer");

  const [responsables, ants, atenciones, adjs] = await Promise.all([
    ctx.db.select().from(responsable).where(eq(responsable.pacienteId, id)),
    ctx.db
      .select()
      .from(antecedente)
      .where(eq(antecedente.pacienteId, id))
      .orderBy(antecedente.tipo, desc(antecedente.creadoEn)),
    ctx.db
      .select({
        a: atencion,
        profesional: usuario.nombre,
        versiones: sql<number>`(SELECT count(*)::int FROM ${versionClinica} v WHERE v.entidad = 'atencion' AND v.entidad_id = ${atencion.id})`,
        diagnosticos: sql<
          string | null
        >`(SELECT string_agg(d.cie10 || ' ' || d.descripcion || ' (' || d.tipo || ')', '; ' ORDER BY d.orden) FROM ${diagnostico} d WHERE d.atencion_id = ${atencion.id})`,
      })
      .from(atencion)
      .innerJoin(usuario, eq(usuario.id, atencion.profesionalId))
      .where(eq(atencion.pacienteId, id))
      .orderBy(desc(atencion.fechaHora)),
    ctx.db
      .select()
      .from(adjunto)
      .where(and(eq(adjunto.pacienteId, id), isNull(adjunto.retiradoEn)))
      .orderBy(desc(adjunto.creadoEn)),
  ]);

  const adjuntosVisibles = verClinico ? adjs : adjs.filter((a) => a.categoria === "ADMINISTRATIVO");
  const linea: EventoLinea[] = [
    ...atenciones.map(({ a, profesional, versiones, diagnosticos }) => ({
      tipo: "atencion" as const,
      id: a.id,
      fecha: a.fechaHora,
      titulo: `${a.tipo === "CONTROL" ? "Control" : "Consulta"} · ${profesional}`,
      detalle: verClinico ? [a.motivo, diagnosticos].filter(Boolean).join(" — ") || null : null,
      estado:
        a.estado === "FIRMADA"
          ? versiones > 1
            ? `Firmada (corregida ×${versiones - 1})`
            : "Firmada"
          : "Borrador",
      restringido: !verClinico,
    })),
    ...adjuntosVisibles.map((x) => ({
      tipo: "adjunto" as const,
      id: x.id,
      fecha: x.creadoEn,
      titulo: `Adjunto · ${x.descripcion ?? x.nombreOriginal}`,
      detalle: x.categoria === "ADMINISTRATIVO" ? "Administrativo" : "Clínico",
      restringido: false,
    })),
  ].sort((x, y) => y.fecha.getTime() - x.fecha.getTime());

  await auditarCtx(ctx, {
    accion: "HISTORIA_LEER",
    entidad: "paciente",
    entidadId: id,
    pacienteId: id,
    detalle: { clinico: verClinico },
  });

  return {
    paciente: p,
    edad: edadTexto(p.fechaNac),
    menor: esMenor(p.fechaNac),
    responsables,
    alertas: ants.filter(
      (a) => (TIPOS_ALERTA as readonly string[]).includes(a.tipo) && a.estado === "ACTIVO",
    ),
    antecedentes: verClinico ? ants : null,
    linea,
    adjuntos: adjuntosVisibles,
    verClinico,
  };
}

/** Datos básicos (para cabeceras), sin registrar lectura de historia. */
export async function obtenerPacienteBasico(ctx: Contexto, id: string): Promise<Paciente> {
  await exigir(ctx, "paciente.leer");
  const [p] = await ctx.db.select().from(paciente).where(eq(paciente.id, id)).limit(1);
  if (!p) throw new ErrorNoEncontrado("Paciente");
  return p;
}

/** Antecedentes para el panel lateral de la atención (sin registrar lectura de ficha). */
export async function antecedentesPaciente(ctx: Contexto, id: string): Promise<Antecedente[]> {
  await exigir(ctx, "clinico.leer");
  return ctx.db
    .select()
    .from(antecedente)
    .where(and(eq(antecedente.pacienteId, id), eq(antecedente.estado, "ACTIVO")))
    .orderBy(antecedente.tipo);
}

export async function alertasPaciente(ctx: Contexto, id: string): Promise<Antecedente[]> {
  await exigir(ctx, "alertas.leer");
  return ctx.db
    .select()
    .from(antecedente)
    .where(
      and(
        eq(antecedente.pacienteId, id),
        eq(antecedente.estado, "ACTIVO"),
        inArray(antecedente.tipo, [...TIPOS_ALERTA]),
      ),
    );
}

// ---------------------------------------------------------------------------
// Responsables
// ---------------------------------------------------------------------------

export async function agregarResponsable(ctx: Contexto, pacienteId: string, entrada: unknown) {
  await exigir(ctx, "paciente.editar", { accion: "RESPONSABLE_AGREGAR", pacienteId });
  const r = validar(responsableEsquema, entrada);
  const [fila] = await ctx.db
    .insert(responsable)
    .values({ pacienteId, ...r })
    .returning({ id: responsable.id });
  await auditarCtx(ctx, {
    accion: "RESPONSABLE_AGREGAR",
    entidad: "responsable",
    entidadId: fila!.id,
    pacienteId,
  });
}

/** Acción destructiva: exige motivo y no deja a un menor sin responsable. */
export async function eliminarResponsable(ctx: Contexto, id: string, motivo: string) {
  const [r] = await ctx.db.select().from(responsable).where(eq(responsable.id, id)).limit(1);
  if (!r) throw new ErrorNoEncontrado("Responsable");
  await exigir(ctx, "paciente.editar", {
    accion: "RESPONSABLE_ELIMINAR",
    pacienteId: r.pacienteId,
  });
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  const [p] = await ctx.db.select().from(paciente).where(eq(paciente.id, r.pacienteId)).limit(1);
  const [n] = await ctx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(responsable)
    .where(eq(responsable.pacienteId, r.pacienteId));
  if (p && esMenor(p.fechaNac) && (n?.n ?? 0) <= 1) {
    throw new ErrorValidacion("Un menor de edad debe conservar al menos un responsable.");
  }
  await ctx.db.delete(responsable).where(eq(responsable.id, id));
  await auditarCtx(ctx, {
    accion: "RESPONSABLE_ELIMINAR",
    entidad: "responsable",
    entidadId: id,
    pacienteId: r.pacienteId,
    detalle: { motivo: motivo.trim().slice(0, 300) },
  });
}

// ---------------------------------------------------------------------------
// Antecedentes
// ---------------------------------------------------------------------------

export const TIPOS_ANTECEDENTE = [
  "ALERGIA",
  "RIESGO",
  "PATOLOGICO",
  "QUIRURGICO",
  "FAMILIAR",
  "MEDICACION_HABITUAL",
  "GINECO_OBSTETRICO",
  "HABITO",
  "OTRO",
] as const;

export const ETIQUETA_ANTECEDENTE: Record<(typeof TIPOS_ANTECEDENTE)[number], string> = {
  ALERGIA: "Alergia",
  RIESGO: "Riesgo",
  PATOLOGICO: "Patológico",
  QUIRURGICO: "Quirúrgico",
  FAMILIAR: "Familiar",
  MEDICACION_HABITUAL: "Medicación habitual",
  GINECO_OBSTETRICO: "Gineco-obstétrico",
  HABITO: "Hábito",
  OTRO: "Otro",
};

export const antecedenteEsquema = z.object({
  tipo: z.enum(TIPOS_ANTECEDENTE),
  descripcion: z.string().trim().min(2, "Descripción obligatoria").max(2000),
  severidad: z
    .enum(["", "LEVE", "MODERADA", "GRAVE"])
    .transform((v) => v || null)
    .nullish(),
  fecha: z
    .union([z.literal(""), z.iso.date()])
    .transform((v) => v || null)
    .nullish(),
});

function permisoEscritura(tipo: string) {
  return (TIPOS_ALERTA as readonly string[]).includes(tipo)
    ? "alertas.escribir"
    : "clinico.escribir";
}

export async function crearAntecedente(ctx: Contexto, pacienteId: string, entrada: unknown) {
  const a = validar(antecedenteEsquema, entrada);
  await exigir(ctx, permisoEscritura(a.tipo), { accion: "ANTECEDENTE_CREAR", pacienteId });
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");
  const [fila] = await ctx.db
    .insert(antecedente)
    .values({
      pacienteId,
      tipo: a.tipo,
      descripcion: a.descripcion,
      severidad: a.severidad ?? null,
      fecha: a.fecha ?? null,
      registradoPor: ctx.usuario.id,
    })
    .returning({ id: antecedente.id });
  await auditarCtx(ctx, {
    accion: "ANTECEDENTE_CREAR",
    entidad: "antecedente",
    entidadId: fila!.id,
    pacienteId,
    detalle: { tipo: a.tipo },
  });
  return fila!.id;
}

/** Cambia el estado (resuelto/inactivo/activo). Los antecedentes nunca se borran. */
export async function cambiarEstadoAntecedente(
  ctx: Contexto,
  id: string,
  estado: "ACTIVO" | "RESUELTO" | "INACTIVO",
) {
  const [a] = await ctx.db.select().from(antecedente).where(eq(antecedente.id, id)).limit(1);
  if (!a) throw new ErrorNoEncontrado("Antecedente");
  await exigir(ctx, permisoEscritura(a.tipo), {
    accion: "ANTECEDENTE_ESTADO",
    pacienteId: a.pacienteId,
  });
  await ctx.db
    .update(antecedente)
    .set({ estado, actualizadoEn: sql`now()` })
    .where(eq(antecedente.id, id));
  await auditarCtx(ctx, {
    accion: "ANTECEDENTE_ESTADO",
    entidad: "antecedente",
    entidadId: id,
    pacienteId: a.pacienteId,
    detalle: { de: a.estado, a: estado },
  });
}
