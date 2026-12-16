/**
 * Reportes económicos. Todos se calculan desde los registros (cobros, líneas,
 * pagos válidos y comprobantes): no hay totales almacenados que puedan desfasarse.
 */
import { sql } from "drizzle-orm";
import { auditarCtx, exigir, type Contexto } from "../contexto";

async function exigirReportes(ctx: Contexto, tipo: string) {
  await exigir(ctx, "reportes.leer", { accion: "REPORTE", detalle: { tipo } });
}

export interface FilaIngreso {
  fecha: string;
  efectivo: number;
  tarjeta: number;
  yapePlin: number;
  transferencia: number;
  otro: number;
  total: number;
  pagos: number;
}

/** Ingresos (pagos válidos) por día y medio de pago. */
export async function reporteIngresos(
  ctx: Contexto,
  desde: string,
  hasta: string,
): Promise<FilaIngreso[]> {
  await exigirReportes(ctx, "ingresos");
  const filas = await ctx.db.execute<{
    fecha: string;
    efectivo: number;
    tarjeta: number;
    yape_plin: number;
    transferencia: number;
    otro: number;
    total: number;
    pagos: number;
  }>(sql`
    SELECT p.fecha::text AS fecha,
      coalesce(sum(p.importe) FILTER (WHERE p.medio = 'EFECTIVO'), 0)::int AS efectivo,
      coalesce(sum(p.importe) FILTER (WHERE p.medio = 'TARJETA'), 0)::int AS tarjeta,
      coalesce(sum(p.importe) FILTER (WHERE p.medio = 'YAPE_PLIN'), 0)::int AS yape_plin,
      coalesce(sum(p.importe) FILTER (WHERE p.medio = 'TRANSFERENCIA'), 0)::int AS transferencia,
      coalesce(sum(p.importe) FILTER (WHERE p.medio = 'OTRO'), 0)::int AS otro,
      sum(p.importe)::int AS total,
      count(*)::int AS pagos
    FROM pago p
    WHERE p.anulado_en IS NULL AND p.fecha BETWEEN ${desde}::date AND ${hasta}::date
    GROUP BY p.fecha ORDER BY p.fecha`);
  await auditarCtx(ctx, { accion: "REPORTE", detalle: { tipo: "ingresos", desde, hasta } });
  return filas.map((f) => ({
    fecha: f.fecha,
    efectivo: Number(f.efectivo),
    tarjeta: Number(f.tarjeta),
    yapePlin: Number(f.yape_plin),
    transferencia: Number(f.transferencia),
    otro: Number(f.otro),
    total: Number(f.total),
    pagos: Number(f.pagos),
  }));
}

export interface FilaPorCobrar {
  deudor: string;
  tipo: "PACIENTE" | "ASEGURADORA";
  nhc: string | null;
  cobros: number;
  saldo: number;
  d0_30: number;
  d31_60: number;
  d61_90: number;
  d90: number;
}

/** Cuentas por cobrar con antigüedad (días desde la fecha del cobro). */
export async function reportePorCobrar(ctx: Contexto, alDia: string): Promise<FilaPorCobrar[]> {
  await exigirReportes(ctx, "por_cobrar");
  const filas = await ctx.db.execute<{
    deudor: string;
    tipo: "PACIENTE" | "ASEGURADORA";
    nhc: string | null;
    cobros: number;
    saldo: number;
    d0_30: number;
    d31_60: number;
    d61_90: number;
    d90: number;
  }>(sql`
    WITH pendientes AS (
      SELECT c.*, s.saldo, (${alDia}::date - c.fecha) AS dias
      FROM cobro c JOIN cobro_saldo s ON s.cobro_id = c.id
      WHERE c.estado = 'VIGENTE' AND s.saldo > 0 AND c.fecha <= ${alDia}::date
    )
    SELECT
      CASE WHEN p.pagador = 'ASEGURADORA' THEN a.nombre
           ELSE pa.apellido1 || coalesce(' ' || pa.apellido2, '') || ', ' || pa.nombres END AS deudor,
      p.pagador AS tipo,
      CASE WHEN p.pagador = 'PACIENTE' THEN pa.nhc END AS nhc,
      count(*)::int AS cobros,
      sum(p.saldo)::int AS saldo,
      coalesce(sum(p.saldo) FILTER (WHERE p.dias <= 30), 0)::int AS d0_30,
      coalesce(sum(p.saldo) FILTER (WHERE p.dias BETWEEN 31 AND 60), 0)::int AS d31_60,
      coalesce(sum(p.saldo) FILTER (WHERE p.dias BETWEEN 61 AND 90), 0)::int AS d61_90,
      coalesce(sum(p.saldo) FILTER (WHERE p.dias > 90), 0)::int AS d90
    FROM pendientes p
    JOIN paciente pa ON pa.id = p.paciente_id
    LEFT JOIN aseguradora a ON a.id = p.aseguradora_id
    GROUP BY 1, 2, 3
    ORDER BY saldo DESC`);
  await auditarCtx(ctx, { accion: "REPORTE", detalle: { tipo: "por_cobrar", alDia } });
  return filas.map((f) => ({
    deudor: f.deudor,
    tipo: f.tipo,
    nhc: f.nhc,
    cobros: Number(f.cobros),
    saldo: Number(f.saldo),
    d0_30: Number(f.d0_30),
    d31_60: Number(f.d31_60),
    d61_90: Number(f.d61_90),
    d90: Number(f.d90),
  }));
}

export interface FilaActo {
  concepto: string;
  codigo: string | null;
  cantidad: number;
  importe: number;
}

/** Facturación (cobros vigentes) por acto o concepto. */
export async function reportePorActo(
  ctx: Contexto,
  desde: string,
  hasta: string,
): Promise<FilaActo[]> {
  await exigirReportes(ctx, "por_acto");
  const filas = await ctx.db.execute<{
    concepto: string;
    codigo: string | null;
    cantidad: number;
    importe: number;
  }>(sql`
    SELECT coalesce(a.nombre, l.concepto) AS concepto, a.codigo,
           sum(l.cantidad)::int AS cantidad, sum(l.importe)::int AS importe
    FROM cobro_linea l
    JOIN cobro c ON c.id = l.cobro_id
    LEFT JOIN acto a ON a.id = l.acto_id
    WHERE c.estado = 'VIGENTE' AND c.fecha BETWEEN ${desde}::date AND ${hasta}::date
    GROUP BY 1, 2 ORDER BY importe DESC`);
  await auditarCtx(ctx, { accion: "REPORTE", detalle: { tipo: "por_acto", desde, hasta } });
  return filas.map((f) => ({
    concepto: f.concepto,
    codigo: f.codigo,
    cantidad: Number(f.cantidad),
    importe: Number(f.importe),
  }));
}

export interface FilaComprobante {
  fechaEmision: string;
  tipo: string;
  serie: string;
  numero: string;
  importe: number;
  cobro: number;
  paciente: string;
  anulado: boolean;
}

/** Comprobantes externos registrados (para conciliar con SUNAT). */
export async function reporteComprobantes(
  ctx: Contexto,
  desde: string,
  hasta: string,
): Promise<FilaComprobante[]> {
  await exigirReportes(ctx, "comprobantes");
  const filas = await ctx.db.execute<{
    fecha_emision: string;
    tipo: string;
    serie: string;
    numero: string;
    importe: number;
    cobro: number;
    paciente: string;
    anulado: boolean;
  }>(sql`
    SELECT k.fecha_emision::text AS fecha_emision, k.tipo, k.serie, k.numero, k.importe,
           c.numero AS cobro,
           pa.apellido1 || coalesce(' ' || pa.apellido2, '') || ', ' || pa.nombres AS paciente,
           (k.anulado_en IS NOT NULL) AS anulado
    FROM comprobante_externo k
    JOIN cobro c ON c.id = k.cobro_id
    JOIN paciente pa ON pa.id = c.paciente_id
    WHERE k.fecha_emision BETWEEN ${desde}::date AND ${hasta}::date
    ORDER BY k.fecha_emision, k.tipo, k.serie, k.numero::bigint`);
  await auditarCtx(ctx, { accion: "REPORTE", detalle: { tipo: "comprobantes", desde, hasta } });
  return filas.map((f) => ({
    fechaEmision: f.fecha_emision,
    tipo: f.tipo,
    serie: f.serie,
    numero: f.numero,
    importe: Number(f.importe),
    cobro: Number(f.cobro),
    paciente: f.paciente,
    anulado: f.anulado,
  }));
}

/** Resumen del período: facturado, cobrado y pendiente (cuadre). */
export async function resumenPeriodo(ctx: Contexto, desde: string, hasta: string) {
  await exigirReportes(ctx, "resumen");
  const [r] = await ctx.db.execute<{
    facturado: number;
    cobrado: number;
    pendiente: number;
    cobros: number;
    anulados: number;
  }>(sql`
    SELECT
      coalesce(sum(c.total) FILTER (WHERE c.estado = 'VIGENTE'), 0)::int AS facturado,
      coalesce(sum(s.pagado) FILTER (WHERE c.estado = 'VIGENTE'), 0)::int AS cobrado,
      coalesce(sum(s.saldo) FILTER (WHERE c.estado = 'VIGENTE'), 0)::int AS pendiente,
      count(*) FILTER (WHERE c.estado = 'VIGENTE')::int AS cobros,
      count(*) FILTER (WHERE c.estado = 'ANULADO')::int AS anulados
    FROM cobro c JOIN cobro_saldo s ON s.cobro_id = c.id
    WHERE c.fecha BETWEEN ${desde}::date AND ${hasta}::date`);
  return {
    facturado: Number(r?.facturado ?? 0),
    cobrado: Number(r?.cobrado ?? 0),
    pendiente: Number(r?.pendiente ?? 0),
    cobros: Number(r?.cobros ?? 0),
    anulados: Number(r?.anulados ?? 0),
  };
}

/** CSV (separador «;», importes en soles con punto decimal, UTF-8 con BOM para Excel). */
export function aCsv(cabecera: string[], filas: (string | number | boolean | null)[][]): string {
  const celda = (v: string | number | boolean | null) => {
    const s = v === null ? "" : String(v);
    // Evita fórmulas al abrir en hojas de cálculo (inyección CSV).
    const seguro = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[;"\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
  };
  return "﻿" + [cabecera, ...filas].map((f) => f.map(celda).join(";")).join("\r\n") + "\r\n";
}

export const soles2 = (centimos: number) => (centimos / 100).toFixed(2);
