-- Reglas de integridad de la Fase 3 (gestión económica). Migración escrita a mano.
-- Principios: nada se borra; el saldo nunca se guarda (se calcula); no se puede
-- pagar más que el total; las líneas no cambian tras crear el cobro.

CREATE SEQUENCE IF NOT EXISTS cobro_numero_seq START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS presupuesto_numero_seq START 1;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE cobro_numero_seq, presupuesto_numero_seq TO clinico_app;--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 1. Tarifas: sin vigencias solapadas por acto y pagador (particular = NULL).
-- ---------------------------------------------------------------------------
ALTER TABLE tarifa ADD CONSTRAINT tarifa_sin_solape EXCLUDE USING gist (
  acto_id WITH =,
  (coalesce(aseguradora_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
  daterange(vigente_desde, vigente_hasta, '[]') WITH &&
);--> statement-breakpoint
CREATE TRIGGER tarifa_sin_borrado BEFORE DELETE ON tarifa
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER aseguradora_sin_borrado BEFORE DELETE ON aseguradora
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER acto_sin_borrado BEFORE DELETE ON acto
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint

-- Una tarifa usada no cambia de importe ni de inicio: se cierra (vigente_hasta) y se crea otra.
CREATE OR REPLACE FUNCTION public.tarifa_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.importe <> OLD.importe OR NEW.vigente_desde <> OLD.vigente_desde
     OR NEW.acto_id <> OLD.acto_id OR NEW.aseguradora_id IS DISTINCT FROM OLD.aseguradora_id THEN
    RAISE EXCEPTION 'Las tarifas no se editan: cierre la vigencia y cree una nueva'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER tarifa_inmutable BEFORE UPDATE ON tarifa
  FOR EACH ROW EXECUTE FUNCTION tarifa_proteger();--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 2. Cobros: sin borrado; solo se anulan (sin pagos válidos); líneas congeladas.
-- ---------------------------------------------------------------------------
CREATE TRIGGER cobro_sin_borrado BEFORE DELETE ON cobro
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER cobro_linea_sin_cambios BEFORE UPDATE OR DELETE ON cobro_linea
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cobro_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado = 'ANULADO' THEN
    RAISE EXCEPTION 'El cobro % está anulado', OLD.numero USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.numero <> OLD.numero OR NEW.paciente_id <> OLD.paciente_id OR NEW.total <> OLD.total
     OR NEW.pagador <> OLD.pagador OR NEW.aseguradora_id IS DISTINCT FROM OLD.aseguradora_id
     OR NEW.fecha <> OLD.fecha OR NEW.creado_por <> OLD.creado_por
     OR NEW.atencion_id IS DISTINCT FROM OLD.atencion_id OR NEW.cita_id IS DISTINCT FROM OLD.cita_id THEN
    RAISE EXCEPTION 'El cobro % no admite esa modificación: anúlelo y cree otro', OLD.numero
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.estado = 'ANULADO' THEN
    IF NEW.anulado_en IS NULL OR NEW.motivo_anulacion IS NULL THEN
      RAISE EXCEPTION 'La anulación exige fecha y motivo' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM pago WHERE cobro_id = OLD.id AND anulado_en IS NULL) THEN
      RAISE EXCEPTION 'El cobro % tiene pagos vigentes: anúlelos antes', OLD.numero
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER cobro_inmutable BEFORE UPDATE ON cobro
  FOR EACH ROW EXECUTE FUNCTION cobro_proteger();--> statement-breakpoint

-- Las líneas solo se insertan mientras el cobro no tiene pagos.
CREATE OR REPLACE FUNCTION public.cobro_linea_insertar() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM pago WHERE cobro_id = NEW.cobro_id)
     OR EXISTS (SELECT 1 FROM cobro WHERE id = NEW.cobro_id AND estado <> 'VIGENTE') THEN
    RAISE EXCEPTION 'No se agregan líneas a un cobro con pagos o anulado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER cobro_linea_al_insertar BEFORE INSERT ON cobro_linea
  FOR EACH ROW EXECUTE FUNCTION cobro_linea_insertar();--> statement-breakpoint

-- Al confirmar la transacción, el total debe ser la suma de las líneas.
CREATE OR REPLACE FUNCTION public.cobro_total_verificar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := CASE WHEN TG_TABLE_NAME = 'cobro' THEN NEW.id ELSE NEW.cobro_id END;
  v_total integer;
  v_suma integer;
BEGIN
  SELECT total INTO v_total FROM cobro WHERE id = v_id;
  SELECT coalesce(sum(importe), 0) INTO v_suma FROM cobro_linea WHERE cobro_id = v_id;
  IF v_total <> v_suma THEN
    RAISE EXCEPTION 'El total del cobro (%) no coincide con la suma de sus líneas (%)', v_total, v_suma
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER cobro_total_cuadra AFTER INSERT ON cobro
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cobro_total_verificar();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER cobro_linea_total_cuadra AFTER INSERT ON cobro_linea
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cobro_total_verificar();--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 3. Pagos: solo inserción; nunca más que el saldo; anulación única con motivo.
-- ---------------------------------------------------------------------------
CREATE TRIGGER pago_sin_borrado BEFORE DELETE ON pago
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.pago_insertar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_total integer;
  v_estado estado_cobro;
  v_pagado integer;
BEGIN
  -- Bloquea el cobro: dos pagos simultáneos no pueden superar el total.
  SELECT total, estado INTO v_total, v_estado FROM cobro WHERE id = NEW.cobro_id FOR UPDATE;
  IF v_estado <> 'VIGENTE' THEN
    RAISE EXCEPTION 'No se registran pagos en un cobro anulado' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(importe), 0) INTO v_pagado FROM pago
    WHERE cobro_id = NEW.cobro_id AND anulado_en IS NULL;
  IF v_pagado + NEW.importe > v_total THEN
    RAISE EXCEPTION 'El pago supera el saldo pendiente (saldo: %)', v_total - v_pagado
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER pago_al_insertar BEFORE INSERT ON pago
  FOR EACH ROW EXECUTE FUNCTION pago_insertar();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.anulacion_unica() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  a jsonb := to_jsonb(OLD) - 'anulado_en' - 'anulado_por' - 'motivo_anulacion';
  b jsonb := to_jsonb(NEW) - 'anulado_en' - 'anulado_por' - 'motivo_anulacion';
BEGIN
  IF OLD.anulado_en IS NOT NULL OR a <> b OR NEW.anulado_en IS NULL OR NEW.motivo_anulacion IS NULL THEN
    RAISE EXCEPTION 'El registro % de % solo admite su anulación (una vez, con motivo)', OLD.id, TG_TABLE_NAME
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER pago_inmutable BEFORE UPDATE ON pago
  FOR EACH ROW EXECUTE FUNCTION anulacion_unica();--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 4. Comprobantes externos: sin borrado; solo anulación.
-- ---------------------------------------------------------------------------
CREATE TRIGGER comprobante_sin_borrado BEFORE DELETE ON comprobante_externo
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER comprobante_inmutable BEFORE UPDATE ON comprobante_externo
  FOR EACH ROW EXECUTE FUNCTION anulacion_unica();--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 5. Presupuestos: sin borrado; líneas congeladas; total = suma de líneas.
-- ---------------------------------------------------------------------------
CREATE TRIGGER presupuesto_sin_borrado BEFORE DELETE ON presupuesto
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint
CREATE TRIGGER presupuesto_linea_sin_cambios BEFORE UPDATE OR DELETE ON presupuesto_linea
  FOR EACH ROW EXECUTE FUNCTION prohibir_modificacion();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.presupuesto_proteger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado <> 'VIGENTE' THEN
    RAISE EXCEPTION 'El presupuesto % ya no está vigente', OLD.numero
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.numero <> OLD.numero OR NEW.paciente_id <> OLD.paciente_id OR NEW.total <> OLD.total
     OR NEW.fecha <> OLD.fecha OR NEW.vigente_hasta <> OLD.vigente_hasta
     OR NEW.pagador <> OLD.pagador OR NEW.aseguradora_id IS DISTINCT FROM OLD.aseguradora_id THEN
    RAISE EXCEPTION 'El presupuesto % no se modifica: anúlelo y cree otro', OLD.numero
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER presupuesto_inmutable BEFORE UPDATE ON presupuesto
  FOR EACH ROW EXECUTE FUNCTION presupuesto_proteger();--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.presupuesto_total_verificar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := CASE WHEN TG_TABLE_NAME = 'presupuesto' THEN NEW.id ELSE NEW.presupuesto_id END;
  v_total integer;
  v_suma integer;
BEGIN
  SELECT total INTO v_total FROM presupuesto WHERE id = v_id;
  SELECT coalesce(sum(importe), 0) INTO v_suma FROM presupuesto_linea WHERE presupuesto_id = v_id;
  IF v_total <> v_suma THEN
    RAISE EXCEPTION 'El total del presupuesto (%) no coincide con sus líneas (%)', v_total, v_suma
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER presupuesto_total_cuadra AFTER INSERT ON presupuesto
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION presupuesto_total_verificar();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER presupuesto_linea_total_cuadra AFTER INSERT ON presupuesto_linea
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION presupuesto_total_verificar();--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- 6. Saldo calculado (nunca almacenado).
-- ---------------------------------------------------------------------------
CREATE VIEW cobro_saldo AS
  SELECT c.id AS cobro_id,
         c.total,
         coalesce(sum(p.importe) FILTER (WHERE p.anulado_en IS NULL), 0)::integer AS pagado,
         (c.total - coalesce(sum(p.importe) FILTER (WHERE p.anulado_en IS NULL), 0))::integer AS saldo
  FROM cobro c
  LEFT JOIN pago p ON p.cobro_id = c.id
  GROUP BY c.id, c.total;--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
  aseguradora, acto, tarifa, cobro, cobro_linea, pago, comprobante_externo,
  presupuesto, presupuesto_linea
  TO clinico_app;--> statement-breakpoint
GRANT SELECT ON cobro_saldo TO clinico_app;
