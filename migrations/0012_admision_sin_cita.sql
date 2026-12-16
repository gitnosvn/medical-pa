ALTER TABLE "cita" ADD COLUMN "sin_reserva" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Las admisiones sin cita no reservan horario: quedan fuera de la restricción de solapes.
ALTER TABLE cita DROP CONSTRAINT cita_sin_solape;--> statement-breakpoint
ALTER TABLE cita ADD CONSTRAINT cita_sin_solape EXCLUDE USING gist (
  profesional_id WITH =,
  tstzrange(inicio, fin, '[)') WITH &&
) WHERE (estado NOT IN ('CANCELADA', 'NO_ASISTIO') AND NOT sin_reserva);
