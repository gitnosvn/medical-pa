CREATE TYPE "public"."estado_cobro" AS ENUM('VIGENTE', 'ANULADO');--> statement-breakpoint
CREATE TYPE "public"."estado_presupuesto" AS ENUM('VIGENTE', 'ACEPTADO', 'RECHAZADO', 'ANULADO');--> statement-breakpoint
CREATE TYPE "public"."medio_pago" AS ENUM('EFECTIVO', 'TARJETA', 'YAPE_PLIN', 'TRANSFERENCIA', 'OTRO');--> statement-breakpoint
CREATE TYPE "public"."pagador" AS ENUM('PACIENTE', 'ASEGURADORA');--> statement-breakpoint
CREATE TYPE "public"."tipo_comprobante" AS ENUM('RECIBO_HONORARIOS_ELECTRONICO', 'BOLETA_ELECTRONICA', 'FACTURA_ELECTRONICA', 'OTRO');--> statement-breakpoint
CREATE TABLE "acto" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"codigo" text NOT NULL,
	"nombre" text NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "acto_codigo_unique" UNIQUE("codigo")
);
--> statement-breakpoint
CREATE TABLE "aseguradora" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nombre" text NOT NULL,
	"ruc" text,
	"contacto" text,
	"telefono" text,
	"email" text,
	"activa" boolean DEFAULT true NOT NULL,
	"ficticio" boolean DEFAULT false NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aseguradora_nombre_unique" UNIQUE("nombre")
);
--> statement-breakpoint
CREATE TABLE "cobro" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"numero" bigint NOT NULL,
	"paciente_id" uuid NOT NULL,
	"atencion_id" uuid,
	"cita_id" uuid,
	"pagador" "pagador" DEFAULT 'PACIENTE' NOT NULL,
	"aseguradora_id" uuid,
	"fecha" date NOT NULL,
	"total" integer NOT NULL,
	"notas" text,
	"estado" "estado_cobro" DEFAULT 'VIGENTE' NOT NULL,
	"creado_por" uuid NOT NULL,
	"anulado_en" timestamp with time zone,
	"anulado_por" uuid,
	"motivo_anulacion" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cobro_numero_unique" UNIQUE("numero"),
	CONSTRAINT "cobro_total" CHECK ("cobro"."total" >= 0),
	CONSTRAINT "cobro_pagador_aseguradora" CHECK (("cobro"."pagador" = 'ASEGURADORA') = ("cobro"."aseguradora_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "cobro_linea" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cobro_id" uuid NOT NULL,
	"orden" integer NOT NULL,
	"acto_id" uuid,
	"concepto" text NOT NULL,
	"cantidad" integer NOT NULL,
	"precio_unitario" integer NOT NULL,
	"descuento" integer DEFAULT 0 NOT NULL,
	"importe" integer NOT NULL,
	CONSTRAINT "cobro_linea_cantidad" CHECK ("cobro_linea"."cantidad" BETWEEN 1 AND 999),
	CONSTRAINT "cobro_linea_precio" CHECK ("cobro_linea"."precio_unitario" >= 0 AND "cobro_linea"."descuento" >= 0),
	CONSTRAINT "cobro_linea_importe" CHECK ("cobro_linea"."importe" = "cobro_linea"."cantidad" * "cobro_linea"."precio_unitario" - "cobro_linea"."descuento" AND "cobro_linea"."importe" >= 0)
);
--> statement-breakpoint
CREATE TABLE "comprobante_externo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cobro_id" uuid NOT NULL,
	"tipo" "tipo_comprobante" NOT NULL,
	"serie" text NOT NULL,
	"numero" text NOT NULL,
	"fecha_emision" date NOT NULL,
	"importe" integer NOT NULL,
	"registrado_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"anulado_en" timestamp with time zone,
	"motivo_anulacion" text,
	CONSTRAINT "comprobante_importe" CHECK ("comprobante_externo"."importe" > 0)
);
--> statement-breakpoint
CREATE TABLE "pago" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cobro_id" uuid NOT NULL,
	"fecha" date NOT NULL,
	"importe" integer NOT NULL,
	"medio" "medio_pago" NOT NULL,
	"referencia" text,
	"registrado_por" uuid NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"anulado_en" timestamp with time zone,
	"anulado_por" uuid,
	"motivo_anulacion" text,
	CONSTRAINT "pago_importe" CHECK ("pago"."importe" > 0)
);
--> statement-breakpoint
CREATE TABLE "presupuesto" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"numero" bigint NOT NULL,
	"paciente_id" uuid NOT NULL,
	"pagador" "pagador" DEFAULT 'PACIENTE' NOT NULL,
	"aseguradora_id" uuid,
	"fecha" date NOT NULL,
	"vigente_hasta" date NOT NULL,
	"total" integer NOT NULL,
	"notas" text,
	"estado" "estado_presupuesto" DEFAULT 'VIGENTE' NOT NULL,
	"cobro_id" uuid,
	"creado_por" uuid NOT NULL,
	"motivo_cambio" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "presupuesto_numero_unique" UNIQUE("numero"),
	CONSTRAINT "presupuesto_total" CHECK ("presupuesto"."total" >= 0),
	CONSTRAINT "presupuesto_vigencia" CHECK ("presupuesto"."vigente_hasta" >= "presupuesto"."fecha"),
	CONSTRAINT "presupuesto_pagador_aseguradora" CHECK (("presupuesto"."pagador" = 'ASEGURADORA') = ("presupuesto"."aseguradora_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "presupuesto_linea" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"presupuesto_id" uuid NOT NULL,
	"orden" integer NOT NULL,
	"acto_id" uuid,
	"concepto" text NOT NULL,
	"cantidad" integer NOT NULL,
	"precio_unitario" integer NOT NULL,
	"descuento" integer DEFAULT 0 NOT NULL,
	"importe" integer NOT NULL,
	CONSTRAINT "presupuesto_linea_cantidad" CHECK ("presupuesto_linea"."cantidad" BETWEEN 1 AND 999),
	CONSTRAINT "presupuesto_linea_importe" CHECK ("presupuesto_linea"."importe" = "presupuesto_linea"."cantidad" * "presupuesto_linea"."precio_unitario" - "presupuesto_linea"."descuento" AND "presupuesto_linea"."importe" >= 0)
);
--> statement-breakpoint
CREATE TABLE "tarifa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"acto_id" uuid NOT NULL,
	"aseguradora_id" uuid,
	"importe" integer NOT NULL,
	"vigente_desde" date NOT NULL,
	"vigente_hasta" date,
	"creado_por" uuid,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tarifa_importe" CHECK ("tarifa"."importe" >= 0),
	CONSTRAINT "tarifa_vigencia" CHECK ("tarifa"."vigente_hasta" IS NULL OR "tarifa"."vigente_hasta" >= "tarifa"."vigente_desde")
);
--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_atencion_id_atencion_id_fk" FOREIGN KEY ("atencion_id") REFERENCES "public"."atencion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_cita_id_cita_id_fk" FOREIGN KEY ("cita_id") REFERENCES "public"."cita"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_aseguradora_id_aseguradora_id_fk" FOREIGN KEY ("aseguradora_id") REFERENCES "public"."aseguradora"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_anulado_por_usuario_id_fk" FOREIGN KEY ("anulado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro_linea" ADD CONSTRAINT "cobro_linea_cobro_id_cobro_id_fk" FOREIGN KEY ("cobro_id") REFERENCES "public"."cobro"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro_linea" ADD CONSTRAINT "cobro_linea_acto_id_acto_id_fk" FOREIGN KEY ("acto_id") REFERENCES "public"."acto"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comprobante_externo" ADD CONSTRAINT "comprobante_externo_cobro_id_cobro_id_fk" FOREIGN KEY ("cobro_id") REFERENCES "public"."cobro"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comprobante_externo" ADD CONSTRAINT "comprobante_externo_registrado_por_usuario_id_fk" FOREIGN KEY ("registrado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pago" ADD CONSTRAINT "pago_cobro_id_cobro_id_fk" FOREIGN KEY ("cobro_id") REFERENCES "public"."cobro"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pago" ADD CONSTRAINT "pago_registrado_por_usuario_id_fk" FOREIGN KEY ("registrado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pago" ADD CONSTRAINT "pago_anulado_por_usuario_id_fk" FOREIGN KEY ("anulado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presupuesto" ADD CONSTRAINT "presupuesto_paciente_id_paciente_id_fk" FOREIGN KEY ("paciente_id") REFERENCES "public"."paciente"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presupuesto" ADD CONSTRAINT "presupuesto_aseguradora_id_aseguradora_id_fk" FOREIGN KEY ("aseguradora_id") REFERENCES "public"."aseguradora"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presupuesto" ADD CONSTRAINT "presupuesto_cobro_id_cobro_id_fk" FOREIGN KEY ("cobro_id") REFERENCES "public"."cobro"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presupuesto" ADD CONSTRAINT "presupuesto_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presupuesto_linea" ADD CONSTRAINT "presupuesto_linea_presupuesto_id_presupuesto_id_fk" FOREIGN KEY ("presupuesto_id") REFERENCES "public"."presupuesto"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presupuesto_linea" ADD CONSTRAINT "presupuesto_linea_acto_id_acto_id_fk" FOREIGN KEY ("acto_id") REFERENCES "public"."acto"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tarifa" ADD CONSTRAINT "tarifa_acto_id_acto_id_fk" FOREIGN KEY ("acto_id") REFERENCES "public"."acto"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tarifa" ADD CONSTRAINT "tarifa_aseguradora_id_aseguradora_id_fk" FOREIGN KEY ("aseguradora_id") REFERENCES "public"."aseguradora"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tarifa" ADD CONSTRAINT "tarifa_creado_por_usuario_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cobro_paciente_idx" ON "cobro" USING btree ("paciente_id","fecha");--> statement-breakpoint
CREATE INDEX "cobro_fecha_idx" ON "cobro" USING btree ("fecha");--> statement-breakpoint
CREATE INDEX "cobro_linea_cobro_idx" ON "cobro_linea" USING btree ("cobro_id","orden");--> statement-breakpoint
CREATE INDEX "comprobante_cobro_idx" ON "comprobante_externo" USING btree ("cobro_id");--> statement-breakpoint
CREATE UNIQUE INDEX "comprobante_uq" ON "comprobante_externo" USING btree ("tipo","serie","numero");--> statement-breakpoint
CREATE INDEX "pago_cobro_idx" ON "pago" USING btree ("cobro_id");--> statement-breakpoint
CREATE INDEX "pago_fecha_idx" ON "pago" USING btree ("fecha");--> statement-breakpoint
CREATE INDEX "presupuesto_paciente_idx" ON "presupuesto" USING btree ("paciente_id","fecha");--> statement-breakpoint
CREATE INDEX "presupuesto_linea_idx" ON "presupuesto_linea" USING btree ("presupuesto_id","orden");--> statement-breakpoint
CREATE INDEX "tarifa_acto_idx" ON "tarifa" USING btree ("acto_id");