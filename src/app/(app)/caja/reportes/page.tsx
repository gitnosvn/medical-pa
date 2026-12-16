import type { Metadata } from "next";
import Link from "next/link";
import { EncabezadoPagina, EstadoVacio, Insignia, Tarjeta } from "@/components/ui/basicos";
import { clasesBoton } from "@/components/ui/boton";
import { TablaResponsive } from "@/components/ui/tabla-responsive";
import { esFechaIso } from "@/lib/agenda-fechas";
import { fechaCorta, hoyISO, soles } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import { ETIQUETA_COMPROBANTE, type TipoComprobante } from "@/server/datos/caja";
import {
  reporteComprobantes,
  reporteIngresos,
  reportePorActo,
  reportePorCobrar,
  resumenPeriodo,
  type FilaActo,
  type FilaComprobante,
  type FilaIngreso,
  type FilaPorCobrar,
} from "@/server/datos/reportes";

export const metadata: Metadata = { title: "Reportes" };

const sol = (n: number) => <span className="tabular-nums">{soles(n)}</span>;

export default async function ReportesPage({
  searchParams,
}: {
  searchParams: Promise<{ desde?: string; hasta?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await exigirContexto();
  await exigir(ctx, "reportes.leer", { accion: "REPORTE" });
  const hoy = hoyISO();
  const hasta = sp.hasta && esFechaIso(sp.hasta) ? sp.hasta : hoy;
  const desde =
    sp.desde && esFechaIso(sp.desde) && sp.desde <= hasta ? sp.desde : `${hasta.slice(0, 8)}01`;
  const [resumen, ingresos, porActo, porCobrar, comprobantes] = await Promise.all([
    resumenPeriodo(ctx, desde, hasta),
    reporteIngresos(ctx, desde, hasta),
    reportePorActo(ctx, desde, hasta),
    reportePorCobrar(ctx, hasta),
    reporteComprobantes(ctx, desde, hasta),
  ]);
  const q = `desde=${desde}&hasta=${hasta}`;
  const csv = (tipo: string) => (
    <a href={`/api/reportes/${tipo}?${q}`} className={clasesBoton("fantasma", "text-sm")} download>
      CSV
    </a>
  );
  const totalIngresos = ingresos.reduce((a, f) => a + f.total, 0);

  return (
    <>
      <Link
        href="/caja"
        className="mb-2 inline-flex min-h-tactil items-center font-medium text-primario"
      >
        ← Caja
      </Link>
      <EncabezadoPagina
        titulo="Reportes"
        descripcion={`Del ${fechaCorta(desde)} al ${fechaCorta(hasta)}. Calculados desde los registros.`}
      />
      <form action="/caja/reportes" className="mb-4 flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="rep-desde" className="text-sm font-medium">
            Desde
          </label>
          <input
            id="rep-desde"
            type="date"
            name="desde"
            defaultValue={desde}
            className="min-h-tactil rounded-lg border border-borde-control bg-superficie px-3"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="rep-hasta" className="text-sm font-medium">
            Hasta
          </label>
          <input
            id="rep-hasta"
            type="date"
            name="hasta"
            defaultValue={hasta}
            className="min-h-tactil rounded-lg border border-borde-control bg-superficie px-3"
          />
        </div>
        <button type="submit" className={clasesBoton("secundario")}>
          Ver
        </button>
      </form>

      <dl className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="resumen-periodo">
        {[
          ["Facturado", resumen.facturado],
          ["Cobrado", resumen.cobrado],
          ["Pendiente", resumen.pendiente],
        ].map(([t, v]) => (
          <div key={t as string} className="rounded-xl border border-borde bg-superficie p-3">
            <dt className="text-sm text-texto-suave">{t}</dt>
            <dd className="text-xl font-semibold">{sol(v as number)}</dd>
          </div>
        ))}
        <div className="rounded-xl border border-borde bg-superficie p-3">
          <dt className="text-sm text-texto-suave">Cobros</dt>
          <dd className="text-xl font-semibold">
            {resumen.cobros}
            {resumen.anulados ? (
              <span className="text-sm font-normal text-texto-suave">
                {" "}
                (+{resumen.anulados} anulados)
              </span>
            ) : null}
          </dd>
        </div>
      </dl>

      <div className="flex flex-col gap-4">
        <Tarjeta titulo={`Ingresos por día · ${soles(totalIngresos)}`} acciones={csv("ingresos")}>
          {ingresos.length ? (
            <TablaResponsive<FilaIngreso>
              titulo="Ingresos por día"
              filas={ingresos}
              claveFila={(f) => f.fecha}
              columnas={[
                {
                  clave: "fecha",
                  titulo: "Día",
                  principal: true,
                  celda: (f) => fechaCorta(f.fecha),
                },
                { clave: "ef", titulo: "Efectivo", alinear: "der", celda: (f) => sol(f.efectivo) },
                { clave: "ta", titulo: "Tarjeta", alinear: "der", celda: (f) => sol(f.tarjeta) },
                { clave: "yp", titulo: "Yape/Plin", alinear: "der", celda: (f) => sol(f.yapePlin) },
                {
                  clave: "tr",
                  titulo: "Transf.",
                  alinear: "der",
                  celda: (f) => sol(f.transferencia),
                },
                { clave: "ot", titulo: "Otro", alinear: "der", celda: (f) => sol(f.otro) },
                {
                  clave: "to",
                  titulo: "Total",
                  alinear: "der",
                  celda: (f) => <strong>{sol(f.total)}</strong>,
                },
              ]}
            />
          ) : (
            <EstadoVacio>Sin ingresos en el período.</EstadoVacio>
          )}
        </Tarjeta>

        <Tarjeta titulo={`Cuentas por cobrar al ${fechaCorta(hasta)}`} acciones={csv("por-cobrar")}>
          {porCobrar.length ? (
            <TablaResponsive<FilaPorCobrar>
              titulo="Cuentas por cobrar"
              filas={porCobrar}
              claveFila={(f) => `${f.tipo}-${f.deudor}-${f.nhc}`}
              columnas={[
                {
                  clave: "deudor",
                  titulo: "Deudor",
                  principal: true,
                  celda: (f) => (
                    <span>
                      {f.deudor}{" "}
                      {f.tipo === "ASEGURADORA" ? <Insignia>Aseguradora</Insignia> : null}
                    </span>
                  ),
                },
                {
                  clave: "saldo",
                  titulo: "Saldo",
                  alinear: "der",
                  celda: (f) => <strong>{sol(f.saldo)}</strong>,
                },
                { clave: "a", titulo: "0–30 días", alinear: "der", celda: (f) => sol(f.d0_30) },
                { clave: "b", titulo: "31–60", alinear: "der", celda: (f) => sol(f.d31_60) },
                { clave: "c", titulo: "61–90", alinear: "der", celda: (f) => sol(f.d61_90) },
                { clave: "d", titulo: "> 90", alinear: "der", celda: (f) => sol(f.d90) },
              ]}
            />
          ) : (
            <EstadoVacio>No hay saldos pendientes.</EstadoVacio>
          )}
        </Tarjeta>

        <Tarjeta titulo="Facturación por acto" acciones={csv("por-acto")}>
          {porActo.length ? (
            <TablaResponsive<FilaActo>
              titulo="Facturación por acto"
              filas={porActo}
              claveFila={(f) => `${f.codigo}-${f.concepto}`}
              columnas={[
                { clave: "c", titulo: "Acto", principal: true, celda: (f) => f.concepto },
                { clave: "n", titulo: "Cantidad", alinear: "der", celda: (f) => f.cantidad },
                { clave: "i", titulo: "Importe", alinear: "der", celda: (f) => sol(f.importe) },
              ]}
            />
          ) : (
            <EstadoVacio>Sin cobros en el período.</EstadoVacio>
          )}
        </Tarjeta>

        <Tarjeta
          titulo="Comprobantes registrados (para conciliar con SUNAT)"
          acciones={csv("comprobantes")}
        >
          {comprobantes.length ? (
            <TablaResponsive<FilaComprobante>
              titulo="Comprobantes registrados"
              filas={comprobantes}
              claveFila={(f) => `${f.tipo}-${f.serie}-${f.numero}`}
              columnas={[
                {
                  clave: "n",
                  titulo: "Comprobante",
                  principal: true,
                  celda: (f) => (
                    <span className={f.anulado ? "line-through" : ""}>
                      {ETIQUETA_COMPROBANTE[f.tipo as TipoComprobante]} {f.serie}-{f.numero}
                    </span>
                  ),
                },
                { clave: "f", titulo: "Fecha", celda: (f) => fechaCorta(f.fechaEmision) },
                { clave: "p", titulo: "Paciente", celda: (f) => f.paciente },
                { clave: "i", titulo: "Importe", alinear: "der", celda: (f) => sol(f.importe) },
              ]}
            />
          ) : (
            <EstadoVacio>Sin comprobantes en el período.</EstadoVacio>
          )}
        </Tarjeta>
      </div>
    </>
  );
}
