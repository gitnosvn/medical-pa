import { sql } from "drizzle-orm";
import { buscarPacientes } from "@/db/busqueda";
import { terminosTsquery } from "@/lib/texto";
import { exigir, puede, type Contexto } from "../contexto";

export interface ResultadoGlobal {
  pacientes: { id: string; nhc: string; nombre: string; documento: string }[];
  /** Coincidencias en contenido clínico (solo con permiso clinico.leer). */
  clinicos: {
    pacienteId: string;
    nhc: string;
    nombre: string;
    origen: "diagnostico" | "atencion" | "antecedente";
    atencionId: string | null;
    fecha: string | null;
    fragmento: string;
  }[];
  clinicoRestringido: boolean;
}

/**
 * Búsqueda global: identidad (nombre, documento, NHC, teléfono) para todo
 * usuario con paciente.leer; diagnósticos, medicamentos habituales y texto
 * clínico solo para quien tiene clinico.leer. El filtro se aplica en el servidor.
 */
export async function buscarGlobal(ctx: Contexto, q: string): Promise<ResultadoGlobal> {
  await exigir(ctx, "paciente.leer");
  const texto = q.trim().slice(0, 100);
  const vacio = { pacientes: [], clinicos: [], clinicoRestringido: !puede(ctx, "clinico.leer") };
  if (texto.length < 2) return vacio;

  const pacientes = (await buscarPacientes(ctx.db, texto, 10)).map((p) => ({
    id: p.id,
    nhc: p.nhc,
    nombre: p.nombreCompleto,
    documento: `${p.tipoDocumento} ${p.numeroDocumento}`,
  }));

  if (!puede(ctx, "clinico.leer")) return { ...vacio, pacientes };

  const tsq = terminosTsquery(texto);
  if (!tsq) return { ...vacio, pacientes, clinicoRestringido: false };
  const codigo = texto.toUpperCase().replace(/\s/g, "");
  const q2 = sql`to_tsquery('public.es_unaccent', ${tsq})`;
  const opciones = "StartSel=«, StopSel=», MaxWords=18, MinWords=6, MaxFragments=1";

  const filas = await ctx.db.execute<{
    paciente_id: string;
    nhc: string;
    nombre: string;
    origen: "diagnostico" | "atencion" | "antecedente";
    atencion_id: string | null;
    fecha: string | null;
    fragmento: string;
    rango: number;
  }>(sql`
    WITH coincidencias AS (
      -- Diagnósticos (código o descripción CIE-10)
      SELECT a.paciente_id, 'diagnostico' AS origen, a.id AS atencion_id, a.fecha_hora AS fecha,
             d.cie10 || ' ' || d.descripcion || ' (' || d.tipo || ')' AS fragmento, 3.0 AS rango
      FROM diagnostico d JOIN atencion a ON a.id = d.atencion_id
      WHERE d.cie10 LIKE ${codigo + "%"}
         OR to_tsvector('public.es_unaccent', d.descripcion) @@ ${q2}
      UNION ALL
      -- Texto clínico del borrador o de la firma original
      SELECT a.paciente_id, 'atencion', a.id, a.fecha_hora,
             ts_headline('public.es_unaccent',
               concat_ws(' · ', a.motivo, a.anamnesis, a.examen_fisico, a.plan, a.indicaciones), ${q2}, ${opciones}),
             ts_rank(a.busqueda, ${q2})
      FROM atencion a WHERE a.busqueda @@ ${q2}
      UNION ALL
      -- Correcciones posteriores (versiones)
      SELECT a.paciente_id, 'atencion', a.id, v.fecha,
             ts_headline('public.es_unaccent', v.contenido::text, ${q2}, ${opciones}),
             ts_rank(v.busqueda, ${q2})
      FROM version_clinica v JOIN atencion a ON a.id = v.entidad_id
      WHERE v.entidad = 'atencion' AND v.version > 1 AND v.busqueda @@ ${q2}
      UNION ALL
      -- Antecedentes, incluida la medicación habitual
      SELECT an.paciente_id, 'antecedente', NULL, an.creado_en,
             an.tipo::text || ': ' || an.descripcion, 1.0
      FROM antecedente an
      WHERE to_tsvector('public.es_unaccent', an.descripcion) @@ ${q2}
    )
    SELECT DISTINCT ON (c.paciente_id, c.origen, c.atencion_id)
           c.paciente_id, p.nhc, concat_ws(' ', p.nombres, p.apellido1, p.apellido2) AS nombre,
           c.origen, c.atencion_id, to_char(c.fecha AT TIME ZONE 'America/Lima', 'DD/MM/YYYY') AS fecha,
           c.fragmento, c.rango
    FROM coincidencias c JOIN paciente p ON p.id = c.paciente_id
    ORDER BY c.paciente_id, c.origen, c.atencion_id, c.rango DESC
    LIMIT 30
  `);

  const clinicos = [...filas]
    .sort((a, b) => b.rango - a.rango)
    .slice(0, 15)
    .map((f) => ({
      pacienteId: f.paciente_id,
      nhc: f.nhc,
      nombre: f.nombre,
      origen: f.origen,
      atencionId: f.atencion_id,
      fecha: f.fecha,
      fragmento: f.fragmento.slice(0, 240),
    }));
  return { pacientes, clinicos, clinicoRestringido: false };
}
