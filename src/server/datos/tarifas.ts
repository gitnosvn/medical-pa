import { and, asc, desc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { acto, aseguradora, tarifa } from "@/db/schema";
import { esFechaIso } from "@/lib/agenda-fechas";
import { aCentimos, hoyISO } from "@/lib/formato";
import {
  auditarCtx,
  ErrorNoEncontrado,
  ErrorValidacion,
  exigir,
  puede,
  type Contexto,
} from "../contexto";
import { validar } from "./pacientes";

/** Importe escrito por el usuario ("35", "35.50", "S/ 1 200,00") → céntimos. */
export const importeEsquema = z.union([z.string(), z.number()]).transform((v, c) => {
  try {
    const n = typeof v === "number" ? Math.round(v * 100) : aCentimos(v.trim() || "x");
    if (n < 0) throw new Error();
    return n;
  } catch {
    c.addIssue({ code: "custom", message: "Importe no válido" });
    return z.NEVER;
  }
});

/** Código de error de PostgreSQL (Drizzle lo envuelve en `cause`). */
export function codigoBd(e: unknown): string | undefined {
  const x = e as { code?: string; cause?: { code?: string } };
  return x?.code ?? x?.cause?.code;
}

async function exigirLectura(ctx: Contexto) {
  if (!puede(ctx, "caja.leer") && !puede(ctx, "tarifas.gestionar")) {
    await exigir(ctx, "caja.leer", { accion: "TARIFAS_LEER" });
  }
}

// ---------------------------------------------------------------------------
// Aseguradoras
// ---------------------------------------------------------------------------

const opc = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();

export const aseguradoraEsquema = z.object({
  nombre: z.string().trim().min(2, "Nombre obligatorio").max(150),
  ruc: z
    .union([z.literal(""), z.string().regex(/^(10|15|17|20)\d{9}$/, "RUC de 11 dígitos")])
    .transform((v) => v || null)
    .nullish(),
  contacto: opc(150),
  telefono: opc(30),
  email: z
    .union([z.literal(""), z.email("Correo no válido")])
    .transform((v) => v || null)
    .nullish(),
});

export async function listarAseguradoras(ctx: Contexto, soloActivas = false) {
  await exigirLectura(ctx);
  return ctx.db
    .select()
    .from(aseguradora)
    .where(soloActivas ? eq(aseguradora.activa, true) : undefined)
    .orderBy(asc(aseguradora.nombre));
}

export async function crearAseguradora(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "tarifas.gestionar", { accion: "ASEGURADORA_CREAR" });
  const a = validar(aseguradoraEsquema, entrada);
  try {
    const [f] = await ctx.db.insert(aseguradora).values(a).returning({ id: aseguradora.id });
    await auditarCtx(ctx, {
      accion: "ASEGURADORA_CREAR",
      entidad: "aseguradora",
      entidadId: f!.id,
    });
    return f!.id;
  } catch (e) {
    if (codigoBd(e) === "23505")
      throw new ErrorValidacion("Ya existe.", { nombre: "Nombre ya registrado" });
    throw e;
  }
}

export async function cambiarActivaAseguradora(ctx: Contexto, id: string, activa: boolean) {
  await exigir(ctx, "tarifas.gestionar", {
    accion: "ASEGURADORA_ACTIVA",
    entidad: "aseguradora",
    entidadId: id,
  });
  await ctx.db
    .update(aseguradora)
    .set({ activa, actualizadoEn: sql`now()` })
    .where(eq(aseguradora.id, id));
  await auditarCtx(ctx, {
    accion: "ASEGURADORA_ACTIVA",
    entidad: "aseguradora",
    entidadId: id,
    detalle: { activa },
  });
}

// ---------------------------------------------------------------------------
// Actos y tarifas
// ---------------------------------------------------------------------------

export const actoEsquema = z.object({
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,20}$/, "Código: 2 a 20 letras, números o guion"),
  nombre: z.string().trim().min(3, "Nombre obligatorio").max(150),
});

export async function listarActos(ctx: Contexto, soloActivos = false) {
  await exigirLectura(ctx);
  return ctx.db
    .select()
    .from(acto)
    .where(soloActivos ? eq(acto.activo, true) : undefined)
    .orderBy(asc(acto.nombre));
}

export async function crearActo(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "tarifas.gestionar", { accion: "ACTO_CREAR" });
  const a = validar(actoEsquema, entrada);
  try {
    const [f] = await ctx.db.insert(acto).values(a).returning({ id: acto.id });
    await auditarCtx(ctx, { accion: "ACTO_CREAR", entidad: "acto", entidadId: f!.id, detalle: a });
    return f!.id;
  } catch (e) {
    if (codigoBd(e) === "23505")
      throw new ErrorValidacion("Ya existe.", { codigo: "Código ya registrado" });
    throw e;
  }
}

export async function cambiarActivoActo(ctx: Contexto, id: string, activo: boolean) {
  await exigir(ctx, "tarifas.gestionar", { accion: "ACTO_ACTIVO", entidad: "acto", entidadId: id });
  await ctx.db
    .update(acto)
    .set({ activo, actualizadoEn: sql`now()` })
    .where(eq(acto.id, id));
  await auditarCtx(ctx, {
    accion: "ACTO_ACTIVO",
    entidad: "acto",
    entidadId: id,
    detalle: { activo },
  });
}

export const tarifaEsquema = z.object({
  actoId: z.uuid({ message: "Elige el acto" }),
  aseguradoraId: z
    .union([z.literal(""), z.uuid()])
    .transform((v) => v || null)
    .nullish(),
  importe: importeEsquema,
  vigenteDesde: z.string().refine(esFechaIso, "Fecha no válida"),
});

/**
 * Nueva tarifa desde una fecha. Si hay una vigente sin fin para el mismo acto y
 * pagador, se cierra el día anterior (las tarifas no se editan).
 */
export async function crearTarifa(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "tarifas.gestionar", { accion: "TARIFA_CREAR" });
  const t = validar(tarifaEsquema, entrada);
  const pagadorIgual = t.aseguradoraId
    ? eq(tarifa.aseguradoraId, t.aseguradoraId)
    : isNull(tarifa.aseguradoraId);
  try {
    const id = await ctx.db.transaction(async (tx) => {
      await tx
        .update(tarifa)
        .set({ vigenteHasta: sql`(${t.vigenteDesde}::date - 1)`, actualizadoEn: sql`now()` })
        .where(
          and(
            eq(tarifa.actoId, t.actoId),
            pagadorIgual,
            isNull(tarifa.vigenteHasta),
            sql`${tarifa.vigenteDesde} < ${t.vigenteDesde}::date`,
          ),
        );
      const [f] = await tx
        .insert(tarifa)
        .values({ ...t, aseguradoraId: t.aseguradoraId ?? null, creadoPor: ctx.usuario.id })
        .returning({ id: tarifa.id });
      return f!.id;
    });
    await auditarCtx(ctx, {
      accion: "TARIFA_CREAR",
      entidad: "tarifa",
      entidadId: id,
      detalle: {
        actoId: t.actoId,
        aseguradoraId: t.aseguradoraId ?? null,
        importe: t.importe,
        desde: t.vigenteDesde,
      },
    });
    return id;
  } catch (e) {
    if (codigoBd(e) === "23P01") {
      throw new ErrorValidacion(
        "Ya hay una tarifa vigente para ese acto y pagador en esas fechas.",
        {
          vigenteDesde: "Vigencia solapada",
        },
      );
    }
    throw e;
  }
}

export interface TarifaVista {
  id: string;
  actoId: string;
  acto: string;
  codigo: string;
  aseguradoraId: string | null;
  aseguradora: string | null;
  importe: number;
  vigenteDesde: string;
  vigenteHasta: string | null;
}

export async function listarTarifas(
  ctx: Contexto,
  fecha = hoyISO(),
  soloVigentes = true,
): Promise<TarifaVista[]> {
  await exigirLectura(ctx);
  return ctx.db
    .select({
      id: tarifa.id,
      actoId: acto.id,
      acto: acto.nombre,
      codigo: acto.codigo,
      aseguradoraId: tarifa.aseguradoraId,
      aseguradora: aseguradora.nombre,
      importe: tarifa.importe,
      vigenteDesde: tarifa.vigenteDesde,
      vigenteHasta: tarifa.vigenteHasta,
    })
    .from(tarifa)
    .innerJoin(acto, eq(acto.id, tarifa.actoId))
    .leftJoin(aseguradora, eq(aseguradora.id, tarifa.aseguradoraId))
    .where(
      soloVigentes
        ? and(
            lte(tarifa.vigenteDesde, fecha),
            or(isNull(tarifa.vigenteHasta), gte(tarifa.vigenteHasta, fecha)),
          )
        : undefined,
    )
    .orderBy(asc(acto.nombre), asc(aseguradora.nombre), desc(tarifa.vigenteDesde));
}

/**
 * Precio de un acto para un pagador en una fecha: tarifa de la aseguradora si
 * existe; si no, la particular. Null si no hay tarifa.
 */
export async function precioActo(
  ctx: Pick<Contexto, "db">,
  actoId: string,
  aseguradoraId: string | null,
  fecha: string,
): Promise<number | null> {
  const vigente = and(
    eq(tarifa.actoId, actoId),
    lte(tarifa.vigenteDesde, fecha),
    or(isNull(tarifa.vigenteHasta), gte(tarifa.vigenteHasta, fecha)),
  );
  if (aseguradoraId) {
    const [t] = await ctx.db
      .select({ importe: tarifa.importe })
      .from(tarifa)
      .where(and(vigente, eq(tarifa.aseguradoraId, aseguradoraId)));
    if (t) return t.importe;
  }
  const [p] = await ctx.db
    .select({ importe: tarifa.importe })
    .from(tarifa)
    .where(and(vigente, isNull(tarifa.aseguradoraId)));
  return p?.importe ?? null;
}

export async function obtenerActo(ctx: Contexto, id: string) {
  const [a] = await ctx.db.select().from(acto).where(eq(acto.id, id));
  if (!a) throw new ErrorNoEncontrado("Acto");
  return a;
}
