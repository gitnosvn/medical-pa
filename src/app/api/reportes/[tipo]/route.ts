import { conContexto, json } from "@/server/auth/api";
import { esFechaIso } from "@/lib/agenda-fechas";
import { hoyISO } from "@/lib/formato";
import {
  aCsv,
  reporteComprobantes,
  reporteIngresos,
  reportePorActo,
  reportePorCobrar,
  soles2,
} from "@/server/datos/reportes";

export const dynamic = "force-dynamic";

/** Exportación CSV de los reportes económicos (permiso reportes.leer; auditada). */
export async function GET(req: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  return conContexto(req, async (ctx) => {
    const u = new URL(req.url).searchParams;
    const hoy = hoyISO();
    const desde = esFechaIso(u.get("desde") ?? "") ? u.get("desde")! : hoy;
    const hasta = esFechaIso(u.get("hasta") ?? "") ? u.get("hasta")! : hoy;
    let csv: string;
    if (tipo === "ingresos") {
      const f = await reporteIngresos(ctx, desde, hasta);
      csv = aCsv(
        ["fecha", "efectivo", "tarjeta", "yape_plin", "transferencia", "otro", "total", "pagos"],
        f.map((x) => [
          x.fecha,
          soles2(x.efectivo),
          soles2(x.tarjeta),
          soles2(x.yapePlin),
          soles2(x.transferencia),
          soles2(x.otro),
          soles2(x.total),
          x.pagos,
        ]),
      );
    } else if (tipo === "por-acto") {
      const f = await reportePorActo(ctx, desde, hasta);
      csv = aCsv(
        ["codigo", "concepto", "cantidad", "importe"],
        f.map((x) => [x.codigo, x.concepto, x.cantidad, soles2(x.importe)]),
      );
    } else if (tipo === "por-cobrar") {
      const f = await reportePorCobrar(ctx, hasta);
      csv = aCsv(
        ["deudor", "tipo", "nhc", "cobros", "saldo", "0_30", "31_60", "61_90", "mas_90"],
        f.map((x) => [
          x.deudor,
          x.tipo,
          x.nhc,
          x.cobros,
          soles2(x.saldo),
          soles2(x.d0_30),
          soles2(x.d31_60),
          soles2(x.d61_90),
          soles2(x.d90),
        ]),
      );
    } else if (tipo === "comprobantes") {
      const f = await reporteComprobantes(ctx, desde, hasta);
      csv = aCsv(
        ["fecha_emision", "tipo", "serie", "numero", "importe", "cobro", "paciente", "anulado"],
        f.map((x) => [
          x.fechaEmision,
          x.tipo,
          x.serie,
          x.numero,
          soles2(x.importe),
          x.cobro,
          x.paciente,
          x.anulado ? "si" : "no",
        ]),
      );
    } else {
      return json({ error: "No encontrado" }, 404);
    }
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="reporte-${tipo}-${desde}-${hasta}.csv"`,
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  });
}
