-- Corrige las funciones de verificación de totales (0008): PL/pgSQL no admite
-- NEW.cobro_id cuando el disparador se ejecuta sobre la tabla cobro. Se lee el
-- identificador desde to_jsonb(NEW), válido para ambas tablas.

CREATE OR REPLACE FUNCTION public.cobro_total_verificar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := CASE WHEN TG_TABLE_NAME = 'cobro' THEN NEW.id
                    ELSE (to_jsonb(NEW) ->> 'cobro_id')::uuid END;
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

CREATE OR REPLACE FUNCTION public.presupuesto_total_verificar() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := CASE WHEN TG_TABLE_NAME = 'presupuesto' THEN NEW.id
                    ELSE (to_jsonb(NEW) ->> 'presupuesto_id')::uuid END;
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
$$;
