/**
 * Esquema de base de datos (Drizzle). Las migraciones SQL versionadas se generan
 * con `npm run db:generate` y viven en /migrations. Nunca se edita una migración
 * ya aplicada: se crea una nueva.
 *
 * Fase 0: configuración del consultorio y núcleo de identidad del paciente
 * (para semilla ficticia y prueba de búsqueda). La Fase 1 amplía el modelo
 * según la sección 6.3 de analisis-clinic.md.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const auditCols = {
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp("actualizado_en", { withTimezone: true }).notNull().defaultNow(),
};

/** Configuración global del consultorio (una sola fila, id = 1). */
export const configuracion = pgTable(
  "configuracion",
  {
    id: integer("id").primaryKey().default(1),
    nombreConsultorio: text("nombre_consultorio").notNull(),
    direccion: text("direccion"),
    telefono: text("telefono"),
    email: text("email"),
    ruc: text("ruc"),
    /** Tipo de comprobante externo por defecto (configurable, ver pendientes legales). */
    comprobanteTipoDefecto: text("comprobante_tipo_defecto")
      .notNull()
      .default("RECIBO_HONORARIOS_ELECTRONICO"),
    moneda: text("moneda").notNull().default("PEN"),
    zonaHoraria: text("zona_horaria").notNull().default("America/Lima"),
    retencionAnios: integer("retencion_anios").notNull().default(20),
    prefijoNhc: text("prefijo_nhc").notNull().default(""),
    ...auditCols,
  },
  (t) => [
    check("configuracion_fila_unica", sql`${t.id} = 1`),
    check("configuracion_retencion_minima", sql`${t.retencionAnios} >= 20`),
  ],
);

export const tipoDocumento = pgEnum("tipo_documento", [
  "DNI",
  "CE", // carné de extranjería
  "PAS", // pasaporte
  "CPP", // carné de permiso temporal de permanencia
  "CNV", // certificado de nacido vivo (recién nacidos)
  "OTRO",
]);

export const sexo = pgEnum("sexo", ["F", "M", "X"]);

export const paciente = pgTable(
  "paciente",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Número de historia clínica, único. */
    nhc: text("nhc").notNull(),
    tipoDocumento: tipoDocumento("tipo_documento").notNull(),
    numeroDocumento: text("numero_documento").notNull(),
    /** true cuando falta el documento y se asigna un número provisional. */
    documentoProvisional: boolean("documento_provisional").notNull().default(false),
    apellido1: text("apellido1").notNull(),
    apellido2: text("apellido2"),
    nombres: text("nombres").notNull(),
    sexo: sexo("sexo").notNull(),
    fechaNac: date("fecha_nac").notNull(),
    telefono: text("telefono"),
    email: text("email"),
    domicilio: text("domicilio"),
    /** Número de historia del sistema anterior (importación, Fase 4). */
    numeroAntiguo: text("numero_antiguo"),
    /** Marca explícita de datos ficticios (semilla y pruebas). */
    ficticio: boolean("ficticio").notNull().default(false),
    busqueda: tsvector("busqueda").generatedAlwaysAs(
      sql`to_tsvector('public.es_unaccent'::regconfig,
        coalesce(nombres,'') || ' ' || coalesce(apellido1,'') || ' ' || coalesce(apellido2,'') || ' ' ||
        coalesce(nhc,'') || ' ' || coalesce(numero_documento,'') || ' ' || coalesce(telefono,''))`,
    ),
    ...auditCols,
  },
  (t) => [
    uniqueIndex("paciente_nhc_uq").on(t.nhc),
    uniqueIndex("paciente_documento_uq")
      .on(t.tipoDocumento, t.numeroDocumento)
      .where(sql`${t.documentoProvisional} = false`),
    index("paciente_busqueda_gin").using("gin", t.busqueda),
    index("paciente_nombre_trgm").using(
      "gin",
      sql`public.f_unaccent(lower(${t.nombres} || ' ' || ${t.apellido1} || ' ' || coalesce(${t.apellido2}, ''))) gin_trgm_ops`,
    ),
    check(
      "paciente_dni_formato",
      sql`${t.tipoDocumento} <> 'DNI' OR ${t.documentoProvisional} OR ${t.numeroDocumento} ~ '^[0-9]{8}$'`,
    ),
  ],
);
