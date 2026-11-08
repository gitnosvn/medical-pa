CREATE TYPE "public"."categoria_adjunto" AS ENUM('CLINICO', 'ADMINISTRATIVO');--> statement-breakpoint
CREATE TYPE "public"."estado_antecedente" AS ENUM('ACTIVO', 'RESUELTO', 'INACTIVO');--> statement-breakpoint
CREATE TYPE "public"."estado_atencion" AS ENUM('BORRADOR', 'FIRMADA');--> statement-breakpoint
CREATE TYPE "public"."rol" AS ENUM('PROFESIONAL', 'ASISTENTE', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."severidad" AS ENUM('LEVE', 'MODERADA', 'GRAVE');--> statement-breakpoint
CREATE TYPE "public"."tipo_antecedente" AS ENUM('ALERGIA', 'RIESGO', 'PATOLOGICO', 'QUIRURGICO', 'FAMILIAR', 'MEDICACION_HABITUAL', 'GINECO_OBSTETRICO', 'HABITO', 'OTRO');--> statement-breakpoint
CREATE TYPE "public"."tipo_atencion" AS ENUM('CONSULTA', 'CONTROL');--> statement-breakpoint
CREATE TYPE "public"."tipo_diagnostico" AS ENUM('P', 'D', 'R');--> statement-breakpoint
CREATE TABLE "adjunto" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paciente_id" uuid NOT NULL,
	"atencion_id" uuid,
	"categoria" "categoria_adjunto" DEFAULT 'CLINICO' NOT NULL,
	"descripcion" text,
	"nombre_original" text NOT NULL,
	"mime" text NOT NULL,
	"tamano" integer NOT NULL,
	"sha256" text NOT NULL,
	"clave_objeto" text NOT NULL,
	"subido_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"retirado_en" timestamp with time zone,
	"retirado_por" uuid,
	"motivo_retiro" text,
	CONSTRAINT "adjunto_sha256" CHECK ("adjunto"."sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "antecedente" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paciente_id" uuid NOT NULL,
	"tipo" "tipo_antecedente" NOT NULL,
	"descripcion" text NOT NULL,
	"severidad" "severidad",
	"fecha" date,
	"estado" "estado_antecedente" DEFAULT 'ACTIVO' NOT NULL,
	"registrado_por" uuid,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "atencion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paciente_id" uuid NOT NULL,
	"profesional_id" uuid NOT NULL,
	"tipo" "tipo_atencion" DEFAULT 'CONSULTA' NOT NULL,
	"fecha_hora" timestamp with time zone DEFAULT now() NOT NULL,
	"motivo" text,
	"tiempo_enfermedad" text,
	"anamnesis" text,
	"funciones_biologicas" text,
	"signos_vitales" jsonb,
	"examen_fisico" text,
	"plan" text,
	"indicaciones" text,
	"proxima_cita" date,
	"estado" "estado_atencion" DEFAULT 'BORRADOR' NOT NULL,
	"firmada_en" timestamp with time zone,
	"firmada_por" uuid,
	"colegiatura_firma" text,
	"nombre_firma" text,
	"firma_hash" text,
	"busqueda" "tsvector" GENERATED ALWAYS AS (to_tsvector('public.es_unaccent'::regconfig,
        coalesce(motivo,'') || ' ' || coalesce(anamnesis,'') || ' ' || coalesce(examen_fisico,'') || ' ' ||
        coalesce(plan,'') || ' ' || coalesce(indicaciones,''))) STORED,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "atencion_firma_completa" CHECK ("atencion"."estado" = 'BORRADOR' OR ("atencion"."firmada_en" IS NOT NULL AND "atencion"."firmada_por" IS NOT NULL
        AND "atencion"."colegiatura_firma" IS NOT NULL AND "atencion"."firma_hash" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "auditoria" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"secuencia" bigint NOT NULL,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL,
	"usuario_id" uuid,
	"accion" text NOT NULL,
	"entidad" text,
	"entidad_id" text,
	"paciente_id" uuid,
	"resultado" text DEFAULT 'OK' NOT NULL,
	"origen" text,
	"detalle" jsonb,
	"hash_anterior" text NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "auditoria_resultado" CHECK ("auditoria"."resultado" IN ('OK','DENEGADO','ERROR'))
);
--> statement-breakpoint
CREATE TABLE "cie10" (
	"codigo" text PRIMARY KEY NOT NULL,
	"descripcion" text NOT NULL,
	"fuente" text NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"busqueda" "tsvector" GENERATED ALWAYS AS (to_tsvector('public.es_unaccent'::regconfig, codigo || ' ' || descripcion)) STORED,
	CONSTRAINT "cie10_codigo_formato" CHECK ("cie10"."codigo" ~ '^[A-Z][0-9]{2}(\.[0-9A-Z]{1,2})?$')
);
--> statement-breakpoint
CREATE TABLE "diagnostico" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"atencion_id" uuid NOT NULL,
	"cie10" text NOT NULL,
	"descripcion" text NOT NULL,
	"tipo" "tipo_diagnostico" NOT NULL,
	"orden" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incidente" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fecha_deteccion" timestamp with time zone NOT NULL,
	"fecha_incidente" timestamp with time zone,
	"titulo" text NOT NULL,
	"descripcion" text NOT NULL,
	"datos_afectados" text,
	"pacientes_afectados" integer,
	"medidas" text,
	"notificaciones" text,
	"estado" text DEFAULT 'ABIERTO' NOT NULL,
	"registrado_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "responsable" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paciente_id" uuid NOT NULL,
	"nombre" text NOT NULL,
	"tipo_documento" "tipo_documento" NOT NULL,
	"numero_documento" text NOT NULL,
	"parentesco" text NOT NULL,
	"telefono" text,
	"domicilio" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sesion" (
	"id" text PRIMARY KEY NOT NULL,
	"usuario_id" uuid NOT NULL,
	"mfa_ok" boolean DEFAULT false NOT NULL,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL,
	"ultima_actividad" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_en" timestamp with time zone NOT NULL,
	"ip" text,
	"agente" text
);
--> statement-breakpoint
CREATE TABLE "usuario" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario" text NOT NULL,
	"nombre" text NOT NULL,
	"roles" "rol"[] NOT NULL,
	"colegiatura" text,
	"especialidad" text,
	"email" text,
	"password_hash" text NOT NULL,
	"debe_cambiar_password" boolean DEFAULT true NOT NULL,
	"totp_secreto_cifrado" text,
	"totp_ultimo_epoch" bigint,
	"activo" boolean DEFAULT true NOT NULL,
	"intentos_fallidos" integer DEFAULT 0 NOT NULL,
	"bloqueado_hasta" timestamp with time zone,
	"ficticio" boolean DEFAULT false NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usuario_con_rol" CHECK (cardinality("usuario"."roles") > 0)
);
--> statement-breakpoint
CREATE TABLE "version_clinica" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entidad" text NOT NULL,
	"entidad_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"contenido" jsonb NOT NULL,
	"autor_id" uuid NOT NULL,
	"colegiatura" text,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL,
	"motivo" text NOT NULL,
	"sello_hash" text NOT NULL,
	"busqueda" "tsvector" GENERATED ALWAYS AS (jsonb_to_tsvector('public.es_unaccent'::regconfig, contenido, '["string"]')) STORED
);
--> statement-breakpoint
ALTER TABLE "configuracion" ADD COLUMN "asistente_ve_clinico" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "paciente" ADD COLUMN "estado_civil" text;--> statement-breakpoint
ALTER TABLE "paciente" ADD COLUMN "instruccion" text;--> statement-breakpoint
ALTER TABLE "paciente" ADD COLUMN "ocupacion" text;--> statement-breakpoint
ALTER TABLE "paciente" ADD COLUMN "grupo_sanguineo" text;--> statement-breakpoint
ALTER TABLE "paciente" ADD COLUMN "factor_rh" text;--> statement-breakpoint
ALTER TABLE "paciente" ADD COLUMN "seguro" text;--> statement-breakpoint
ALTER TABLE "adjunto" ADD CONSTRAINT "adjunto_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adjunto" ADD CONSTRAINT "adjunto_atencion_id_atencion_id_fk" FOREIGN KEY ("atencion_id") REFERENCES "public"."atencion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adjunto" ADD CONSTRAINT "adjunto_subido_por_usuario_id_fk" FOREIGN KEY ("subido_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adjunto" ADD CONSTRAINT "adjunto_retirado_por_usuario_id_fk" FOREIGN KEY ("retirado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "antecedente" ADD CONSTRAINT "antecedente_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "antecedente" ADD CONSTRAINT "antecedente_registrado_por_usuario_id_fk" FOREIGN KEY ("registrado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atencion" ADD CONSTRAINT "atencion_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atencion" ADD CONSTRAINT "atencion_profesional_id_usuario_id_fk" FOREIGN KEY ("profesional_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atencion" ADD CONSTRAINT "atencion_firmada_por_usuario_id_fk" FOREIGN KEY ("firmada_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagnostico" ADD CONSTRAINT "diagnostico_atencion_id_atencion_id_fk" FOREIGN KEY ("atencion_id") REFERENCES "public"."atencion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagnostico" ADD CONSTRAINT "diagnostico_cie10_cie10_codigo_fk" FOREIGN KEY ("cie10") REFERENCES "public"."cie10"("codigo") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidente" ADD CONSTRAINT "incidente_registrado_por_usuario_id_fk" FOREIGN KEY ("registrado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responsable" ADD CONSTRAINT "responsable_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sesion" ADD CONSTRAINT "sesion_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "version_clinica" ADD CONSTRAINT "version_clinica_autor_id_usuario_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "adjunto_paciente_idx" ON "adjunto" USING btree ("paciente_id","creado_en");--> statement-breakpoint
CREATE UNIQUE INDEX "adjunto_clave_uq" ON "adjunto" USING btree ("clave_objeto");--> statement-breakpoint
CREATE INDEX "antecedente_paciente_idx" ON "antecedente" USING btree ("paciente_id","tipo");--> statement-breakpoint
CREATE INDEX "atencion_paciente_idx" ON "atencion" USING btree ("paciente_id","fecha_hora");--> statement-breakpoint
CREATE INDEX "atencion_busqueda_gin" ON "atencion" USING gin ("busqueda");--> statement-breakpoint
CREATE UNIQUE INDEX "auditoria_secuencia_uq" ON "auditoria" USING btree ("secuencia");--> statement-breakpoint
CREATE INDEX "auditoria_paciente_idx" ON "auditoria" USING btree ("paciente_id","fecha");--> statement-breakpoint
CREATE INDEX "auditoria_usuario_idx" ON "auditoria" USING btree ("usuario_id","fecha");--> statement-breakpoint
CREATE INDEX "cie10_busqueda_gin" ON "cie10" USING gin ("busqueda");--> statement-breakpoint
CREATE INDEX "diagnostico_atencion_idx" ON "diagnostico" USING btree ("atencion_id");--> statement-breakpoint
CREATE INDEX "diagnostico_cie10_idx" ON "diagnostico" USING btree ("cie10");--> statement-breakpoint
CREATE INDEX "responsable_paciente_idx" ON "responsable" USING btree ("paciente_id");--> statement-breakpoint
CREATE INDEX "sesion_usuario_idx" ON "sesion" USING btree ("usuario_id");--> statement-breakpoint
CREATE UNIQUE INDEX "usuario_usuario_uq" ON "usuario" USING btree (lower("usuario"));--> statement-breakpoint
CREATE UNIQUE INDEX "version_clinica_uq" ON "version_clinica" USING btree ("entidad","entidad_id","version");--> statement-breakpoint
CREATE INDEX "version_clinica_busqueda_gin" ON "version_clinica" USING gin ("busqueda");