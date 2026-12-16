import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Insignia, Tarjeta } from "@/components/ui/basicos";
import { Confirmar } from "@/components/ui/confirmar";
import { EnlacePdf } from "@/components/ui/enlace-pdf";
import { AvisoFormulario } from "@/components/ui/formulario";
import { IconoVolver } from "@/components/ui/iconos";
import { fechaCorta, soles } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ErrorNoEncontrado, puede } from "@/server/contexto";
import { obtenerPresupuesto } from "@/server/datos/caja";
import {
  accionAceptarPresupuesto,
  accionAnularPresupuesto,
  accionRechazarPresupuesto,
} from "../../acciones";

export const metadata: Metadata = { title: "Presupuesto" };

const ESTADO = {
  VIGENTE: ["Vigente", "neutro"],
  ACEPTADO: ["Aceptado", "exito"],
  RECHAZADO: ["Rechazado", "peligro"],
  ANULADO: ["Anulado", "peligro"],
} as const;

export default async function PresupuestoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ creado?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await exigirContexto();
  const p = await obtenerPresupuesto(ctx, id).catch((e) => {
    if (e instanceof ErrorNoEncontrado) notFound();
    throw e;
  });
  const vigente = p.estado === "VIGENTE" && !p.vencido;
  return (
    <>
      <Link
        href="/caja?tab=presupuestos"
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> Caja
      </Link>
      <header className="mb-3 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Presupuesto N.° {String(p.numero).padStart(6, "0")}
          </h1>
          {p.vencido ? (
            <Insignia tono="aviso">Vencido</Insignia>
          ) : (
            <Insignia tono={ESTADO[p.estado][1]}>{ESTADO[p.estado][0]}</Insignia>
          )}
        </div>
        <p className="text-texto-suave">
          <Link
            href={`/pacientes/${p.pacienteId}?tab=cuenta`}
            className="inline-flex min-h-tactil items-center font-medium text-primario underline-offset-4 hover:underline"
          >
            {p.paciente}
          </Link>{" "}
          · {fechaCorta(p.fecha)} · válido hasta {fechaCorta(p.vigenteHasta)}
          {p.aseguradora ? ` · ${p.aseguradora}` : ""}
        </p>
      </header>
      {sp.creado ? <AvisoFormulario mensaje="Presupuesto registrado." /> : null}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Tarjeta titulo="Detalle">
          <ul className="flex flex-col divide-y divide-borde">
            {p.lineas.map((l) => (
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
          <p className="mt-3 border-t border-borde pt-3 text-right text-xl font-semibold tabular-nums">
            Total: {soles(p.total)}
          </p>
          {p.notas ? <p className="mt-2 text-sm text-texto-suave">{p.notas}</p> : null}
          {p.motivoCambio ? (
            <p className="mt-2 text-sm text-texto-suave">Motivo: {p.motivoCambio}</p>
          ) : null}
        </Tarjeta>
        <aside className="flex min-w-0 flex-col gap-3">
          <EnlacePdf tipo="presupuesto" id={p.id} variante="primario" />
          {p.cobroId ? (
            <Link
              href={`/caja/cobros/${p.cobroId}`}
              className="inline-flex min-h-tactil items-center font-medium text-primario underline"
            >
              Ver el cobro generado
            </Link>
          ) : null}
          {vigente && puede(ctx, "caja.cobrar") ? (
            <>
              <Confirmar
                textoBoton="Aceptar y generar cobro"
                titulo="Aceptar presupuesto"
                descripcion="Se creará un cobro con las mismas líneas e importes."
                textoConfirmar="Generar cobro"
                accion={accionAceptarPresupuesto}
                campos={{ id: p.id }}
                pedirMotivo={false}
                variante="primario"
              />
              <Confirmar
                textoBoton="Rechazado por el paciente"
                titulo="Registrar rechazo"
                descripcion="El presupuesto queda como rechazado."
                textoConfirmar="Registrar"
                accion={accionRechazarPresupuesto}
                campos={{ id: p.id }}
              />
            </>
          ) : null}
          {p.estado === "VIGENTE" && puede(ctx, "caja.anular") ? (
            <Confirmar
              textoBoton="Anular"
              titulo="Anular presupuesto"
              descripcion="El presupuesto queda anulado (no se borra)."
              textoConfirmar="Anular"
              accion={accionAnularPresupuesto}
              campos={{ id: p.id }}
            />
          ) : null}
        </aside>
      </div>
    </>
  );
}
