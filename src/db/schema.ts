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
  smallint,
  text,
  type AnyPgColumn,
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
    /** Agenda: duración por defecto de una cita y horario visible. */
    duracionCitaMinutos: integer("duracion_cita_minutos").notNull().default(20),
    agendaHoraInicio: text("agenda_hora_inicio").notNull().default("08:00"),
    agendaHoraFin: text("agenda_hora_fin").notNull().default("20:00"),
    /** Recordatorios de cita (sin datos clínicos). Los canales exigen credenciales en .env. */
    recordatoriosActivos: boolean("recordatorios_activos").notNull().default(false),
    recordatorioHorasAntes: integer("recordatorio_horas_antes").notNull().default(24),
    /**
     * Firma digital (Ley 27269). Prevista y DESACTIVADA: no hay integración con
     * un certificado acreditado. Ver docs/pendientes-legales.md (punto 2).
     */
    firmaDigitalHabilitada: boolean("firma_digital_habilitada").notNull().default(false),
    ...tiempos,
  },
  (t) => [
    check("configuracion_fila_unica", sql`${t.id} = 1`),
    check("configuracion_retencion_minima", sql`${t.retencionAnios} >= 20`),
    check("configuracion_duracion_cita", sql`${t.duracionCitaMinutos} BETWEEN 5 AND 240`),
    check("configuracion_horas_recordatorio", sql`${t.recordatorioHorasAntes} BETWEEN 1 AND 168`),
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
    /** Siglas del colegio profesional (CMP, COP, CEP…). */
    colegio: text("colegio").notNull().default("CMP"),
    /** Registro Nacional de Especialista (opcional). */
    rne: text("rne"),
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
export const canalRecordatorio = pgEnum("canal_recordatorio", ["NINGUNO", "EMAIL", "WHATSAPP"]);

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
    /** Consentimiento para recibir recordatorios (sin datos clínicos) y canal elegido. */
    recordatorioCanal: canalRecordatorio("recordatorio_canal").notNull().default("NINGUNO"),
    recordatorioConsentidoEn: timestamp("recordatorio_consentido_en", { withTimezone: true }),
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
    /** Resultado de un estudio o consentimiento firmado escaneado. */
    estudioId: uuid("estudio_id").references((): AnyPgColumn => estudio.id),
    consentimientoId: uuid("consentimiento_id").references((): AnyPgColumn => consentimiento.id),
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

// ---------------------------------------------------------------------------
// Fase 2 · Agenda, lista de espera y recordatorios
// ---------------------------------------------------------------------------

export const estadoCita = pgEnum("estado_cita", [
  "PROGRAMADA",
  "CONFIRMADA",
  "EN_ESPERA", // el paciente llegó
  "EN_ATENCION",
  "ATENDIDA",
  "NO_ASISTIO",
  "CANCELADA",
]);

/**
 * Cita. Un paciente puede tener muchas (historial completo). La base impide
 * solapes para un mismo profesional entre citas activas (restricción EXCLUDE en
 * la migración 0006) y nunca se borran: se cancelan con motivo.
 */
export const cita = pgTable(
  "cita",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    profesionalId: uuid("profesional_id")
      .notNull()
      .references(() => usuario.id),
    inicio: timestamp("inicio", { withTimezone: true }).notNull(),
    fin: timestamp("fin", { withTimezone: true }).notNull(),
    estado: estadoCita("estado").notNull().default("PROGRAMADA"),
    /** Motivo administrativo (p. ej. «Control»). No se envía en recordatorios. */
    motivo: text("motivo"),
    notas: text("notas"),
    atencionId: uuid("atencion_id").references(() => atencion.id),
    motivoCancelacion: text("motivo_cancelacion"),
    llegadaEn: timestamp("llegada_en", { withTimezone: true }),
    /**
     * Admisión sin cita (el paciente llegó sin reserva). Es un turno de la sala
     * de espera, no reserva horario: no entra en la restricción de solapes.
     */
    sinReserva: boolean("sin_reserva").notNull().default(false),
    creadoPor: uuid("creado_por")
      .notNull()
      .references(() => usuario.id),
    ...tiempos,
  },
  (t) => [
    index("cita_inicio_idx").on(t.inicio),
    index("cita_paciente_idx").on(t.pacienteId, t.inicio),
    check("cita_rango", sql`${t.fin} > ${t.inicio}`),
    check("cita_duracion_maxima", sql`${t.fin} - ${t.inicio} <= interval '8 hours'`),
  ],
);

export const estadoEspera = pgEnum("estado_espera", ["PENDIENTE", "CITADO", "DESCARTADO"]);
export const prioridadEspera = pgEnum("prioridad_espera", ["NORMAL", "ALTA"]);

export const listaEspera = pgTable(
  "lista_espera",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    motivo: text("motivo").notNull(),
    prioridad: prioridadEspera("prioridad").notNull().default("NORMAL"),
    /** Preferencia de horario («mañanas», «después de las 17 h»…). */
    preferencia: text("preferencia"),
    estado: estadoEspera("estado").notNull().default("PENDIENTE"),
    citaId: uuid("cita_id").references(() => cita.id),
    motivoDescarte: text("motivo_descarte"),
    creadoPor: uuid("creado_por")
      .notNull()
      .references(() => usuario.id),
    resueltoEn: timestamp("resuelto_en", { withTimezone: true }),
    ...tiempos,
  },
  (t) => [index("lista_espera_estado_idx").on(t.estado, t.creadoEn)],
);

export const estadoRecordatorio = pgEnum("estado_recordatorio", [
  "PENDIENTE",
  "ENVIADO",
  "ERROR",
  "OMITIDO",
  "CANCELADO",
]);

/** Recordatorio de cita. El mensaje solo contiene fecha, hora y consultorio. */
export const recordatorio = pgTable(
  "recordatorio",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    citaId: uuid("cita_id")
      .notNull()
      .references(() => cita.id),
    canal: canalRecordatorio("canal").notNull(),
    programadoPara: timestamp("programado_para", { withTimezone: true }).notNull(),
    estado: estadoRecordatorio("estado").notNull().default("PENDIENTE"),
    intentos: smallint("intentos").notNull().default(0),
    enviadoEn: timestamp("enviado_en", { withTimezone: true }),
    /** Motivo de omisión o error técnico (nunca contenido del mensaje). */
    detalle: text("detalle"),
    ...tiempos,
  },
  (t) => [
    index("recordatorio_pendiente_idx").on(t.estado, t.programadoPara),
    uniqueIndex("recordatorio_cita_canal_uq").on(t.citaId, t.canal),
  ],
);

// ---------------------------------------------------------------------------
// Fase 2 · Medicamentos y recetas
// ---------------------------------------------------------------------------

/**
 * Catálogo propio de medicamentos (no se reutiliza ningún vademécum). La fuente
 * oficial (DIGEMID) está pendiente: ver docs/pendientes-legales.md.
 */
export const medicamento = pgTable(
  "medicamento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Denominación común internacional. */
    dci: text("dci").notNull(),
    nombreComercial: text("nombre_comercial"),
    concentracion: text("concentracion").notNull(),
    forma: text("forma").notNull(),
    presentacion: text("presentacion"),
    viaDefecto: text("via_defecto"),
    /** Grupos para el aviso de alergias (penicilina, sulfonamida, aine…). */
    gruposAlergia: text("grupos_alergia")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    activo: boolean("activo").notNull().default(true),
    fuente: text("fuente").notNull(),
    ficticio: boolean("ficticio").notNull().default(false),
    busqueda: tsvector("busqueda").generatedAlwaysAs(
      sql`to_tsvector('public.es_unaccent', coalesce(dci, '') || ' ' || coalesce(nombre_comercial, '') || ' ' || coalesce(concentracion, '') || ' ' || coalesce(forma, ''))`,
    ),
    ...tiempos,
  },
  (t) => [
    index("medicamento_busqueda_idx").using("gin", t.busqueda),
    uniqueIndex("medicamento_uq").on(
      t.dci,
      t.concentracion,
      t.forma,
      sql`coalesce(${t.nombreComercial}, '')`,
    ),
  ],
);

export const estadoReceta = pgEnum("estado_receta", ["BORRADOR", "EMITIDA", "ANULADA"]);

/**
 * Receta. Al emitirse queda inmutable (sello SHA-256); solo puede anularse con
 * motivo. El número es correlativo (secuencia receta_numero_seq).
 */
export const receta = pgTable(
  "receta",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    numero: bigint("numero", { mode: "number" }),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    atencionId: uuid("atencion_id").references(() => atencion.id),
    profesionalId: uuid("profesional_id")
      .notNull()
      .references(() => usuario.id),
    estado: estadoReceta("estado").notNull().default("BORRADOR"),
    indicacionesGenerales: text("indicaciones_generales"),
    /** Avisos de alergia aceptados por el profesional al emitir (con su justificación). */
    alergiasConfirmadas: jsonb("alergias_confirmadas"),
    emitidaEn: timestamp("emitida_en", { withTimezone: true }),
    nombreProfesional: text("nombre_profesional"),
    colegiatura: text("colegiatura"),
    selloHash: text("sello_hash"),
    anuladaEn: timestamp("anulada_en", { withTimezone: true }),
    anuladaPor: uuid("anulada_por").references(() => usuario.id),
    motivoAnulacion: text("motivo_anulacion"),
    ...tiempos,
  },
  (t) => [
    index("receta_paciente_idx").on(t.pacienteId, t.creadoEn),
    uniqueIndex("receta_numero_uq").on(t.numero),
    check(
      "receta_emitida_completa",
      sql`${t.estado} = 'BORRADOR' OR (${t.numero} IS NOT NULL AND ${t.emitidaEn} IS NOT NULL AND ${t.selloHash} IS NOT NULL)`,
    ),
  ],
);

export const recetaLinea = pgTable(
  "receta_linea",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recetaId: uuid("receta_id")
      .notNull()
      .references(() => receta.id),
    orden: integer("orden").notNull(),
    medicamentoId: uuid("medicamento_id").references(() => medicamento.id),
    /** Texto del medicamento tal como se imprime (DCI + concentración + forma). */
    medicamentoTexto: text("medicamento_texto").notNull(),
    dosis: text("dosis").notNull(),
    frecuencia: text("frecuencia").notNull(),
    via: text("via"),
    duracion: text("duracion").notNull(),
    cantidad: text("cantidad"),
    indicaciones: text("indicaciones"),
  },
  (t) => [index("receta_linea_receta_idx").on(t.recetaId, t.orden)],
);

/** Plantilla de receta del profesional (líneas en JSON). */
export const recetaPlantilla = pgTable("receta_plantilla", {
  id: uuid("id").primaryKey().defaultRandom(),
  profesionalId: uuid("profesional_id")
    .notNull()
    .references(() => usuario.id),
  nombre: text("nombre").notNull(),
  lineas: jsonb("lineas").notNull(),
  indicacionesGenerales: text("indicaciones_generales"),
  activa: boolean("activa").notNull().default(true),
  ...tiempos,
});

// ---------------------------------------------------------------------------
// Fase 2 · Estudios
// ---------------------------------------------------------------------------

export const tipoEstudio = pgEnum("tipo_estudio", [
  "LABORATORIO",
  "IMAGEN",
  "ANATOMIA_PATOLOGICA",
  "OTRO",
]);
export const estadoEstudio = pgEnum("estado_estudio", ["SOLICITADO", "RESULTADO", "ANULADO"]);

/** Estudio (laboratorio, imagen, anatomía patológica). Archivos ilimitados como adjuntos. */
export const estudio = pgTable(
  "estudio",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    atencionId: uuid("atencion_id").references(() => atencion.id),
    profesionalId: uuid("profesional_id")
      .notNull()
      .references(() => usuario.id),
    tipo: tipoEstudio("tipo").notNull(),
    /** Examen solicitado. */
    descripcion: text("descripcion").notNull(),
    /** Justificación clínica / datos para el laboratorio. */
    indicacion: text("indicacion"),
    estado: estadoEstudio("estado").notNull().default("SOLICITADO"),
    fechaSolicitud: timestamp("fecha_solicitud", { withTimezone: true }).notNull().defaultNow(),
    fechaResultado: date("fecha_resultado"),
    /** Centro o laboratorio que lo realiza. */
    responsable: text("responsable"),
    informe: text("informe"),
    resultadoPor: uuid("resultado_por").references(() => usuario.id),
    motivoAnulacion: text("motivo_anulacion"),
    ...tiempos,
  },
  (t) => [
    index("estudio_paciente_idx").on(t.pacienteId, t.fechaSolicitud),
    index("estudio_estado_idx").on(t.estado),
  ],
);

// ---------------------------------------------------------------------------
// Fase 2 · Documentos y consentimientos
// ---------------------------------------------------------------------------

export const tipoDocumentoClinico = pgEnum("tipo_documento_clinico", [
  "JUSTIFICANTE",
  "DESCANSO_MEDICO",
  "INFORME_MEDICO",
  "CONSTANCIA",
  "ALTA",
  "CONSENTIMIENTO",
]);

/**
 * Plantilla de documento, versionada: no se edita, se crea una versión nueva.
 * El cuerpo usa marcadores {{paciente.nombre}}, {{hoy}}, {{campo.dias}}…
 */
export const plantillaDocumento = pgTable(
  "plantilla_documento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tipo: tipoDocumentoClinico("tipo").notNull(),
    nombre: text("nombre").notNull(),
    version: integer("version").notNull(),
    titulo: text("titulo").notNull(),
    cuerpo: text("cuerpo").notNull(),
    activa: boolean("activa").notNull().default(true),
    creadoPor: uuid("creado_por").references(() => usuario.id),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("plantilla_documento_uq").on(t.tipo, t.nombre, t.version)],
);

/** Documento emitido: texto final sellado. Inmutable; solo se anula con motivo. */
export const documento = pgTable(
  "documento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    atencionId: uuid("atencion_id").references(() => atencion.id),
    tipo: tipoDocumentoClinico("tipo").notNull(),
    plantillaId: uuid("plantilla_id").references(() => plantillaDocumento.id),
    plantillaVersion: integer("plantilla_version"),
    titulo: text("titulo").notNull(),
    cuerpo: text("cuerpo").notNull(),
    emitidoPor: uuid("emitido_por")
      .notNull()
      .references(() => usuario.id),
    nombreProfesional: text("nombre_profesional").notNull(),
    colegiatura: text("colegiatura"),
    emitidoEn: timestamp("emitido_en", { withTimezone: true }).notNull().defaultNow(),
    selloHash: text("sello_hash").notNull(),
    anuladoEn: timestamp("anulado_en", { withTimezone: true }),
    anuladoPor: uuid("anulado_por").references(() => usuario.id),
    motivoAnulacion: text("motivo_anulacion"),
  },
  (t) => [index("documento_paciente_idx").on(t.pacienteId, t.emitidoEn)],
);

export const estadoConsentimiento = pgEnum("estado_consentimiento", [
  "PENDIENTE_FIRMA",
  "FIRMADO",
  "REVOCADO",
]);

/**
 * Consentimiento informado: se genera el documento, se imprime, lo firma el
 * paciente o su representante y se carga escaneado (no es firma digital).
 */
export const consentimiento = pgTable(
  "consentimiento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    atencionId: uuid("atencion_id").references(() => atencion.id),
    documentoId: uuid("documento_id")
      .notNull()
      .references(() => documento.id),
    procedimiento: text("procedimiento").notNull(),
    riesgos: text("riesgos").notNull(),
    alternativas: text("alternativas"),
    /** Quién firma: el paciente o su representante. */
    firmante: text("firmante").notNull(),
    firmanteDocumento: text("firmante_documento"),
    parentesco: text("parentesco"),
    estado: estadoConsentimiento("estado").notNull().default("PENDIENTE_FIRMA"),
    firmadoEn: timestamp("firmado_en", { withTimezone: true }),
    registradoPor: uuid("registrado_por").references(() => usuario.id),
    revocadoEn: timestamp("revocado_en", { withTimezone: true }),
    motivoRevocacion: text("motivo_revocacion"),
    creadoPor: uuid("creado_por")
      .notNull()
      .references(() => usuario.id),
    ...tiempos,
  },
  (t) => [index("consentimiento_paciente_idx").on(t.pacienteId, t.creadoEn)],
);

// ---------------------------------------------------------------------------
// Fase 3 · Gestión económica (importes en céntimos enteros)
// ---------------------------------------------------------------------------

/** Aseguradora / compañía (EPS, seguro privado, convenio). */
export const aseguradora = pgTable("aseguradora", {
  id: uuid("id").primaryKey().defaultRandom(),
  nombre: text("nombre").notNull().unique(),
  ruc: text("ruc"),
  contacto: text("contacto"),
  telefono: text("telefono"),
  email: text("email"),
  activa: boolean("activa").notNull().default(true),
  ficticio: boolean("ficticio").notNull().default(false),
  ...tiempos,
});

/** Acto o servicio cobrable (consulta, control, procedimiento…). */
export const acto = pgTable("acto", {
  id: uuid("id").primaryKey().defaultRandom(),
  codigo: text("codigo").notNull().unique(),
  nombre: text("nombre").notNull(),
  activo: boolean("activo").notNull().default(true),
  ...tiempos,
});

/**
 * Tarifa de un acto: particular (sin aseguradora) o por aseguradora, con
 * vigencia. La base impide vigencias solapadas para el mismo acto y pagador
 * (restricción EXCLUDE en la migración 0008).
 */
export const tarifa = pgTable(
  "tarifa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actoId: uuid("acto_id")
      .notNull()
      .references(() => acto.id),
    aseguradoraId: uuid("aseguradora_id").references(() => aseguradora.id),
    importe: integer("importe").notNull(),
    vigenteDesde: date("vigente_desde").notNull(),
    vigenteHasta: date("vigente_hasta"),
    creadoPor: uuid("creado_por").references(() => usuario.id),
    ...tiempos,
  },
  (t) => [
    index("tarifa_acto_idx").on(t.actoId),
    check("tarifa_importe", sql`${t.importe} >= 0`),
    check(
      "tarifa_vigencia",
      sql`${t.vigenteHasta} IS NULL OR ${t.vigenteHasta} >= ${t.vigenteDesde}`,
    ),
  ],
);

export const pagador = pgEnum("pagador", ["PACIENTE", "ASEGURADORA"]);
export const estadoCobro = pgEnum("estado_cobro", ["VIGENTE", "ANULADO"]);

/**
 * Cobro (cuenta) con líneas. Las líneas no se modifican después de crearlo; se
 * corrige anulando y creando otro. El saldo NO se guarda: total − pagos válidos
 * (vista cobro_saldo). La base impide pagar más que el total.
 */
export const cobro = pgTable(
  "cobro",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    numero: bigint("numero", { mode: "number" }).notNull().unique(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    atencionId: uuid("atencion_id").references(() => atencion.id),
    citaId: uuid("cita_id").references(() => cita.id),
    pagador: pagador("pagador").notNull().default("PACIENTE"),
    aseguradoraId: uuid("aseguradora_id").references(() => aseguradora.id),
    fecha: date("fecha").notNull(),
    total: integer("total").notNull(),
    notas: text("notas"),
    estado: estadoCobro("estado").notNull().default("VIGENTE"),
    creadoPor: uuid("creado_por")
      .notNull()
      .references(() => usuario.id),
    anuladoEn: timestamp("anulado_en", { withTimezone: true }),
    anuladoPor: uuid("anulado_por").references(() => usuario.id),
    motivoAnulacion: text("motivo_anulacion"),
    ...tiempos,
  },
  (t) => [
    index("cobro_paciente_idx").on(t.pacienteId, t.fecha),
    index("cobro_fecha_idx").on(t.fecha),
    check("cobro_total", sql`${t.total} >= 0`),
    check(
      "cobro_pagador_aseguradora",
      sql`(${t.pagador} = 'ASEGURADORA') = (${t.aseguradoraId} IS NOT NULL)`,
    ),
  ],
);

export const cobroLinea = pgTable(
  "cobro_linea",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cobroId: uuid("cobro_id")
      .notNull()
      .references(() => cobro.id),
    orden: integer("orden").notNull(),
    actoId: uuid("acto_id").references(() => acto.id),
    concepto: text("concepto").notNull(),
    cantidad: integer("cantidad").notNull(),
    precioUnitario: integer("precio_unitario").notNull(),
    descuento: integer("descuento").notNull().default(0),
    importe: integer("importe").notNull(),
  },
  (t) => [
    index("cobro_linea_cobro_idx").on(t.cobroId, t.orden),
    check("cobro_linea_cantidad", sql`${t.cantidad} BETWEEN 1 AND 999`),
    check("cobro_linea_precio", sql`${t.precioUnitario} >= 0 AND ${t.descuento} >= 0`),
    check(
      "cobro_linea_importe",
      sql`${t.importe} = ${t.cantidad} * ${t.precioUnitario} - ${t.descuento} AND ${t.importe} >= 0`,
    ),
  ],
);

export const medioPago = pgEnum("medio_pago", [
  "EFECTIVO",
  "TARJETA",
  "YAPE_PLIN",
  "TRANSFERENCIA",
  "OTRO",
]);

/** Pago (abono) de un cobro. Solo inserción; se anula con motivo, nunca se borra. */
export const pago = pgTable(
  "pago",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cobroId: uuid("cobro_id")
      .notNull()
      .references(() => cobro.id),
    fecha: date("fecha").notNull(),
    importe: integer("importe").notNull(),
    medio: medioPago("medio").notNull(),
    referencia: text("referencia"),
    registradoPor: uuid("registrado_por")
      .notNull()
      .references(() => usuario.id),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    anuladoEn: timestamp("anulado_en", { withTimezone: true }),
    anuladoPor: uuid("anulado_por").references(() => usuario.id),
    motivoAnulacion: text("motivo_anulacion"),
  },
  (t) => [
    index("pago_cobro_idx").on(t.cobroId),
    index("pago_fecha_idx").on(t.fecha),
    check("pago_importe", sql`${t.importe} > 0`),
  ],
);

export const tipoComprobante = pgEnum("tipo_comprobante", [
  "RECIBO_HONORARIOS_ELECTRONICO",
  "BOLETA_ELECTRONICA",
  "FACTURA_ELECTRONICA",
  "OTRO",
]);

/**
 * Comprobante emitido EXTERNAMENTE (SUNAT) y vinculado a un cobro. El sistema
 * no emite comprobantes: solo registra tipo, serie y número.
 */
export const comprobanteExterno = pgTable(
  "comprobante_externo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cobroId: uuid("cobro_id")
      .notNull()
      .references(() => cobro.id),
    tipo: tipoComprobante("tipo").notNull(),
    serie: text("serie").notNull(),
    numero: text("numero").notNull(),
    fechaEmision: date("fecha_emision").notNull(),
    importe: integer("importe").notNull(),
    registradoPor: uuid("registrado_por")
      .notNull()
      .references(() => usuario.id),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    anuladoEn: timestamp("anulado_en", { withTimezone: true }),
    anuladoPor: uuid("anulado_por").references(() => usuario.id),
    motivoAnulacion: text("motivo_anulacion"),
  },
  (t) => [
    index("comprobante_cobro_idx").on(t.cobroId),
    uniqueIndex("comprobante_uq").on(t.tipo, t.serie, t.numero),
    check("comprobante_importe", sql`${t.importe} > 0`),
  ],
);

export const estadoPresupuesto = pgEnum("estado_presupuesto", [
  "VIGENTE",
  "ACEPTADO",
  "RECHAZADO",
  "ANULADO",
]);

/** Presupuesto con líneas y vigencia. Al aceptarse puede convertirse en cobro. */
export const presupuesto = pgTable(
  "presupuesto",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    numero: bigint("numero", { mode: "number" }).notNull().unique(),
    pacienteId: uuid("paciente_id")
      .notNull()
      .references(() => paciente.id),
    pagador: pagador("pagador").notNull().default("PACIENTE"),
    aseguradoraId: uuid("aseguradora_id").references(() => aseguradora.id),
    fecha: date("fecha").notNull(),
    vigenteHasta: date("vigente_hasta").notNull(),
    total: integer("total").notNull(),
    notas: text("notas"),
    estado: estadoPresupuesto("estado").notNull().default("VIGENTE"),
    cobroId: uuid("cobro_id").references(() => cobro.id),
    creadoPor: uuid("creado_por")
      .notNull()
      .references(() => usuario.id),
    motivoCambio: text("motivo_cambio"),
    ...tiempos,
  },
  (t) => [
    index("presupuesto_paciente_idx").on(t.pacienteId, t.fecha),
    check("presupuesto_total", sql`${t.total} >= 0`),
    check("presupuesto_vigencia", sql`${t.vigenteHasta} >= ${t.fecha}`),
    check(
      "presupuesto_pagador_aseguradora",
      sql`(${t.pagador} = 'ASEGURADORA') = (${t.aseguradoraId} IS NOT NULL)`,
    ),
  ],
);

export const presupuestoLinea = pgTable(
  "presupuesto_linea",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    presupuestoId: uuid("presupuesto_id")
      .notNull()
      .references(() => presupuesto.id),
    orden: integer("orden").notNull(),
    actoId: uuid("acto_id").references(() => acto.id),
    concepto: text("concepto").notNull(),
    cantidad: integer("cantidad").notNull(),
    precioUnitario: integer("precio_unitario").notNull(),
    descuento: integer("descuento").notNull().default(0),
    importe: integer("importe").notNull(),
  },
  (t) => [
    index("presupuesto_linea_idx").on(t.presupuestoId, t.orden),
    check("presupuesto_linea_cantidad", sql`${t.cantidad} BETWEEN 1 AND 999`),
    check(
      "presupuesto_linea_importe",
      sql`${t.importe} = ${t.cantidad} * ${t.precioUnitario} - ${t.descuento} AND ${t.importe} >= 0`,
    ),
  ],
);
