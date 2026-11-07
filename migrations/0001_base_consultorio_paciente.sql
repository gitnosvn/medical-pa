CREATE TYPE "public"."sexo" AS ENUM('F', 'M', 'X');--> statement-breakpoint
CREATE TYPE "public"."tipo_documento" AS ENUM('DNI', 'CE', 'PAS', 'CPP', 'CNV', 'OTRO');--> statement-breakpoint
CREATE TABLE "configuracion" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"nombre_consultorio" text NOT NULL,
	"direccion" text,
	"telefono" text,
	"email" text,
	"ruc" text,
	"comprobante_tipo_defecto" text DEFAULT 'RECIBO_HONORARIOS_ELECTRONICO' NOT NULL,
	"moneda" text DEFAULT 'PEN' NOT NULL,
	"zona_horaria" text DEFAULT 'America/Lima' NOT NULL,
	"retencion_anios" integer DEFAULT 20 NOT NULL,
	"prefijo_nhc" text DEFAULT '' NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "configuracion_fila_unica" CHECK ("configuracion"."id" = 1),
	CONSTRAINT "configuracion_retencion_minima" CHECK ("configuracion"."retencion_anios" >= 20)
);
--> statement-breakpoint
CREATE TABLE "paciente" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nhc" text NOT NULL,
	"tipo_documento" "tipo_documento" NOT NULL,
	"numero_documento" text NOT NULL,
	"documento_provisional" boolean DEFAULT false NOT NULL,
	"apellido1" text NOT NULL,
	"apellido2" text,
	"nombres" text NOT NULL,
	"sexo" "sexo" NOT NULL,
	"fecha_nac" date NOT NULL,
	"telefono" text,
	"email" text,
	"domicilio" text,
	"numero_antiguo" text,
	"ficticio" boolean DEFAULT false NOT NULL,
	"busqueda" "tsvector" GENERATED ALWAYS AS (to_tsvector('public.es_unaccent'::regconfig,
        coalesce(nombres,'') || ' ' || coalesce(apellido1,'') || ' ' || coalesce(apellido2,'') || ' ' ||
        coalesce(nhc,'') || ' ' || coalesce(numero_documento,'') || ' ' || coalesce(telefono,''))) STORED,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "paciente_dni_formato" CHECK ("paciente"."tipo_documento" <> 'DNI' OR "paciente"."documento_provisional" OR "paciente"."numero_documento" ~ '^[0-9]{8}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "paciente_nhc_uq" ON "paciente" USING btree ("nhc");--> statement-breakpoint
CREATE UNIQUE INDEX "paciente_documento_uq" ON "paciente" USING btree ("tipo_documento","numero_documento") WHERE "paciente"."documento_provisional" = false;--> statement-breakpoint
CREATE INDEX "paciente_busqueda_gin" ON "paciente" USING gin ("busqueda");--> statement-breakpoint
CREATE INDEX "paciente_nombre_trgm" ON "paciente" USING gin (public.f_unaccent(lower("nombres" || ' ' || "apellido1" || ' ' || coalesce("apellido2", ''))) gin_trgm_ops);