import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { plantillaDocumento } from "./schema";

type Tipo = (typeof plantillaDocumento.$inferInsert)["tipo"];

/**
 * Plantillas iniciales (versión 1). Son EJEMPLOS: su contenido debe revisarlo
 * un especialista antes de usarlas con pacientes reales (ver
 * docs/pendientes-legales.md). Se editan creando versiones nuevas en Ajustes.
 */
export const PLANTILLAS_BASE: {
  tipo: Tipo;
  nombre: string;
  titulo: string;
  cuerpo: string;
  /** Versión base: si cambia el texto incluido, se sube (las anteriores se conservan). */
  version?: number;
}[] = [
  {
    tipo: "JUSTIFICANTE",
    nombre: "Justificante de asistencia",
    titulo: "Justificante de asistencia",
    cuerpo: `Se deja constancia de que {{paciente.nombre}}, identificado(a) con {{paciente.documento}}, asistió a consulta en {{consultorio.nombre}} el día {{hoy}}, desde las {{campo.hora_llegada}} hasta las {{campo.hora_salida}}.

Se expide el presente a solicitud del interesado para los fines que estime conveniente.`,
  },
  {
    tipo: "DESCANSO_MEDICO",
    nombre: "Descanso médico",
    titulo: "Certificado de descanso médico",
    cuerpo: `El profesional que suscribe certifica que {{paciente.nombre}}, de {{paciente.edad}}, identificado(a) con {{paciente.documento}} (historia clínica {{paciente.nhc}}), fue evaluado(a) el {{atencion.fecha}}.

Diagnóstico: {{atencion.diagnosticos}}

Se indica descanso médico por {{campo.dias}} día(s), del {{campo.desde}} al {{campo.hasta}}.`,
  },
  {
    tipo: "INFORME_MEDICO",
    nombre: "Informe médico",
    titulo: "Informe médico",
    cuerpo: `Paciente: {{paciente.nombre}} · {{paciente.edad}} · {{paciente.documento}} · HC {{paciente.nhc}}
Fecha de evaluación: {{atencion.fecha}}

Diagnóstico: {{atencion.diagnosticos}}

Resumen:
{{campo.resumen}}

Recomendaciones:
{{campo.recomendaciones}}`,
  },
  {
    tipo: "CONSTANCIA",
    nombre: "Constancia de atención",
    titulo: "Constancia de atención",
    cuerpo: `Se hace constar que {{paciente.nombre}}, identificado(a) con {{paciente.documento}}, es paciente de {{consultorio.nombre}} con historia clínica {{paciente.nhc}}.

{{campo.detalle}}`,
  },
  {
    tipo: "ALTA",
    nombre: "Informe de alta",
    titulo: "Informe de alta",
    cuerpo: `Paciente: {{paciente.nombre}} · {{paciente.edad}} · HC {{paciente.nhc}}
Fecha: {{hoy}}

Diagnóstico: {{atencion.diagnosticos}}

Evolución y tratamiento recibido:
{{campo.evolucion}}

Indicaciones al alta:
{{campo.indicaciones}}`,
  },
  {
    tipo: "CONSENTIMIENTO",
    nombre: "Consentimiento informado",
    // v2: muestra el registro profesional completo (CMP…-RNE…) sin la palabra «colegiatura».
    version: 2,
    titulo: "Consentimiento informado",
    cuerpo: `Yo, {{campo.firmante}}{{campo.en_calidad}}, declaro que el profesional {{profesional.nombre}} ({{profesional.colegiatura}}) me ha explicado en términos comprensibles el siguiente procedimiento para {{paciente.nombre}} ({{paciente.documento}}):

Procedimiento: {{campo.procedimiento}}

Riesgos y posibles complicaciones: {{campo.riesgos}}

Alternativas: {{campo.alternativas}}

He podido hacer preguntas y han sido respondidas. Sé que puedo revocar este consentimiento en cualquier momento antes del procedimiento.

Lugar y fecha: {{consultorio.direccion}}, {{hoy}}


_____________________________          _____________________________
Firma del paciente o representante      Firma y sello del profesional
DNI:`,
  },
];

/**
 * Inserta la versión base de cada plantilla si no existe (idempotente). Nunca
 * modifica versiones existentes; si alguien ya creó esa versión, se respeta.
 */
export async function asegurarPlantillasBase(db: Db): Promise<number> {
  const r = await db
    .insert(plantillaDocumento)
    .values(PLANTILLAS_BASE.map((p) => ({ ...p, version: p.version ?? 1 })))
    .onConflictDoNothing()
    .returning({ id: plantillaDocumento.id });
  return r.length;
}

/** Marcadores admitidos en las plantillas. */
export const MARCADORES = [
  "paciente.nombre",
  "paciente.documento",
  "paciente.nhc",
  "paciente.edad",
  "hoy",
  "profesional.nombre",
  "profesional.colegiatura",
  "consultorio.nombre",
  "consultorio.direccion",
  "atencion.fecha",
  "atencion.diagnosticos",
] as const;

export const hayPlantillas = async (db: Db) => {
  const [r] = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM plantilla_documento`,
  );
  return (r?.n ?? 0) > 0;
};
