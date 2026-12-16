import type { Metadata } from "next";
import Link from "next/link";
import { EncabezadoPagina, EstadoVacio, Insignia, Tarjeta } from "@/components/ui/basicos";
import { EnlaceBoton } from "@/components/ui/boton";
import { TablaResponsive } from "@/components/ui/tabla-responsive";
import { esFechaIso, fechaLarga } from "@/lib/agenda-fechas";
import { fechaCorta, hoyISO, soles } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir, puede } from "@/server/contexto";
import {
  cajaDelDia,
  ETIQUETA_MEDIO,
  listarCobros,
  listarPresupuestos,
  type CobroResumen,
  type MedioPago,
} from "@/server/datos/caja";

export const metadata: Metadata = { title: "Caja" };

const PESTANAS = [
  ["dia", "Caja del día"],
  ["pendientes", "Pendientes"],
  ["cobros", "Cobros"],
  ["presupuestos", "Presupuestos"],
] as const;
type Pestana = (typeof PESTANAS)[number][0];

function EstadoCobro({ c }: { c: CobroResumen }) {
  if (c.estado === "ANULADO") return <Insignia tono="peligro">Anulado</Insignia>;
  return c.saldo === 0 ? (
    <Insignia tono="exito">Pagado</Insignia>
  ) : (
    <Insignia tono="aviso">Saldo {soles(c.saldo)}</Insignia>
  );
}

function TablaCobros({ cobros, titulo }: { cobros: CobroResumen[]; titulo: string }) {
  if (!cobros.length) return <EstadoVacio>Sin cobros.</EstadoVacio>;
  return (
    <TablaResponsive<CobroResumen>
      titulo={titulo}
      filas={cobros}
      claveFila={(c) => c.id}
      columnas={[
        {
          clave: "numero",
          titulo: "Cobro",
          principal: true,
          celda: (c) => (
            <Link
              href={`/caja/cobros/${c.id}`}
              className="inline-flex min-h-tactil items-center font-semibold text-primario underline-offset-4 hover:underline"
            >
              N.° {String(c.numero).padStart(6, "0")} · {c.paciente}
            </Link>
          ),
        },
        { clave: "fecha", titulo: "Fecha", celda: (c) => fechaCorta(c.fecha) },
        { clave: "pagador", titulo: "Paga", celda: (c) => c.aseguradora ?? "Particular" },
        {
          clave: "total",
          titulo: "Total",
          alinear: "der",
          celda: (c) => <span className="tabular-nums">{soles(c.total)}</span>,
        },
        { clave: "estado", titulo: "Estado", celda: (c) => <EstadoCobro c={c} /> },
        { clave: "comp", titulo: "Comprobante", celda: (c) => (c.comprobantes ? "Sí" : "—") },
      ]}
    />
  );
}

export default async function CajaPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; fecha?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await exigirContexto();
  await exigir(ctx, "caja.leer", { accion: "CAJA_LEER" });
  const pestana: Pestana = PESTANAS.some(([k]) => k === sp.tab) ? (sp.tab as Pestana) : "dia";
  const dia = sp.fecha && esFechaIso(sp.fecha) && sp.fecha <= hoyISO() ? sp.fecha : hoyISO();
  const cobrar = puede(ctx, "caja.cobrar");

  return (
    <>
      <EncabezadoPagina
        titulo="Caja"
        descripcion="Cobros, pagos, presupuestos y saldos en soles (PEN). El sistema no emite comprobantes SUNAT."
        acciones={
          <>
            {cobrar ? (
              <EnlaceBoton href="/caja/cobros/nuevo" data-testid="nuevo-cobro">
                Nuevo cobro
              </EnlaceBoton>
            ) : null}
            {cobrar ? (
              <EnlaceBoton href="/caja/presupuestos/nuevo" variante="secundario">
                Presupuesto
              </EnlaceBoton>
            ) : null}
            {puede(ctx, "reportes.leer") ? (
              <EnlaceBoton href="/caja/reportes" variante="secundario">
                Reportes
              </EnlaceBoton>
            ) : null}
          </>
        }
      />
      <nav
        aria-label="Secciones de la caja"
        className="-mx-4 mb-4 overflow-x-auto px-4 md:mx-0 md:px-0"
      >
        <ul className="flex min-w-max gap-1 border-b border-borde">
          {PESTANAS.map(([k, t]) => (
            <li key={k}>
              <Link
                href={`/caja?tab=${k}`}
                aria-current={pestana === k ? "page" : undefined}
                className={`inline-flex min-h-tactil items-center border-b-2 px-3 font-medium ${
                  pestana === k
                    ? "border-primario text-primario"
                    : "border-transparent text-texto-suave hover:text-texto"
                }`}
              >
                {t}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {pestana === "dia" ? <CajaDia dia={dia} /> : null}
      {pestana === "pendientes" ? <Pendientes /> : null}
      {pestana === "cobros" ? <Cobros /> : null}
      {pestana === "presupuestos" ? <Presupuestos /> : null}
    </>
  );
}

async function CajaDia({ dia }: { dia: string }) {
  const ctx = await exigirContexto();
  const caja = await cajaDelDia(ctx, dia);
  const cobros = await listarCobros(ctx, { desde: dia, hasta: dia });
  return (
    <div className="flex flex-col gap-4">
      <form action="/caja" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="dia" />
        <div className="flex flex-col gap-1">
          <label htmlFor="caja-fecha" className="text-sm font-medium">
            Día
          </label>
          <input
            id="caja-fecha"
            type="date"
            name="fecha"
            defaultValue={dia}
            max={hoyISO()}
            className="min-h-tactil rounded-lg border border-borde-control bg-superficie px-3"
          />
        </div>
        <button
          type="submit"
          className="inline-flex min-h-tactil items-center rounded-lg border border-borde-control px-4 font-medium"
        >
          Ver
        </button>
      </form>
      <Tarjeta titulo={`Arqueo · ${fechaLarga(dia)}`}>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="arqueo">
          {(Object.keys(ETIQUETA_MEDIO) as MedioPago[]).map((m) => (
            <div key={m} className="rounded-lg bg-fondo p-2">
              <dt className="text-sm text-texto-suave">{ETIQUETA_MEDIO[m]}</dt>
              <dd className="font-semibold tabular-nums">{soles(caja.porMedio[m])}</dd>
            </div>
          ))}
          <div className="rounded-lg bg-primario-suave p-2">
            <dt className="text-sm text-texto-suave">Total cobrado</dt>
            <dd className="text-lg font-semibold tabular-nums" data-testid="total-dia">
              {soles(caja.total)}
            </dd>
          </div>
        </dl>
      </Tarjeta>
      <Tarjeta titulo={`Pagos del día (${caja.pagos.length})`}>
        {caja.pagos.length ? (
          <ul className="flex flex-col gap-2">
            {caja.pagos.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-borde p-2"
              >
                <span className={`min-w-0 ${p.anuladoEn ? "text-texto-suave line-through" : ""}`}>
                  <Link
                    href={`/caja/cobros/${p.cobroId}`}
                    className="inline-flex min-h-tactil items-center font-medium text-primario"
                  >
                    N.° {String(p.numero).padStart(6, "0")} · {p.paciente}
                  </Link>
                  <span className="block text-sm text-texto-suave">
                    {ETIQUETA_MEDIO[p.medio]}
                    {p.referencia ? ` · ${p.referencia}` : ""} · {p.registradoPor}
                  </span>
                </span>
                <span className="font-semibold tabular-nums">{soles(p.importe)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <EstadoVacio>Sin pagos este día.</EstadoVacio>
        )}
      </Tarjeta>
      <section aria-label="Cobros del día">
        <h2 className="mb-2 text-lg font-semibold">Cobros del día ({cobros.length})</h2>
        <TablaCobros cobros={cobros} titulo="Cobros del día" />
      </section>
    </div>
  );
}

async function Pendientes() {
  const ctx = await exigirContexto();
  const cobros = await listarCobros(ctx, { soloPendientes: true });
  const total = cobros.reduce((a, c) => a + c.saldo, 0);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-lg">
        Saldo pendiente total: <span className="font-semibold tabular-nums">{soles(total)}</span> en{" "}
        {cobros.length} cobro
        {cobros.length === 1 ? "" : "s"}
      </p>
      <TablaCobros cobros={cobros} titulo="Cobros con saldo pendiente" />
    </div>
  );
}

async function Cobros() {
  const ctx = await exigirContexto();
  const cobros = await listarCobros(ctx, { limite: 200 });
  return <TablaCobros cobros={cobros} titulo="Últimos cobros" />;
}

async function Presupuestos() {
  const ctx = await exigirContexto();
  const lista = await listarPresupuestos(ctx);
  if (!lista.length) return <EstadoVacio>Sin presupuestos.</EstadoVacio>;
  return (
    <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
      {lista.map((p) => (
        <li key={p.id} className="rounded-xl border border-borde bg-superficie p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href={`/caja/presupuestos/${p.id}`}
              className="inline-flex min-h-tactil items-center font-semibold text-primario"
            >
              N.° {String(p.numero).padStart(6, "0")} · {p.paciente}
            </Link>
            <Insignia
              tono={
                p.vencido
                  ? "aviso"
                  : p.estado === "ACEPTADO"
                    ? "exito"
                    : p.estado === "VIGENTE"
                      ? "neutro"
                      : "peligro"
              }
            >
              {p.vencido ? "Vencido" : p.estado.charAt(0) + p.estado.slice(1).toLowerCase()}
            </Insignia>
          </div>
          <p className="text-sm text-texto-suave">
            {fechaCorta(p.fecha)} · hasta {fechaCorta(p.vigenteHasta)} ·{" "}
            <span className="tabular-nums">{soles(p.total)}</span>
          </p>
        </li>
      ))}
    </ul>
  );
}
