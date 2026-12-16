import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Insignia, Tarjeta } from "@/components/ui/basicos";
import { Confirmar } from "@/components/ui/confirmar";
import { EnlacePdf } from "@/components/ui/enlace-pdf";
import { AvisoFormulario } from "@/components/ui/formulario";
import { IconoVolver } from "@/components/ui/iconos";
import { fechaCorta, fechaHora, soles } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ErrorNoEncontrado, puede } from "@/server/contexto";
import { obtenerConfiguracion } from "@/server/datos/administracion";
import { ETIQUETA_COMPROBANTE, ETIQUETA_MEDIO, obtenerCobro } from "@/server/datos/caja";
import { accionAnularCobro, accionAnularComprobante, accionAnularPago } from "../../acciones";
import { FormComprobante, FormPago } from "../../formularios";

export const metadata: Metadata = { title: "Cobro" };

export default async function CobroPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ creado?: string; pago?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await exigirContexto();
  const c = await obtenerCobro(ctx, id).catch((e) => {
    if (e instanceof ErrorNoEncontrado) notFound();
    throw e;
  });
  const conf = await obtenerConfiguracion(ctx.db);
  const cobrar = puede(ctx, "caja.cobrar") && c.estado === "VIGENTE";
  const anular = puede(ctx, "caja.anular");
  const pagosVigentes = c.pagos.filter((p) => !p.anuladoEn);

  return (
    <>
      <Link
        href="/caja"
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> Caja
      </Link>
      <header className="mb-3 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Cobro N.° {String(c.numero).padStart(6, "0")}
          </h1>
          {c.estado === "ANULADO" ? (
            <Insignia tono="peligro">Anulado</Insignia>
          ) : c.saldo === 0 ? (
            <Insignia tono="exito">Pagado</Insignia>
          ) : (
            <Insignia tono="aviso">Saldo pendiente</Insignia>
          )}
        </div>
        <p className="text-texto-suave">
          <Link
            href={`/pacientes/${c.pacienteId}?tab=cuenta`}
            className="inline-flex min-h-tactil items-center font-medium text-primario underline-offset-4 hover:underline"
          >
            {c.paciente}
          </Link>{" "}
          · {c.nhc} · {fechaCorta(c.fecha)} ·{" "}
          {c.pagador === "ASEGURADORA" ? `Aseguradora: ${c.aseguradora}` : "Particular"}
        </p>
      </header>
      {sp.creado ? <AvisoFormulario mensaje="Cobro registrado." /> : null}
      {sp.pago === "error" ? (
        <div className="mt-2">
          <AvisoFormulario error="El cobro se guardó, pero el pago no se pudo registrar (¿supera el total?). Regístralo abajo." />
        </div>
      ) : null}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Tarjeta titulo="Detalle">
            <ul className="flex flex-col divide-y divide-borde" aria-label="Líneas del cobro">
              {c.lineas.map((l) => (
                <li key={l.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <span className="min-w-0 break-words">
                    {l.concepto}
                    <span className="block text-sm text-texto-suave">
                      {l.cantidad} × {soles(l.precioUnitario)}
                      {l.descuento ? ` − ${soles(l.descuento)}` : ""}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">{soles(l.importe)}</span>
                </li>
              ))}
            </ul>
            <dl
              className="mt-3 grid grid-cols-3 gap-2 border-t border-borde pt-3 text-center"
              data-testid="totales-cobro"
            >
              <div>
                <dt className="text-sm text-texto-suave">Total</dt>
                <dd className="text-lg font-semibold tabular-nums">{soles(c.total)}</dd>
              </div>
              <div>
                <dt className="text-sm text-texto-suave">Pagado</dt>
                <dd className="text-lg font-semibold tabular-nums">{soles(c.pagado)}</dd>
              </div>
              <div>
                <dt className="text-sm text-texto-suave">Saldo</dt>
                <dd
                  className={`text-lg font-semibold tabular-nums ${c.saldo ? "text-aviso" : ""}`}
                  data-testid="saldo-cobro"
                >
                  {soles(c.saldo)}
                </dd>
              </div>
            </dl>
            {c.notas ? <p className="mt-3 text-sm text-texto-suave">{c.notas}</p> : null}
            {c.estado === "ANULADO" ? (
              <p className="mt-3 text-peligro">
                Anulado el {c.anuladoEn ? fechaHora(c.anuladoEn) : ""}: {c.motivoAnulacion}
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <EnlacePdf tipo="cobro" id={c.id}>
                Constancia (PDF)
              </EnlacePdf>
              {c.atencionId && puede(ctx, "clinico.leer") ? (
                <Link
                  href={`/atenciones/${c.atencionId}`}
                  className="inline-flex min-h-tactil items-center px-2 font-medium text-primario"
                >
                  Ver atención
                </Link>
              ) : null}
              {anular && c.estado === "VIGENTE" && !pagosVigentes.length ? (
                <Confirmar
                  textoBoton="Anular cobro"
                  titulo="Anular cobro"
                  descripcion="El cobro queda anulado (no se borra) y deja de sumar en saldos y reportes."
                  textoConfirmar="Anular cobro"
                  accion={accionAnularCobro}
                  campos={{ id: c.id }}
                />
              ) : null}
            </div>
          </Tarjeta>

          <Tarjeta titulo="Pagos">
            {c.pagos.length ? (
              <ul className="flex flex-col gap-2" aria-label="Pagos">
                {c.pagos.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-borde p-2"
                  >
                    <span
                      className={`min-w-0 ${p.anuladoEn ? "text-texto-suave line-through" : ""}`}
                    >
                      <span className="font-medium tabular-nums">{soles(p.importe)}</span> ·{" "}
                      {ETIQUETA_MEDIO[p.medio]}
                      {p.referencia ? ` · ${p.referencia}` : ""}
                      <span className="block text-sm text-texto-suave">
                        {fechaCorta(p.fecha)} · {p.registradoPorNombre}
                        {p.anuladoEn ? ` · anulado: ${p.motivoAnulacion}` : ""}
                      </span>
                    </span>
                    {anular && !p.anuladoEn ? (
                      <Confirmar
                        textoBoton="Anular"
                        titulo="Anular pago"
                        descripcion={`Se anulará el pago de ${soles(p.importe)}. El saldo del cobro aumentará.`}
                        textoConfirmar="Anular pago"
                        accion={accionAnularPago}
                        campos={{ id: p.id, cobroId: c.id }}
                        claseBoton="text-sm"
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-texto-suave">Sin pagos.</p>
            )}
            {cobrar && c.saldo > 0 ? (
              <div className="mt-4 border-t border-borde pt-4">
                <h3 className="mb-2 font-semibold">Registrar pago</h3>
                <FormPago cobroId={c.id} saldo={c.saldo} />
              </div>
            ) : null}
          </Tarjeta>
        </div>

        <aside className="flex min-w-0 flex-col gap-4">
          <Tarjeta titulo="Comprobante (SUNAT)">
            <p className="mb-3 text-sm text-texto-suave">
              El sistema no emite comprobantes. Registra aquí el comprobante emitido en SUNAT para
              vincularlo.
            </p>
            {c.comprobantes.length ? (
              <ul className="mb-3 flex flex-col gap-2" aria-label="Comprobantes">
                {c.comprobantes.map((k) => (
                  <li key={k.id} className="rounded-lg border border-borde p-2">
                    <p className={k.anuladoEn ? "text-texto-suave line-through" : "font-medium"}>
                      {ETIQUETA_COMPROBANTE[k.tipo]} {k.serie}-{k.numero}
                    </p>
                    <p className="text-sm text-texto-suave">
                      {fechaCorta(k.fechaEmision)} · {soles(k.importe)}
                      {k.anuladoEn ? ` · anulado: ${k.motivoAnulacion}` : ""}
                    </p>
                    {anular && !k.anuladoEn ? (
                      <div className="mt-1">
                        <Confirmar
                          textoBoton="Anular registro"
                          titulo="Anular comprobante"
                          descripcion="Solo anula el registro en este sistema; la anulación en SUNAT se hace allí."
                          textoConfirmar="Anular"
                          accion={accionAnularComprobante}
                          campos={{ id: k.id, cobroId: c.id }}
                          claseBoton="text-sm"
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {cobrar ? (
              <FormComprobante
                cobroId={c.id}
                total={c.total}
                tipoDefecto={conf?.comprobanteTipoDefecto ?? "RECIBO_HONORARIOS_ELECTRONICO"}
              />
            ) : null}
          </Tarjeta>
        </aside>
      </div>
    </>
  );
}
