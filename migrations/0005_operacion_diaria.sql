CREATE TYPE "public"."canal_recordatorio" AS ENUM('NINGUNO', 'EMAIL', 'WHATSAPP');--> statement-breakpoint
CREATE TYPE "public"."estado_cita" AS ENUM('PROGRAMADA', 'CONFIRMADA', 'EN_ESPERA', 'EN_ATENCION', 'ATENDIDA', 'NO_ASISTIO', 'CANCELADA');--> statement-breakpoint
CREATE TYPE "public"."estado_consentimiento" AS ENUM('PENDIENTE_FIRMA', 'FIRMADO', 'REVOCADO');--> statement-breakpoint
CREATE TYPE "public"."estado_espera" AS ENUM('PENDIENTE', 'CITADO', 'DESCARTADO');--> statement-breakpoint
CREATE TYPE "public"."estado_estudio" AS ENUM('SOLICITADO', 'RESULTADO', 'ANULADO');--> statement-breakpoint
CREATE TYPE "public"."estado_receta" AS ENUM('BORRADOR', 'EMITIDA', 'ANULADA');--> statement-breakpoint
CREATE TYPE "public"."estado_recordatorio" AS ENUM('PENDIENTE', 'ENVIADO', 'ERROR', 'OMITIDO', 'CANCELADO');--> statement-breakpoint
CREATE TYPE "public"."prioridad_espera" AS ENUM('NORMAL', 'ALTA');--> statement-breakpoint
CREATE TYPE "public"."tipo_documento_clinico" AS ENUM('JUSTIFICANTE', 'DESCANSO_MEDICO', 'INFORME_MEDICO', 'CONSTANCIA', 'ALTA', 'CONSENTIMIENTO');--> statement-breakpoint
CREATE TYPE "public"."tipo_estudio" AS ENUM('LABORATORIO', 'IMAGEN', 'ANATOMIA_PATOLOGICA', 'OTRO');--> statement-breakpoint
CREATE TABLE "cita" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paciente_id" uuid NOT NULL,
	"profesional_id" uuid NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"fin" timestamp with time zone NOT NULL,
	"estado" "estado_cita" DEFAULT 'PROGRAMADA' NOT NULL,
	"motivo" text,
	"notas" text,
	"atencion_id" uuid,
	"motivo_cancelacion" text,
	"llegada_en" timestamp with time zone,
	"creado_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cita_rango" CHECK ("cita"."fin" > "cita"."inicio"),
	CONSTRAINT "cita_duracion_maxima" CHECK ("cita"."fin" - "cita"."inicio" <= interval '8 hours')
);
--> statement-breakpoint
CREATE TABLE "consentimiento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paciente_id" uuid NOT NULL,
	"atencion_id" uuid,
	"documento_id" uuid NOT NULL,
	"procedimiento" text NOT NULL,
	"riesgos" text NOT NULL,
	"alternativas" text,
	"firmante" text NOT NULL,
	"firmante_documento" text,
	"parentesco" text,
	"estado" "estado_consentimiento" DEFAULT 'PENDIENTE_FIRMA' NOT NULL,
	"firmado_en" timestamp with time zone,
	"registrado_por" uuid,
	"revocado_en" timestamp with time zone,
	"motivo_revocacion" text,
	"creado_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paciente_id" uuid NOT NULL,
	"atencion_id" uuid,
	"tipo" "tipo_documento_clinico" NOT NULL,
	"plantilla_id" uuid,
	"plantilla_version" integer,
	"titulo" text NOT NULL,
	"cuerpo" text NOT NULL,
	"emitido_por" uuid NOT NULL,
	"nombre_profesional" text NOT NULL,
	"colegiatura" text,
	"emitido_en" timestamp with time zone DEFAULT now() NOT NULL,
	"sello_hash" text NOT NULL,
	"anulado_en" timestamp with time zone,
	"anulado_por" uuid,
	"motivo_anulacion" text
);
--> statement-breakpoint
CREATE TABLE "estudio" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paciente_id" uuid NOT NULL,
	"atencion_id" uuid,
	"profesional_id" uuid NOT NULL,
	"tipo" "tipo_estudio" NOT NULL,
	"descripcion" text NOT NULL,
	"indicacion" text,
	"estado" "estado_estudio" DEFAULT 'SOLICITADO' NOT NULL,
	"fecha_solicitud" timestamp with time zone DEFAULT now() NOT NULL,
	"fecha_resultado" date,
	"responsable" text,
	"informe" text,
	"resultado_por" uuid,
	"motivo_anulacion" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lista_espera" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paciente_id" uuid NOT NULL,
	"motivo" text NOT NULL,
	"prioridad" "prioridad_espera" DEFAULT 'NORMAL' NOT NULL,
	"preferencia" text,
	"estado" "estado_espera" DEFAULT 'PENDIENTE' NOT NULL,
	"cita_id" uuid,
	"motivo_descarte" text,
	"creado_por" uuid NOT NULL,
	"resuelto_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "medicamento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dci" text NOT NULL,
	"nombre_comercial" text,
	"concentracion" text NOT NULL,
	"forma" text NOT NULL,
	"presentacion" text,
	"via_defecto" text,
	"grupos_alergia" text[] DEFAULT '{}'::text[] NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"fuente" text NOT NULL,
	"ficticio" boolean DEFAULT false NOT NULL,
	"busqueda" "tsvector" GENERATED ALWAYS AS (to_tsvector('public.es_unaccent', coalesce(dci, '') || ' ' || coalesce(nombre_comercial, '') || ' ' || coalesce(concentracion, '') || ' ' || coalesce(forma, ''))) STORED,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plantilla_documento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" "tipo_documento_clinico" NOT NULL,
	"nombre" text NOT NULL,
	"version" integer NOT NULL,
	"titulo" text NOT NULL,
	"cuerpo" text NOT NULL,
	"activa" boolean DEFAULT true NOT NULL,
	"creado_por" uuid,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "receta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"numero" bigint,
	"paciente_id" uuid NOT NULL,
	"atencion_id" uuid,
	"profesional_id" uuid NOT NULL,
	"estado" "estado_receta" DEFAULT 'BORRADOR' NOT NULL,
	"indicaciones_generales" text,
	"alergias_confirmadas" jsonb,
	"emitida_en" timestamp with time zone,
	"nombre_profesional" text,
	"colegiatura" text,
	"sello_hash" text,
	"anulada_en" timestamp with time zone,
	"anulada_por" uuid,
	"motivo_anulacion" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receta_emitida_completa" CHECK ("receta"."estado" = 'BORRADOR' OR ("receta"."numero" IS NOT NULL AND "receta"."emitida_en" IS NOT NULL AND "receta"."sello_hash" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "receta_linea" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"receta_id" uuid NOT NULL,
	"orden" integer NOT NULL,
	"medicamento_id" uuid,
	"medicamento_texto" text NOT NULL,
	"dosis" text NOT NULL,
	"frecuencia" text NOT NULL,
	"via" text,
	"duracion" text NOT NULL,
	"cantidad" text,
	"indicaciones" text
);
--> statement-breakpoint
CREATE TABLE "receta_plantilla" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profesional_id" uuid NOT NULL,
	"nombre" text NOT NULL,
	"lineas" jsonb NOT NULL,
	"indicaciones_generales" text,
	"activa" boolean DEFAULT true NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recordatorio" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cita_id" uuid NOT NULL,
	"canal" "canal_recordatorio" NOT NULL,
	"programado_para" timestamp with time zone NOT NULL,
	"estado" "estado_recordatorio" DEFAULT 'PENDIENTE' NOT NULL,
	"intentos" smallint DEFAULT 0 NOT NULL,
	"enviado_en" timestamp with time zone,
	"detalle" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "adjunto" ADD COLUMN "estudio_id" uuid;--> statement-breakpoint
ALTER TABLE "adjunto" ADD COLUMN "consentimiento_id" uuid;--> statement-breakpoint
ALTER TABLE "configuracion" ADD COLUMN "duracion_cita_minutos" integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE "configuracion" ADD COLUMN "agenda_hora_inicio" text DEFAULT '08:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "configuracion" ADD COLUMN "agenda_hora_fin" text DEFAULT '20:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "configuracion" ADD COLUMN "recordatorios_activos" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "configuracion" ADD COLUMN "recordatorio_horas_antes" integer DEFAULT 24 NOT NULL;--> statement-breakpoint
ALTER TABLE "configuracion" ADD COLUMN "firma_digital_habilitada" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "paciente" ADD COLUMN "recordatorio_canal" "canal_recordatorio" DEFAULT 'NINGUNO' NOT NULL;--> statement-breakpoint
ALTER TABLE "paciente" ADD COLUMN "recordatorio_consentido_en" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cita" ADD CONSTRAINT "cita_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cita" ADD CONSTRAINT "cita_profesional_id_usuario_id_fk" FOREIGN KEY ("profesional_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cita" ADD CONSTRAINT "cita_atencion_id_atencion_id_fk" FOREIGN KEY ("atencion_id") REFERENCES "public"."atencion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cita" ADD CONSTRAINT "cita_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentimiento" ADD CONSTRAINT "consentimiento_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentimiento" ADD CONSTRAINT "consentimiento_atencion_id_atencion_id_fk" FOREIGN KEY ("atencion_id") REFERENCES "public"."atencion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentimiento" ADD CONSTRAINT "consentimiento_documento_id_documento_id_fk" FOREIGN KEY ("documento_id") REFERENCES "public"."documento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentimiento" ADD CONSTRAINT "consentimiento_registrado_por_usuario_id_fk" FOREIGN KEY ("registrado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentimiento" ADD CONSTRAINT "consentimiento_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento" ADD CONSTRAINT "documento_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento" ADD CONSTRAINT "documento_atencion_id_atencion_id_fk" FOREIGN KEY ("atencion_id") REFERENCES "public"."atencion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento" ADD CONSTRAINT "documento_plantilla_id_plantilla_documento_id_fk" FOREIGN KEY ("plantilla_id") REFERENCES "public"."plantilla_documento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento" ADD CONSTRAINT "documento_emitido_por_usuario_id_fk" FOREIGN KEY ("emitido_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento" ADD CONSTRAINT "documento_anulado_por_usuario_id_fk" FOREIGN KEY ("anulado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estudio" ADD CONSTRAINT "estudio_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estudio" ADD CONSTRAINT "estudio_atencion_id_atencion_id_fk" FOREIGN KEY ("atencion_id") REFERENCES "public"."atencion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estudio" ADD CONSTRAINT "estudio_profesional_id_usuario_id_fk" FOREIGN KEY ("profesional_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estudio" ADD CONSTRAINT "estudio_resultado_por_usuario_id_fk" FOREIGN KEY ("resultado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_cita_id_cita_id_fk" FOREIGN KEY ("cita_id") REFERENCES "public"."cita"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plantilla_documento" ADD CONSTRAINT "plantilla_documento_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receta" ADD CONSTRAINT "receta_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receta" ADD CONSTRAINT "receta_atencion_id_atencion_id_fk" FOREIGN KEY ("atencion_id") REFERENCES "public"."atencion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receta" ADD CONSTRAINT "receta_profesional_id_usuario_id_fk" FOREIGN KEY ("profesional_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receta" ADD CONSTRAINT "receta_anulada_por_usuario_id_fk" FOREIGN KEY ("anulada_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receta_linea" ADD CONSTRAINT "receta_linea_receta_id_receta_id_fk" FOREIGN KEY ("receta_id") REFERENCES "public"."receta"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receta_linea" ADD CONSTRAINT "receta_linea_medicamento_id_medicamento_id_fk" FOREIGN KEY ("medicamento_id") REFERENCES "public"."medicamento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receta_plantilla" ADD CONSTRAINT "receta_plantilla_profesional_id_usuario_id_fk" FOREIGN KEY ("profesional_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recordatorio" ADD CONSTRAINT "recordatorio_cita_id_cita_id_fk" FOREIGN KEY ("cita_id") REFERENCES "public"."cita"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cita_inicio_idx" ON "cita" USING btree ("inicio");--> statement-breakpoint
CREATE INDEX "cita_paciente_idx" ON "cita" USING btree ("paciente_id","inicio");--> statement-breakpoint
CREATE INDEX "consentimiento_paciente_idx" ON "consentimiento" USING btree ("paciente_id","creado_en");--> statement-breakpoint
CREATE INDEX "documento_paciente_idx" ON "documento" USING btree ("paciente_id","emitido_en");--> statement-breakpoint
CREATE INDEX "estudio_paciente_idx" ON "estudio" USING btree ("paciente_id","fecha_solicitud");--> statement-breakpoint
CREATE INDEX "estudio_estado_idx" ON "estudio" USING btree ("estado");--> statement-breakpoint
CREATE INDEX "lista_espera_estado_idx" ON "lista_espera" USING btree ("estado","creado_en");--> statement-breakpoint
CREATE INDEX "medicamento_busqueda_idx" ON "medicamento" USING gin ("busqueda");--> statement-breakpoint
CREATE UNIQUE INDEX "medicamento_uq" ON "medicamento" USING btree ("dci","concentracion","forma",coalesce("nombre_comercial", ''));--> statement-breakpoint
CREATE UNIQUE INDEX "plantilla_documento_uq" ON "plantilla_documento" USING btree ("tipo","nombre","version");--> statement-breakpoint
CREATE INDEX "receta_paciente_idx" ON "receta" USING btree ("paciente_id","creado_en");--> statement-breakpoint
CREATE UNIQUE INDEX "receta_numero_uq" ON "receta" USING btree ("numero");--> statement-breakpoint
CREATE INDEX "receta_linea_receta_idx" ON "receta_linea" USING btree ("receta_id","orden");--> statement-breakpoint
CREATE INDEX "recordatorio_pendiente_idx" ON "recordatorio" USING btree ("estado","programado_para");--> statement-breakpoint
CREATE UNIQUE INDEX "recordatorio_cita_canal_uq" ON "recordatorio" USING btree ("cita_id","canal");--> statement-breakpoint
ALTER TABLE "adjunto" ADD CONSTRAINT "adjunto_estudio_id_estudio_id_fk" FOREIGN KEY ("estudio_id") REFERENCES "public"."estudio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adjunto" ADD CONSTRAINT "adjunto_consentimiento_id_consentimiento_id_fk" FOREIGN KEY ("consentimiento_id") REFERENCES "public"."consentimiento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configuracion" ADD CONSTRAINT "configuracion_duracion_cita" CHECK ("configuracion"."duracion_cita_minutos" BETWEEN 5 AND 240);--> statement-breakpoint
ALTER TABLE "configuracion" ADD CONSTRAINT "configuracion_horas_recordatorio" CHECK ("configuracion"."recordatorio_horas_antes" BETWEEN 1 AND 168);