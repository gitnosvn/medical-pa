import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertasPaciente } from "@/components/clinico/alertas";
import { Insignia, Tarjeta } from "@/components/ui/basicos";
import {
  PanelDocumentos,
  PanelEstudios,
  SeccionRecetaAtencion,
} from "@/components/clinico/paneles";
import { EnlaceBoton } from "@/components/ui/boton";
import { Confirmar } from "@/components/ui/confirmar";
import { EnlacePdf } from "@/components/ui/enlace-pdf";
import { IconoVolver } from "@/components/ui/iconos";
import { fechaCorta, fechaHora } from "@/lib/formato";
import { mostrarRegistro } from "@/lib/registro";
import { exigirContexto, leerCookie, nombreCookie } from "@/server/auth/sesion-next";
import { firmar, sha256 } from "@/server/cripto";
import { ErrorNoEncontrado, puede } from "@/server/contexto";
import {
  ETIQUETA_TIPO_DX,
  imc,
  obtenerAtencion,
  type ContenidoFirmado,
} from "@/server/datos/atenciones";
import {
  ETIQUETA_ANTECEDENTE,
  alertasPaciente,
  antecedentesPaciente,
} from "@/server/datos/pacientes";
import { SubirAdjunto } from "../../pacientes/[id]/cliente";
import { accionDescartar } from "../acciones";
import { EditorBorrador, FormCorreccion } from "./editor";

export const metadata: Metadata = { title: "Atención" };

export default async function AtencionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirContexto();
  const at = await obtenerAtencion(ctx, id).catch((e) => {
    if (e instanceof ErrorNoEncontrado) notFound();
    throw e;
  });
  const [alertas, antecedentes] = await Promise.all([
    alertasPaciente(ctx, at.pacienteId),
    antecedentesPaciente(ctx, at.pacienteId),
  ]);
  const autor = at.profesionalId === ctx.usuario.id;
  const editable = at.estado === "BORRADOR" && autor && puede(ctx, "clinico.escribir");
  const puedeFirmar = puede(ctx, "atencion.firmar") && !!ctx.usuario.colegiatura;
  // Clave del borrador sin conexión: derivada de la sesión actual (DEC-013).
  const token = (await leerCookie(nombreCookie())) ?? "";
  const claveLocal = firmar(`borrador:${sha256(token)}:${ctx.usuario.id}`);
  const panelAntecedentes = (
    <ul className="flex flex-col gap-1 text-sm">
      {antecedentes.length ? (
        antecedentes.map((a) => (
          <li key={a.id} className="break-words">
            <span className="font-semibold">{ETIQUETA_ANTECEDENTE[a.tipo]}:</span> {a.descripcion}
          </li>
        ))
      ) : (
        <li className="text-texto-suave">Sin antecedentes activos.</li>
      )}
    </ul>
  );

  return (
    <>
      <header className="mb-3 flex flex-col gap-2">
        <Link
          href={`/pacientes/${at.pacienteId}`}
          className="inline-flex min-h-tactil items-center gap-1 self-start font-medium text-primario"
        >
          <IconoVolver /> {at.pacienteNombre}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {at.contenido.tipo === "CONTROL" ? "Control" : "Consulta"} · {fechaHora(at.fechaHora)}
          </h1>
          {at.estado === "FIRMADA" ? (
            <Insignia tono="exito">
              Firmada{at.versiones.length > 1 ? ` · versión ${at.versiones[0]?.version}` : ""}
            </Insignia>
          ) : (
            <Insignia tono="aviso">Borrador</Insignia>
          )}
        </div>
        <p className="text-texto-suave">Profesional: {at.profesional}</p>
      </header>

      <AlertasPaciente alertas={alertas} />

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6">
        <div className="flex min-w-0 flex-col gap-6">
          {/* En iPhone y tableta vertical, antecedentes plegables encima del registro. */}
          <details className="rounded-xl border border-borde bg-superficie p-3 lg:hidden">
            <summary className="flex min-h-tactil cursor-pointer items-center font-semibold">
              Antecedentes ({antecedentes.length})
            </summary>
            <div className="pt-2">{panelAntecedentes}</div>
          </details>

          {editable ? (
            <>
              <EditorBorrador
                atencionId={at.id}
                contenido={at.contenido}
                diagnosticos={at.contenido.diagnosticos}
                puedeFirmar={puedeFirmar}
                claveLocal={claveLocal}
                receta={<SeccionRecetaAtencion pacienteId={at.pacienteId} atencionId={at.id} />}
              />
              <Tarjeta titulo="Adjuntar a esta atención">
                <SubirAdjunto pacienteId={at.pacienteId} atencionId={at.id} puedeClinico />
              </Tarjeta>
              <div>
                <Confirmar
                  textoBoton="Descartar borrador"
                  titulo="Descartar borrador"
                  descripcion="El borrador se eliminará. Las atenciones firmadas nunca se eliminan. La acción queda registrada."
                  textoConfirmar="Descartar"
                  accion={accionDescartar}
                  campos={{ id: at.id }}
                />
              </div>
            </>
          ) : (
            <>
              <VistaContenido c={at.contenido} />
              <section
                id="receta"
                aria-labelledby="receta-titulo"
                className="flex scroll-mt-32 flex-col gap-3 rounded-xl border border-borde bg-superficie p-4"
              >
                <h2 id="receta-titulo" className="text-lg font-semibold">
                  Receta
                </h2>
                <SeccionRecetaAtencion pacienteId={at.pacienteId} atencionId={at.id} />
              </section>
              {at.estado === "FIRMADA" ? (
                <Tarjeta titulo="Firma">
                  <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <dt className="text-sm text-texto-suave">Firmada</dt>
                      <dd>{at.firmadaEn ? fechaHora(at.firmadaEn) : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-sm text-texto-suave">Registro profesional</dt>
                      <dd>{mostrarRegistro(at.colegiaturaFirma)}</dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-sm text-texto-suave">Sello de integridad (SHA-256)</dt>
                      <dd className="font-mono text-sm break-all" data-testid="sello">
                        {at.firmaHash}
                      </dd>
                    </div>
                  </dl>
                </Tarjeta>
              ) : (
                <p className="text-texto-suave">Borrador de otro profesional: solo lectura.</p>
              )}
              {at.estado === "FIRMADA" && puedeFirmar ? (
                <FormCorreccion atencionId={at.id} contenido={at.contenido} />
              ) : null}
              {at.versiones.length > 1 ? (
                <Tarjeta titulo="Historial de versiones">
                  <ol className="flex flex-col gap-2">
                    {at.versiones.map((v) => (
                      <li key={v.version}>
                        <details className="rounded-lg border border-borde p-2">
                          <summary className="flex min-h-tactil cursor-pointer flex-wrap items-center gap-2">
                            <span className="font-semibold">Versión {v.version}</span>
                            <span className="text-sm text-texto-suave">
                              {fechaHora(v.fecha)} · {v.autor}
                            </span>
                          </summary>
                          <p className="mt-2 text-sm">
                            <span className="font-medium">Motivo:</span> {v.motivo}
                          </p>
                          <div className="mt-2">
                            <VistaContenido c={v.contenido} compacta />
                          </div>
                        </details>
                      </li>
                    ))}
                  </ol>
                </Tarjeta>
              ) : null}
            </>
          )}

          <section
            aria-label="Estudios, documentos y cobro de la atención"
            className="flex flex-col gap-4"
          >
            <div className="flex flex-wrap gap-2">
              <EnlacePdf tipo="atencion" id={at.id}>
                Imprimir atención
              </EnlacePdf>
              {puede(ctx, "agenda.gestionar") ? (
                <EnlaceBoton
                  variante="secundario"
                  href={`/agenda/nueva?paciente=${at.pacienteId}${at.contenido.proximaCita ? `&fecha=${at.contenido.proximaCita}` : ""}`}
                  data-testid="dar-proxima-cita"
                >
                  {at.contenido.proximaCita ? "Agendar próxima cita" : "Dar cita"}
                </EnlaceBoton>
              ) : null}
            </div>
            {puede(ctx, "caja.cobrar") ? (
              <div>
                <EnlaceBoton
                  variante="secundario"
                  href={`/caja/cobros/nuevo?paciente=${at.pacienteId}&atencion=${at.id}`}
                  data-testid="cobrar-atencion"
                >
                  Cobrar esta atención
                </EnlaceBoton>
              </div>
            ) : null}
            <PanelEstudios pacienteId={at.pacienteId} atencionId={at.id} />
            <PanelDocumentos pacienteId={at.pacienteId} atencionId={at.id} />
          </section>
        </div>

        <aside
          className="hidden min-w-0 flex-col gap-4 lg:flex"
          aria-label="Antecedentes del paciente"
        >
          <div className="sticky top-32 flex flex-col gap-4">
            <Tarjeta titulo="Antecedentes">{panelAntecedentes}</Tarjeta>
          </div>
        </aside>
      </div>
    </>
  );
}

function Bloque({ titulo, texto }: { titulo: string; texto: string | null | undefined }) {
  if (!texto) return null;
  return (
    <div>
      <h3 className="text-sm font-semibold tracking-wide text-texto-suave uppercase">{titulo}</h3>
      <p className="whitespace-pre-wrap break-words">{texto}</p>
    </div>
  );
}

function VistaContenido({ c, compacta }: { c: ContenidoFirmado; compacta?: boolean }) {
  const sv = c.signosVitales ?? {};
  const valorImc = imc(sv.peso, sv.talla);
  const signos = [
    sv.paSistolica && sv.paDiastolica ? `PA ${sv.paSistolica}/${sv.paDiastolica} mmHg` : null,
    sv.fc ? `FC ${sv.fc} lpm` : null,
    sv.fr ? `FR ${sv.fr} rpm` : null,
    sv.temperatura ? `T° ${sv.temperatura} °C` : null,
    sv.saturacion ? `SatO₂ ${sv.saturacion} %` : null,
    sv.peso ? `Peso ${sv.peso} kg` : null,
    sv.talla ? `Talla ${sv.talla} cm` : null,
    valorImc ? `IMC ${valorImc}` : null,
  ].filter(Boolean);
  const grupo = (titulo: string) => (
    <h3 className="border-b border-borde pb-1 font-semibold">{titulo}</h3>
  );
  const contenido = (
    <div className="flex flex-col gap-3">
      {grupo("Historia clínica y exploración")}
      <Bloque titulo="Motivo de consulta" texto={c.motivo} />
      <Bloque titulo="Tiempo de enfermedad" texto={c.tiempoEnfermedad} />
      <Bloque titulo="Relato / anamnesis" texto={c.anamnesis} />
      <Bloque titulo="Funciones biológicas" texto={c.funcionesBiologicas} />
      {signos.length ? <Bloque titulo="Signos vitales" texto={signos.join(" · ")} /> : null}
      <Bloque titulo="Examen físico" texto={c.examenFisico} />
      {grupo("Diagnóstico")}
      <div>
        <ol className="list-decimal pl-5">
          {c.diagnosticos.map((d, i) => (
            <li key={`${d.cie10}-${i}`}>
              <span className="font-mono font-semibold">{d.cie10}</span> {d.descripcion} (
              {ETIQUETA_TIPO_DX[d.tipo]})
            </li>
          ))}
        </ol>
      </div>
      {grupo("Tratamiento")}
      <Bloque titulo="Plan / tratamiento" texto={c.plan} />
      <Bloque titulo="Indicaciones" texto={c.indicaciones} />
      {c.proximaCita ? <Bloque titulo="Próxima cita" texto={fechaCorta(c.proximaCita)} /> : null}
    </div>
  );
  return compacta ? contenido : <Tarjeta titulo="Registro clínico">{contenido}</Tarjeta>;
}
