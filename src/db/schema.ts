/**
 * Esquema de base de datos (Drizzle). Las migraciones SQL versionadas se generan
 * con `npm run db:generate` y viven en /migrations. Nunca se edita una migración
 * ya aplicada: se crea una nueva.
 *
 * Modelo según la sección 6.3 de analisis-clinic.md. Reglas que la base de datos
 * hace cumplir con disparadores (migración 0003): auditoría y versiones solo de
 * inserción, atención firmada inmutable, sin borrado de pacientes ni adjuntos.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const tiempos = {
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp("actualizado_en", { withTimezone: true }).notNull().defaultNow(),
};

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------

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
    /** Si el rol Asistente puede leer texto clínico. Por defecto, no. */
    asistenteVeClinico: boolean("asistente_ve_clinico").notNull().default(false),
    ...tiempos,
  },
  (t) => [
    check("configuracion_fila_unica", sql`${t.id} = 1`),
    check("configuracion_retencion_minima", sql`${t.retencionAnios} >= 20`),
  ],
);

// ---------------------------------------------------------------------------
// Usuarios, sesiones y auditoría
// ---------------------------------------------------------------------------

export const rol = pgEnum("rol", ["PROFESIONAL", "ASISTENTE", "ADMIN"]);

export const usuario = pgTable(
  "usuario",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    usuario: text("usuario").notNull(),
    nombre: text("nombre").notNull(),
    roles: rol("roles").array().notNull(),
    /** Colegiatura (CMP u otra). Obligatoria para firmar atenciones. */
    colegiatura: text("colegiatura"),
    especialidad: text("especialidad"),
    email: text("email"),
    passwordHash: text("password_hash").notNull(),
    debeCambiarPassword: boolean("debe_cambiar_password").notNull().default(true),
    /** Secreto TOTP cifrado con AES-256-GCM (clave fuera de la base). */
    totpSecretoCifrado: text("totp_secreto_cifrado"),
    /** Último periodo TOTP usado: impide reutilizar un código. */
    totpUltimoEpoch: bigint("totp_ultimo_epoch", { mode: "number" }),
    activo: boolean("activo").notNull().default(true),
    intentosFallidos: integer("intentos_fallidos").notNull().default(0),
    bloqueadoHasta: timestamp("bloqueado_hasta", { withTimezone: true }),
    ficticio: boolean("ficticio").notNull().default(false),
    ...tiempos,
  },
  (t) => [
    uniqueIndex("usuario_usuario_uq").on(sql`lower(${t.usuario})`),
    check("usuario_con_rol", sql`cardinality(${t.roles}) > 0`),
  ],
);

export const sesion = pgTable(
  "sesion",
  {
    /** SHA-256 del token; el token en claro solo vive en la cookie. */
    id: text("id").primaryKey(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id),
    mfaOk: boolean("mfa_ok").notNull().default(false),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    ultimaActividad: timestamp("ultima_actividad", { withTimezone: true }).notNull().defaultNow(),
    expiraEn: timestamp("expira_en", { withTimezone: true }).notNull(),
    ip: text("ip"),
    agente: text("agente"),
  },
  (t) => [index("sesion_usuario_idx").on(t.usuarioId)],
);

/**
 * Dispositivo de confianza: tras un segundo factor correcto, el navegador
 * recibe un token (cookie HttpOnly) que evita volver a pedir el código TOTP
 * en ese dispositivo. La contraseña se sigue pidiendo siempre. Se revoca al
 * restablecer el acceso, desactivar el usuario o desde Ajustes.
 */
export const dispositivoConfiable = pgTable(
  "dispositivo_confiable",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id),
    /** SHA-256 del token; el token en claro solo vive en la cookie. */
    tokenHash: text("token_hash").notNull().unique(),
    agente: text("agente"),
    ip: text("ip"),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    ultimoUso: timestamp("ultimo_uso", { withTimezone: true }).notNull().defaultNow(),
    expiraEn: timestamp("expira_en", { withTimezone: true }).notNull(),
    revocadoEn: timestamp("revocado_en", { withTimezone: true }),
  },
  (t) => [index("dispositivo_usuario_idx").on(t.usuarioId)],
);

/**
 * Auditoría solo de inserción y encadenada por hash (secuencia + hash anterior).
 * El rol de la aplicación no tiene UPDATE/DELETE/TRUNCATE y un disparador lo
 * impide también al propietario. `auditoria_verificar()` detecta alteraciones.
 */
export const auditoria = pgTable(
  "auditoria",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    secuencia: bigint("secuencia", { mode: "number" }).notNull(),
    fecha: timestamp("fecha", { withTimezone: true }).notNull().defaultNow(),
    usuarioId: uuid("usuario_id"),
    accion: text("accion").notNull(),
    entidad: text("entidad"),
    entidadId: text("entidad_id"),
    pacienteId: uuid("paciente_id"),
    resultado: text("resultado").notNull().default("OK"),
    origen: text("origen"),
    detalle: jsonb("detalle"),
    hashAnterior: text("hash_anterior").notNull(),
    hash: text("hash").notNull(),
  },
  (t) => [
    uniqueIndex("auditoria_secuencia_uq").on(t.secuencia),
    index("auditoria_paciente_idx").on(t.pacienteId, t.fecha),
    index("auditoria_usuario_idx").on(t.usuarioId, t.fecha),
    check("auditoria_resultado", sql`${t.resultado} IN ('OK','DENEGADO','ERROR')`),
  ],
);

export const incidente = pgTable("incidente", {
  id: uuid("id").primaryKey().defaultRandom(),
  fechaDeteccion: timestamp("fecha_deteccion", { withTimezone: true }).notNull(),
  fechaIncidente: timestamp("fecha_incidente", { withTimezone: true }),
  titulo: text("titulo").notNull(),
  descripcion: text("descripcion").notNull(),
  datosAfectados: text("datos_afectados"),
  pacientesAfectados: integer("pacientes_afectados"),
  medidas: text("medidas"),
  notificaciones: text("notificaciones"),
  estado: text("estado").notNull().default("ABIERTO"),
  registradoPor: uuid("registrado_por")
    .notNull()
    .references(() => usuario.id),
  ...tiempos,
});

// ---------------------------------------------------------------------------
// Pacientes
// ---------------------------------------------------------------------------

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
    estadoCivil: text("estado_civil"),
    instruccion: text("instruccion"),
    ocupacion: text("ocupacion"),
    grupoSanguineo: text("grupo_sanguineo"),
    factorRh: text("factor_rh"),
    seguro: text("seguro"),
    /** Número de historia del sistema anterior (importación, Fase 4). */
    numeroAntiguo: text("numero_antiguo"),
    /** Marca explícita de datos ficticios (semilla y pruebas). */
    ficticio: boolean("ficticio").notNull().default(false),
    busqueda: tsvector("busqueda").generatedAlwaysAs(
      sql`to_tsvector('public.es_unaccent'::regconfig,
        coalesce(nombres,'') || ' ' || coalesce(apellido1,'') || ' ' || coalesce(apellido2,'') || ' ' ||
        coalesce(nhc,'') || ' ' || coalesce(numero_documento,'') || ' ' || coalesce(telefono,''))`,
    ),
    ...tiempos,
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

export const responsable = pgTable(
  "responsable",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    nombre: text("nombre").notNull(),
    tipoDocumento: tipoDocumento("tipo_documento").notNull(),
    numeroDocumento: text("numero_documento").notNull(),
    parentesco: text("parentesco").notNull(),
    telefono: text("telefono"),
    domicilio: text("domicilio"),
    ...tiempos,
  },
  (t) => [index("responsable_paciente_idx").on(t.pacienteId)],
);

export const tipoAntecedente = pgEnum("tipo_antecedente", [
  "ALERGIA",
  "RIESGO",
  "PATOLOGICO",
  "QUIRURGICO",
  "FAMILIAR",
  "MEDICACION_HABITUAL",
  "GINECO_OBSTETRICO",
  "HABITO",
  "OTRO",
]);
export const severidad = pgEnum("severidad", ["LEVE", "MODERADA", "GRAVE"]);
export const estadoAntecedente = pgEnum("estado_antecedente", ["ACTIVO", "RESUELTO", "INACTIVO"]);

export const antecedente = pgTable(
  "antecedente",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    tipo: tipoAntecedente("tipo").notNull(),
    descripcion: text("descripcion").notNull(),
    severidad: severidad("severidad"),
    fecha: date("fecha"),
    estado: estadoAntecedente("estado").notNull().default("ACTIVO"),
    registradoPor: uuid("registrado_por").references(() => usuario.id),
    ...tiempos,
  },
  (t) => [index("antecedente_paciente_idx").on(t.pacienteId, t.tipo)],
);

// ---------------------------------------------------------------------------
// Atención clínica, diagnósticos y versiones
// ---------------------------------------------------------------------------

export const cie10 = pgTable(
  "cie10",
  {
    codigo: text("codigo").primaryKey(),
    descripcion: text("descripcion").notNull(),
    /** Fuente del registro (p. ej. "prueba" o el nombre del archivo importado). */
    fuente: text("fuente").notNull(),
    activo: boolean("activo").notNull().default(true),
    busqueda: tsvector("busqueda").generatedAlwaysAs(
      sql`to_tsvector('public.es_unaccent'::regconfig, codigo || ' ' || descripcion)`,
    ),
  },
  (t) => [
    index("cie10_busqueda_gin").using("gin", t.busqueda),
    check("cie10_codigo_formato", sql`${t.codigo} ~ '^[A-Z][0-9]{2}(\\.[0-9A-Z]{1,2})?$'`),
  ],
);

export const tipoAtencion = pgEnum("tipo_atencion", ["CONSULTA", "CONTROL"]);
export const estadoAtencion = pgEnum("estado_atencion", ["BORRADOR", "FIRMADA"]);

export const atencion = pgTable(
  "atencion",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    profesionalId: uuid("profesional_id")
      .notNull()
      .references(() => usuario.id),
    tipo: tipoAtencion("tipo").notNull().default("CONSULTA"),
    fechaHora: timestamp("fecha_hora", { withTimezone: true }).notNull().defaultNow(),
    motivo: text("motivo"),
    tiempoEnfermedad: text("tiempo_enfermedad"),
    anamnesis: text("anamnesis"),
    funcionesBiologicas: text("funciones_biologicas"),
    /** { paSistolica, paDiastolica, fc, fr, temperatura, saturacion, peso, talla } */
    signosVitales: jsonb("signos_vitales"),
    examenFisico: text("examen_fisico"),
    plan: text("plan"),
    indicaciones: text("indicaciones"),
    proximaCita: date("proxima_cita"),
    estado: estadoAtencion("estado").notNull().default("BORRADOR"),
    firmadaEn: timestamp("firmada_en", { withTimezone: true }),
    firmadaPor: uuid("firmada_por").references(() => usuario.id),
    colegiaturaFirma: text("colegiatura_firma"),
    nombreFirma: text("nombre_firma"),
    /** SHA-256 del contenido firmado (sello de integridad, no firma digital). */
    firmaHash: text("firma_hash"),
    busqueda: tsvector("busqueda").generatedAlwaysAs(
      sql`to_tsvector('public.es_unaccent'::regconfig,
        coalesce(motivo,'') || ' ' || coalesce(anamnesis,'') || ' ' || coalesce(examen_fisico,'') || ' ' ||
        coalesce(plan,'') || ' ' || coalesce(indicaciones,''))`,
    ),
    ...tiempos,
  },
  (t) => [
    index("atencion_paciente_idx").on(t.pacienteId, t.fechaHora),
    index("atencion_busqueda_gin").using("gin", t.busqueda),
    check(
      "atencion_firma_completa",
      sql`${t.estado} = 'BORRADOR' OR (${t.firmadaEn} IS NOT NULL AND ${t.firmadaPor} IS NOT NULL
        AND ${t.colegiaturaFirma} IS NOT NULL AND ${t.firmaHash} IS NOT NULL)`,
    ),
  ],
);

export const tipoDiagnostico = pgEnum("tipo_diagnostico", ["P", "D", "R"]);

export const diagnostico = pgTable(
  "diagnostico",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    atencionId: uuid("atencion_id")
      .notNull()
      .references(() => atencion.id),
    cie10: text("cie10")
      .notNull()
      .references(() => cie10.codigo),
    descripcion: text("descripcion").notNull(),
    tipo: tipoDiagnostico("tipo").notNull(),
    orden: integer("orden").notNull().default(1),
  },
  (t) => [
    index("diagnostico_atencion_idx").on(t.atencionId),
    index("diagnostico_cie10_idx").on(t.cie10),
  ],
);

/**
 * Versiones de contenido clínico firmado. La versión 1 es la firma original;
 * cada corrección añade una versión con autor, fecha, motivo y sello. Solo inserción.
 */
export const versionClinica = pgTable(
  "version_clinica",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entidad: text("entidad").notNull(),
    entidadId: uuid("entidad_id").notNull(),
    version: integer("version").notNull(),
    contenido: jsonb("contenido").notNull(),
    autorId: uuid("autor_id")
      .notNull()
      .references(() => usuario.id),
    colegiatura: text("colegiatura"),
    fecha: timestamp("fecha", { withTimezone: true }).notNull().defaultNow(),
    motivo: text("motivo").notNull(),
    selloHash: text("sello_hash").notNull(),
    busqueda: tsvector("busqueda").generatedAlwaysAs(
      sql`jsonb_to_tsvector('public.es_unaccent'::regconfig, contenido, '["string"]')`,
    ),
  },
  (t) => [
    uniqueIndex("version_clinica_uq").on(t.entidad, t.entidadId, t.version),
    index("version_clinica_busqueda_gin").using("gin", t.busqueda),
  ],
);

// ---------------------------------------------------------------------------
// Adjuntos
// ---------------------------------------------------------------------------

export const categoriaAdjunto = pgEnum("categoria_adjunto", ["CLINICO", "ADMINISTRATIVO"]);

export const adjunto = pgTable(
  "adjunto",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    atencionId: uuid("atencion_id").references(() => atencion.id),
    categoria: categoriaAdjunto("categoria").notNull().default("CLINICO"),
    descripcion: text("descripcion"),
    nombreOriginal: text("nombre_original").notNull(),
    /** Tipo real detectado por la firma de bytes, no el declarado por el navegador. */
    mime: text("mime").notNull(),
    tamano: integer("tamano").notNull(),
    /** SHA-256 del contenido original (antes de cifrar). */
    sha256: text("sha256").notNull(),
    claveObjeto: text("clave_objeto").notNull(),
    subidoPor: uuid("subido_por")
      .notNull()
      .references(() => usuario.id),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    /** Retiro lógico: el objeto se conserva. */
    retiradoEn: timestamp("retirado_en", { withTimezone: true }),
    retiradoPor: uuid("retirado_por").references(() => usuario.id),
    motivoRetiro: text("motivo_retiro"),
  },
  (t) => [
    index("adjunto_paciente_idx").on(t.pacienteId, t.creadoEn),
    uniqueIndex("adjunto_clave_uq").on(t.claveObjeto),
    check("adjunto_sha256", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
  ],
);
