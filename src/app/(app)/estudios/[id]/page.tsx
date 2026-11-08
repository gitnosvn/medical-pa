import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Insignia, Tarjeta } from "@/components/ui/basicos";
import { Confirmar } from "@/components/ui/confirmar";
import { EnlacePdf } from "@/components/ui/enlace-pdf";
import { IconoVolver } from "@/components/ui/iconos";
import { fechaCorta, fechaHora } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ErrorNoEncontrado, puede } from "@/server/contexto";
import {
  ETIQUETA_ESTADO_ESTUDIO,
  ETIQUETA_TIPO_ESTUDIO,
  obtenerEstudio,
} from "@/server/datos/estudios";
import { SubirAdjunto, VerAdjunto } from "../../pacientes/[id]/cliente";
import { accionAnularEstudio } from "../acciones";
import { FormResultado } from "../formularios";

export const metadata: Metadata = { title: "Estudio" };

export default async function EstudioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirContexto();
  const e = await obtenerEstudio(ctx, id).catch((x) => {
    if (x instanceof ErrorNoEncontrado) notFound();
    throw x;
  });
  const anulado = e.estado === "ANULADO";
  return (
    <>
      <Link
        href={`/pacientes/${e.pacienteId}?tab=estudios`}
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> {e.paciente}
      </Link>
      <header className="mb-4 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{e.descripcion}</h1>
          <Insignia tono={e.estado === "RESULTADO" ? "exito" : anulado ? "peligro" : "aviso"}>
            {ETIQUETA_ESTADO_ESTUDIO[e.estado]}
          </Insignia>
        </div>
        <p className="text-texto-suave">
          {ETIQUETA_TIPO_ESTUDIO[e.tipo]} · solicitado {fechaHora(e.fechaSolicitud)} por{" "}
          {e.profesional}
        </p>
      </header>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <Tarjeta titulo="Solicitud">
            <dl className="grid gap-2">
              <div>
                <dt className="text-sm text-texto-suave">Indicación</dt>
                <dd className="break-words whitespace-pre-wrap">{e.indicacion ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-sm text-texto-suave">Realizar en</dt>
                <dd>{e.responsable ?? "—"}</dd>
              </div>
              {anulado ? (
                <div>
                  <dt className="text-sm text-texto-suave">Motivo de anulación</dt>
                  <dd>{e.motivoAnulacion}</dd>
                </div>
              ) : null}
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <EnlacePdf tipo="estudio" id={e.id}>
                Imprimir orden
              </EnlacePdf>
              {e.estado === "SOLICITADO" && puede(ctx, "estudio.solicitar") ? (
                <Confirmar
                  textoBoton="Anular"
                  titulo="Anular estudio"
                  descripcion="El estudio queda anulado (no se borra)."
                  textoConfirmar="Anular"
                  accion={accionAnularEstudio}
                  campos={{ id: e.id }}
                />
              ) : null}
            </div>
          </Tarjeta>
          {!anulado && puede(ctx, "estudio.resultado") ? (
            <Tarjeta
              titulo={e.estado === "RESULTADO" ? "Resultado (editar)" : "Registrar resultado"}
            >
              <FormResultado
                id={e.id}
                fecha={e.fechaResultado}
                informe={e.informe}
                responsable={e.responsable}
              />
            </Tarjeta>
          ) : e.informe ? (
            <Tarjeta titulo="Resultado">
              <p className="text-sm text-texto-suave">
                {e.fechaResultado ? fechaCorta(e.fechaResultado) : ""}
              </p>
              <p className="whitespace-pre-wrap">{e.informe}</p>
            </Tarjeta>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Tarjeta titulo={`Archivos (${e.archivos.length})`}>
            {e.archivos.length ? (
              <ul className="mb-4 flex flex-col gap-2">
                {e.archivos.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-words">
                      {a.descripcion ?? a.nombreOriginal}
                      <span className="block text-sm text-texto-suave">
                        {fechaHora(a.creadoEn)}
                      </span>
                    </span>
                    <VerAdjunto id={a.id} nombre={a.descripcion ?? a.nombreOriginal} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-4 text-texto-suave">Sin archivos. Puedes subir varios.</p>
            )}
            {!anulado && puede(ctx, "adjunto.subir") ? (
              <SubirAdjunto
                pacienteId={e.pacienteId}
                estudioId={e.id}
                puedeClinico
                textoBoton="Subir archivo del resultado"
              />
            ) : null}
          </Tarjeta>
        </div>
      </div>
    </>
  );
}
