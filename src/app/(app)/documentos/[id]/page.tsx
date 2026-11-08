import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AvisoFormulario } from "@/components/ui/formulario";
import { Insignia, Tarjeta } from "@/components/ui/basicos";
import { Confirmar } from "@/components/ui/confirmar";
import { EnlacePdf } from "@/components/ui/enlace-pdf";
import { IconoVolver } from "@/components/ui/iconos";
import { fechaHora } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ErrorNoEncontrado, puede } from "@/server/contexto";
import {
  consentimientoDeDocumento,
  ETIQUETA_TIPO_DOCUMENTO,
  obtenerDocumento,
  TIPOS_ADMINISTRATIVOS,
} from "@/server/datos/documentos";
import { SubirAdjunto } from "../../pacientes/[id]/cliente";
import { accionAnularDocumento, accionRevocarConsentimiento } from "../acciones";

export const metadata: Metadata = { title: "Documento" };

const ESTADO_CONS = {
  PENDIENTE_FIRMA: ["Pendiente de firma", "aviso"],
  FIRMADO: ["Firmado", "exito"],
  REVOCADO: ["Revocado", "peligro"],
} as const;

export default async function DocumentoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ emitido?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await exigirContexto();
  const d = await obtenerDocumento(ctx, id).catch((e) => {
    if (e instanceof ErrorNoEncontrado) notFound();
    throw e;
  });
  const cons = d.tipo === "CONSENTIMIENTO" ? await consentimientoDeDocumento(ctx, id) : null;
  const puedeAnular =
    !d.anuladoEn &&
    d.tipo !== "CONSENTIMIENTO" &&
    d.emitidoPor === ctx.usuario.id &&
    puede(
      ctx,
      TIPOS_ADMINISTRATIVOS.includes(d.tipo) ? "documento.administrativo" : "documento.emitir",
    );

  return (
    <>
      <Link
        href={
          d.atencionId ? `/atenciones/${d.atencionId}` : `/pacientes/${d.pacienteId}?tab=documentos`
        }
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> {d.atencionId ? "Atención" : d.paciente}
      </Link>
      <header className="mb-3 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{d.titulo}</h1>
          {d.anuladoEn ? <Insignia tono="peligro">Anulado</Insignia> : null}
          {cons ? (
            <Insignia tono={ESTADO_CONS[cons.estado][1]}>{ESTADO_CONS[cons.estado][0]}</Insignia>
          ) : null}
        </div>
        <p className="text-texto-suave">
          {ETIQUETA_TIPO_DOCUMENTO[d.tipo]} · {d.paciente} · {d.nhc} · {d.nombreProfesional} ·{" "}
          {fechaHora(d.emitidoEn)}
        </p>
      </header>
      {sp.emitido ? (
        <div className="mb-3">
          <AvisoFormulario
            mensaje={
              cons
                ? "Consentimiento generado. Imprímelo, haz que lo firmen y carga el escaneado."
                : "Documento emitido."
            }
          />
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Tarjeta>
          <p className="break-words whitespace-pre-wrap" data-testid="cuerpo-documento">
            {d.cuerpo}
          </p>
          <p className="mt-4 font-mono text-xs break-all text-texto-suave">
            Sello SHA-256: {d.selloHash}
          </p>
          {d.anuladoEn ? (
            <p className="mt-2 text-peligro">
              Anulado el {fechaHora(d.anuladoEn)}: {d.motivoAnulacion}
            </p>
          ) : null}
        </Tarjeta>
        <aside className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <EnlacePdf tipo="documento" id={d.id} variante="primario" />
            {puedeAnular ? (
              <Confirmar
                textoBoton="Anular"
                titulo="Anular documento"
                descripcion="El documento queda anulado (no se borra). El PDF mostrará la marca ANULADO."
                textoConfirmar="Anular"
                accion={accionAnularDocumento}
                campos={{ id: d.id }}
              />
            ) : null}
          </div>
          {cons ? (
            <Tarjeta titulo="Firma del consentimiento">
              <p className="mb-2">
                Firma: <span className="font-medium">{cons.firmante}</span>
                {cons.parentesco ? ` (${cons.parentesco})` : ""}
              </p>
              {cons.estado === "FIRMADO" && cons.firmadoEn ? (
                <p className="mb-3 text-sm text-texto-suave">
                  Firma registrada el {fechaHora(cons.firmadoEn)}.
                </p>
              ) : null}
              {cons.estado === "REVOCADO" ? (
                <p className="mb-3 text-sm text-peligro">
                  Revocado el {cons.revocadoEn ? fechaHora(cons.revocadoEn) : ""}:{" "}
                  {cons.motivoRevocacion}
                </p>
              ) : null}
              {cons.estado === "PENDIENTE_FIRMA" && puede(ctx, "consentimiento.registrar") ? (
                <SubirAdjunto
                  pacienteId={d.pacienteId}
                  consentimientoId={cons.id}
                  puedeClinico
                  etiqueta="Consentimiento firmado (foto o PDF)"
                  textoBoton="Cargar firmado"
                />
              ) : null}
              {cons.estado !== "REVOCADO" && puede(ctx, "consentimiento.registrar") ? (
                <div className="mt-3">
                  <Confirmar
                    textoBoton="Registrar revocación"
                    titulo="Revocar consentimiento"
                    descripcion="Registra que el paciente o su representante revoca el consentimiento."
                    textoConfirmar="Revocar"
                    accion={accionRevocarConsentimiento}
                    campos={{ id: cons.id, documentoId: d.id }}
                  />
                </div>
              ) : null}
            </Tarjeta>
          ) : null}
        </aside>
      </div>
    </>
  );
}
