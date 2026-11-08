CREATE TABLE "dispositivo_confiable" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"agente" text,
	"ip" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"ultimo_uso" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_en" timestamp with time zone NOT NULL,
	"revocado_en" timestamp with time zone,
	CONSTRAINT "dispositivo_confiable_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "dispositivo_confiable" ADD CONSTRAINT "dispositivo_confiable_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dispositivo_usuario_idx" ON "dispositivo_confiable" USING btree ("usuario_id");--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "dispositivo_confiable" TO clinico_app;
