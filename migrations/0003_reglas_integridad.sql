-- Reglas de integridad que la base de datos hace cumplir aunque la aplicación falle.

-- ---------------------------------------------------------------------------
-- 1. Rol de la aplicación con privilegios mínimos.
--    La contraseña la fija scripts/migrate.ts desde APP_DB_PASSWORD (nunca en SQL).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinico_app') THEN
    CREATE ROLE clinico_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;--> statement-breakpoint

GRANT USAGE ON SCHEMA public TO clinico_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO clinico_app;--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO clinico_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO clinico_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO clinico_app;--> statement-breakpoint

-- Solo inserción y lectura en auditoría y versiones; sin borrado de historias.
REVOKE UPDATE, DELETE, TRUNCATE ON auditoria, version_clinica FROM clinico_app;--> statement-breakpoint
REVOKE DELETE, TRUNCATE ON paciente, adjunto, antecedente FROM clinico_app;--> statement-breakpoint
-- Atención: DELETE solo para descartar borradores (el disparador lo impide si está firmada).
REVOKE TRUNCATE ON atencion FROM clinico_app;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 2. Auditoría encadenada por hash.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auditoria_hash(
  p_anterior text, p_secuencia bigint, p_fecha timestamptz, p_usuario uuid, p_accion text,
  p_entidad text, p_entidad_id text, p_paciente uuid, p_resultado text, p_origen text, p_detalle jsonb
) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(public.digest(concat_ws('|',
    p_anterior, p_secuencia::text,
    to_char(p_fecha AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
    coalesce(p_usuario::text, ''), p_accion, coalesce(p_entidad, ''), coalesce(p_entidad_id, ''),
    coalesce(p_paciente::text, ''), p_resultado, coalesce(p_origen, ''), coalesce(p_detalle::text, '')
  ), 'sha256'), 'hex')
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.auditoria_antes_insertar() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_ultima auditoria%ROWTYPE;
BEGIN
  -- Serializa las inserciones para que la cadena sea lineal.
  PERFORM pg_advisory_xact_lock(hashtext('auditoria_cadena'));
  SELECT * INTO v_ultima FROM auditoria ORDER BY secuencia DESC LIMIT 1;
  NEW.secuencia := coalesce(v_ultima.secuencia, 0) + 1;
  NEW.fecha := clock_timestamp();
  NEW.hash_anterior := coalesce(v_ultima.hash, repeat('0', 64));
  NEW.hash := auditoria_hash(NEW.hash_anterior, NEW.secuencia, NEW.fecha, NEW.usuario_id, NEW.accion,
    NEW.entidad, NEW.entidad_id, NEW.paciente_id, NEW.resultado, NEW.origen, NEW.detalle);
  RETURN NEW;
END
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.prohibir_modificacion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La tabla % no admite % (registro protegido)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;--> statement-breakpoint

CREATE TRIGGER auditoria_cadena BEFORE INSERT ON auditoria
  FOR EACH ROW EXECUTE FUNCTION auditoria_antes_insertar();--> statement-breakpoint
CREATE TRIGGER auditoria_inmutable BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER auditoria_sin_truncate BEFORE TRUNCATE ON auditoria
  FOR EACH STATEMENT EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint

-- Devuelve la primera secuencia alterada (NULL si la cadena está íntegra).
CREATE OR REPLACE FUNCTION public.auditoria_verificar()
RETURNS TABLE (total bigint, primera_alterada bigint)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  r auditoria%ROWTYPE;
  v_anterior text := repeat('0', 64);
  v_esperada bigint := 1;
  v_total bigint := 0;
BEGIN
  FOR r IN SELECT * FROM auditoria ORDER BY secuencia LOOP
    v_total := v_total + 1;
    IF r.secuencia <> v_esperada OR r.hash_anterior <> v_anterior OR r.hash <> auditoria_hash(
         r.hash_anterior, r.secuencia, r.fecha, r.usuario_id, r.accion, r.entidad, r.entidad_id,
         r.paciente_id, r.resultado, r.origen, r.detalle) THEN
      total := v_total; primera_alterada := r.secuencia; RETURN NEXT; RETURN;
    END IF;
    v_anterior := r.hash;
    v_esperada := v_esperada + 1;
  END LOOP;
  total := v_total; primera_alterada := NULL; RETURN NEXT;
END
$$;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 3. Versiones clínicas: solo inserción.
-- ---------------------------------------------------------------------------
CREATE TRIGGER version_clinica_inmutable BEFORE UPDATE OR DELETE ON version_clinica
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER version_clinica_sin_truncate BEFORE TRUNCATE ON version_clinica
  FOR EACH STATEMENT EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 4. Atención firmada inmutable; sus diagnósticos también.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.atencion_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Solo se descarta un borrador; una atención firmada nunca se elimina.
  IF TG_OP = 'DELETE' THEN
    IF OLD.estado = 'FIRMADA' THEN
      RAISE EXCEPTION 'No se eliminan atenciones firmadas' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.estado = 'FIRMADA' THEN
    RAISE EXCEPTION 'La atención % está firmada y es inmutable; registre una corrección', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint

CREATE TRIGGER atencion_inmutable BEFORE UPDATE OR DELETE ON atencion
  FOR EACH ROW EXECUTE FUNCTION atencion_proteger();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.diagnostico_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_estado estado_atencion;
BEGIN
  SELECT estado INTO v_estado FROM atencion
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.atencion_id ELSE NEW.atencion_id END;
  IF v_estado = 'FIRMADA' OR (TG_OP = 'UPDATE' AND OLD.atencion_id <> NEW.atencion_id) THEN
    RAISE EXCEPTION 'Los diagnósticos de una atención firmada son inmutables'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;--> statement-breakpoint

CREATE TRIGGER diagnostico_inmutable BEFORE INSERT OR UPDATE OR DELETE ON diagnostico
  FOR EACH ROW EXECUTE FUNCTION diagnostico_proteger();--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 5. Sin borrado de historias: pacientes, antecedentes y adjuntos (retiro lógico).
-- ---------------------------------------------------------------------------
CREATE TRIGGER paciente_sin_borrado BEFORE DELETE ON paciente
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER antecedente_sin_borrado BEFORE DELETE ON antecedente
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER adjunto_sin_borrado BEFORE DELETE ON adjunto
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint

-- Un adjunto solo admite cambios para su retiro lógico (una sola vez).
CREATE OR REPLACE FUNCTION public.adjunto_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.retirado_en IS NOT NULL
     OR NEW.sha256 <> OLD.sha256 OR NEW.clave_objeto <> OLD.clave_objeto
     OR NEW.paciente_id <> OLD.paciente_id OR NEW.tamano <> OLD.tamano OR NEW.mime <> OLD.mime THEN
    RAISE EXCEPTION 'El adjunto % no admite esa modificación', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint

CREATE TRIGGER adjunto_inmutable BEFORE UPDATE ON adjunto
  FOR EACH ROW EXECUTE FUNCTION adjunto_proteger();--> statement-breakpoint

-- Secuencia para números de historia automáticos.
CREATE SEQUENCE IF NOT EXISTS paciente_nhc_seq START 1;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE paciente_nhc_seq TO clinico_app;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS paciente_provisional_seq START 1;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE paciente_provisional_seq TO clinico_app;
