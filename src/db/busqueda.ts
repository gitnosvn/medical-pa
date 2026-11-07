import { sql } from "drizzle-orm";
import { normalizar, terminosTsquery } from "@/lib/texto";
import type { Db } from "./client";

export interface ResultadoPaciente {
  id: string;
  nhc: string;
  nombreCompleto: string;
  tipoDocumento: string;
  numeroDocumento: string;
  puntaje: number;
}

/**
 * Búsqueda de pacientes: texto completo en español sin tildes (prefijos)
 * + similitud de trigramas (tolera errores) + coincidencia exacta de NHC,
 * documento o teléfono. Fase 1 la amplía a datos clínicos con permisos.
 */
export async function buscarPacientes(
  database: Db,
  texto: string,
  limite = 20,
): Promise<ResultadoPaciente[]> {
  const crudo = texto.trim();
  if (crudo.length < 2) return [];
  const norm = normalizar(crudo);
  const tsq = terminosTsquery(crudo);
  const digitos = crudo.replace(/[\s-]/g, "");
  const nombre = sql`public.f_unaccent(lower(nombres || ' ' || apellido1 || ' ' || coalesce(apellido2, '')))`;
  const q = tsq ? sql`to_tsquery('public.es_unaccent', ${tsq})` : sql`NULL::tsquery`;

  const rows = await database.execute<{
    id: string;
    nhc: string;
    nombre_completo: string;
    tipo_documento: string;
    numero_documento: string;
    puntaje: number;
  }>(sql`
    SELECT id, nhc, tipo_documento, numero_documento,
           concat_ws(' ', nombres, apellido1, apellido2) AS nombre_completo,
           GREATEST(
             CASE WHEN nhc = ${crudo} OR numero_documento = ${digitos} OR telefono = ${digitos} THEN 2 ELSE 0 END,
             coalesce(ts_rank(busqueda, ${q}), 0) + 0.5 * (busqueda @@ ${q})::int,
             word_similarity(${norm}, ${nombre})
           )::float AS puntaje
    FROM paciente
    WHERE nhc = ${crudo}
       OR numero_documento = ${digitos}
       OR telefono = ${digitos}
       OR busqueda @@ ${q}
       OR ${norm} <% ${nombre}
    ORDER BY puntaje DESC, apellido1, nombres
    LIMIT ${limite}
  `);

  return rows.map((r) => ({
    id: r.id,
    nhc: r.nhc,
    nombreCompleto: r.nombre_completo,
    tipoDocumento: r.tipo_documento,
    numeroDocumento: r.numero_documento,
    puntaje: Number(r.puntaje),
  }));
}
