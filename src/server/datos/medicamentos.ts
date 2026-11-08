import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import { medicamento } from "@/db/schema";
import { terminosTsquery } from "@/lib/texto";
import {
  auditarCtx,
  ErrorNoEncontrado,
  ErrorValidacion,
  exigir,
  puede,
  type Contexto,
} from "../contexto";
import { validar } from "./pacientes";

export type Medicamento = typeof medicamento.$inferSelect;

export const textoMedicamento = (
  m: Pick<Medicamento, "dci" | "nombreComercial" | "concentracion" | "forma">,
) =>
  `${m.dci}${m.nombreComercial ? ` (${m.nombreComercial})` : ""} ${m.concentracion} · ${m.forma}`;

/** Búsqueda para el editor de recetas (sin tildes, por prefijo). */
export async function buscarMedicamentos(ctx: Contexto, q: string, limite = 15) {
  if (!puede(ctx, "receta.emitir") && !puede(ctx, "medicamentos.gestionar")) {
    await exigir(ctx, "receta.emitir", { accion: "MEDICAMENTO_BUSCAR" });
  }
  const terminos = terminosTsquery(q);
  if (!terminos) return [];
  return ctx.db
    .select({
      id: medicamento.id,
      dci: medicamento.dci,
      nombreComercial: medicamento.nombreComercial,
      concentracion: medicamento.concentracion,
      forma: medicamento.forma,
      viaDefecto: medicamento.viaDefecto,
      gruposAlergia: medicamento.gruposAlergia,
    })
    .from(medicamento)
    .where(
      and(
        eq(medicamento.activo, true),
        or(
          sql`${medicamento.busqueda} @@ to_tsquery('public.es_unaccent', ${terminos})`,
          ilike(medicamento.dci, `${q.trim().slice(0, 50)}%`),
        ),
      ),
    )
    .orderBy(asc(medicamento.dci), asc(medicamento.concentracion))
    .limit(limite);
}

export async function listarMedicamentos(ctx: Contexto, q = "") {
  await exigir(ctx, "medicamentos.gestionar", { accion: "MEDICAMENTO_LISTAR" });
  const terminos = terminosTsquery(q);
  return ctx.db
    .select()
    .from(medicamento)
    .where(
      terminos
        ? sql`${medicamento.busqueda} @@ to_tsquery('public.es_unaccent', ${terminos})`
        : undefined,
    )
    .orderBy(asc(medicamento.dci), asc(medicamento.concentracion))
    .limit(300);
}

const opc = z
  .string()
  .trim()
  .max(200)
  .transform((v) => (v === "" ? null : v))
  .nullish();

export const medicamentoEsquema = z.object({
  dci: z.string().trim().min(3, "Denominación común obligatoria").max(200),
  nombreComercial: opc,
  concentracion: z.string().trim().min(1, "Concentración obligatoria").max(100),
  forma: z.string().trim().min(2, "Forma farmacéutica obligatoria").max(100),
  presentacion: opc,
  viaDefecto: opc,
  gruposAlergia: z
    .string()
    .trim()
    .max(200)
    .optional()
    .default("")
    .transform((v) =>
      v
        .split(/[,|]/)
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    )
    .refine(
      (g) => g.every((x) => /^[a-z]{3,20}$/.test(x)),
      "Grupos: palabras en minúsculas separadas por comas",
    ),
});

export async function crearMedicamento(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "medicamentos.gestionar", { accion: "MEDICAMENTO_CREAR" });
  const m = validar(medicamentoEsquema, entrada);
  const [fila] = await ctx.db
    .insert(medicamento)
    .values({ ...m, fuente: `registro manual (${ctx.usuario.usuario})` })
    .onConflictDoNothing()
    .returning({ id: medicamento.id });
  if (!fila) throw new ErrorValidacion("Ese medicamento ya existe en el catálogo.");
  await auditarCtx(ctx, {
    accion: "MEDICAMENTO_CREAR",
    entidad: "medicamento",
    entidadId: fila.id,
    detalle: { dci: m.dci, concentracion: m.concentracion },
  });
  return fila.id;
}

/** Los medicamentos no se borran (pueden estar en recetas): se desactivan. */
export async function cambiarActivoMedicamento(ctx: Contexto, id: string, activo: boolean) {
  await exigir(ctx, "medicamentos.gestionar", {
    accion: "MEDICAMENTO_ACTIVO",
    entidad: "medicamento",
    entidadId: id,
  });
  const r = await ctx.db
    .update(medicamento)
    .set({ activo, actualizadoEn: sql`now()` })
    .where(eq(medicamento.id, id))
    .returning({ id: medicamento.id });
  if (!r.length) throw new ErrorNoEncontrado("Medicamento");
  await auditarCtx(ctx, {
    accion: "MEDICAMENTO_ACTIVO",
    entidad: "medicamento",
    entidadId: id,
    detalle: { activo },
  });
}
