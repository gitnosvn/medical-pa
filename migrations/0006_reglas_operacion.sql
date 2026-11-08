-- Reglas de integridad de la Fase 2 (operación diaria). Migración escrita a mano.
-- Igual que en 0003: la base de datos impide lo que la aplicación ya no permite,
-- incluso al propietario.

-- ---------------------------------------------------------------------------
-- 1. Agenda: sin solapes por profesional entre citas activas; sin borrado.
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint

ALTER TABLE cita ADD CONSTRAINT cita_sin_solape EXCLUDE USING gist (
  profesional_id WITH =,
  tstzrange(inicio, fin, '[)') WITH &&
) WHERE (estado NOT IN ('CANCELADA', 'NO_ASISTIO'));--> statement-breakpoint

CREATE TRIGGER cita_sin_borrado BEFORE DELETE ON cita
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER lista_espera_sin_borrado BEFORE DELETE ON lista_espera
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER recordatorio_sin_borrado BEFORE DELETE ON recordatorio
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 2. Recetas: emitida = inmutable (solo anulación, una vez); líneas congeladas.
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS receta_numero_seq START 1;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE receta_numero_seq TO clinico_app;--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.receta_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.estado <> 'BORRADOR' THEN
      RAISE EXCEPTION 'No se eliminan recetas emitidas' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.estado = 'ANULADA' THEN
    RAISE EXCEPTION 'La receta % está anulada', OLD.id USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.estado = 'EMITIDA' THEN
    -- Solo se permite pasar a ANULADA sin tocar el contenido emitido.
    IF NEW.estado <> 'ANULADA'
       OR NEW.numero IS DISTINCT FROM OLD.numero
       OR NEW.paciente_id <> OLD.paciente_id
       OR NEW.atencion_id IS DISTINCT FROM OLD.atencion_id
       OR NEW.profesional_id <> OLD.profesional_id
       OR NEW.indicaciones_generales IS DISTINCT FROM OLD.indicaciones_generales
       OR NEW.alergias_confirmadas IS DISTINCT FROM OLD.alergias_confirmadas
       OR NEW.emitida_en IS DISTINCT FROM OLD.emitida_en
       OR NEW.colegiatura IS DISTINCT FROM OLD.colegiatura
       OR NEW.nombre_profesional IS DISTINCT FROM OLD.nombre_profesional
       OR NEW.sello_hash IS DISTINCT FROM OLD.sello_hash
       OR NEW.anulada_en IS NULL OR NEW.motivo_anulacion IS NULL THEN
      RAISE EXCEPTION 'La receta % está emitida y es inmutable; solo puede anularse con motivo', OLD.id
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint

CREATE TRIGGER receta_inmutable BEFORE UPDATE OR DELETE ON receta
  FOR EACH ROW EXECUTE FUNCTION receta_proteger();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.receta_linea_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_estado estado_receta;
BEGIN
  SELECT estado INTO v_estado FROM receta
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.receta_id ELSE NEW.receta_id END;
  IF v_estado <> 'BORRADOR' OR (TG_OP = 'UPDATE' AND OLD.receta_id <> NEW.receta_id) THEN
    RAISE EXCEPTION 'Las líneas de una receta emitida son inmutables'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;--> statement-breakpoint

CREATE TRIGGER receta_linea_inmutable BEFORE INSERT OR UPDATE OR DELETE ON receta_linea
  FOR EACH ROW EXECUTE FUNCTION receta_linea_proteger();--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 3. Estudios, documentos, consentimientos y plantillas: sin borrado.
-- ---------------------------------------------------------------------------
CREATE TRIGGER estudio_sin_borrado BEFORE DELETE ON estudio
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER consentimiento_sin_borrado BEFORE DELETE ON consentimiento
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER plantilla_documento_sin_borrado BEFORE DELETE ON plantilla_documento
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint

-- Documento emitido: solo admite su anulación (una vez, con motivo).
CREATE OR REPLACE FUNCTION public.documento_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'No se eliminan documentos emitidos' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.anulado_en IS NOT NULL
     OR NEW.titulo <> OLD.titulo OR NEW.cuerpo <> OLD.cuerpo OR NEW.sello_hash <> OLD.sello_hash
     OR NEW.paciente_id <> OLD.paciente_id OR NEW.tipo <> OLD.tipo
     OR NEW.emitido_en <> OLD.emitido_en OR NEW.emitido_por <> OLD.emitido_por
     OR NEW.anulado_en IS NULL OR NEW.motivo_anulacion IS NULL THEN
    RAISE EXCEPTION 'El documento % es inmutable; solo puede anularse con motivo', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint

CREATE TRIGGER documento_inmutable BEFORE UPDATE OR DELETE ON documento
  FOR EACH ROW EXECUTE FUNCTION documento_proteger();--> statement-breakpoint

-- Plantilla: el texto no se edita (se crea una versión nueva); solo se activa o desactiva.
CREATE OR REPLACE FUNCTION public.plantilla_documento_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.titulo <> OLD.titulo OR NEW.cuerpo <> OLD.cuerpo OR NEW.version <> OLD.version
     OR NEW.tipo <> OLD.tipo OR NEW.nombre <> OLD.nombre THEN
    RAISE EXCEPTION 'Las plantillas no se editan: cree una versión nueva'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint

CREATE TRIGGER plantilla_documento_inmutable BEFORE UPDATE ON plantilla_documento
  FOR EACH ROW EXECUTE FUNCTION plantilla_documento_proteger();--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
  cita, lista_espera, recordatorio, medicamento, receta, receta_linea, receta_plantilla,
  estudio, plantilla_documento, documento, consentimiento
  TO clinico_app;
