import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertasPaciente } from "@/components/clinico/alertas";
import { Insignia, Tarjeta } from "@/components/ui/basicos";
import { Confirmar } from "@/components/ui/confirmar";
import { EnlacePdf } from "@/components/ui/enlace-pdf";
import { IconoVolver } from "@/components/ui/iconos";
import { fechaHora } from "@/lib/formato";
import { mostrarRegistro } from "@/lib/registro";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ErrorNoEncontrado, puede } from "@/server/contexto";
import { alertasPaciente } from "@/server/datos/pacientes";
import { avisosAlergia, listarPlantillasReceta, obtenerReceta } from "@/server/datos/recetas";
import { accionAnularReceta, accionDescartarReceta } from "../acciones";
import { EditorReceta } from "./editor";

export const metadata: Metadata = { title: "Receta" };

const ESTADO = {
  BORRADOR: ["Borrador", "aviso"],
  EMITIDA: ["Emitida", "exito"],
  ANULADA: ["Anulada", "peligro"],
} as const;

export default async function RecetaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirContexto();
  const r = await obtenerReceta(ctx, id).catch((e) => {
    if (e instanceof ErrorNoEncontrado) notFound();
    throw e;
  });
  const autor = r.profesionalId === ctx.usuario.id && puede(ctx, "receta.emitir");
  const editable = r.estado === "BORRADOR" && autor;
  const [alertas, avisos, plantillas] = await Promise.all([
    alertasPaciente(ctx, r.pacienteId),
    avisosAlergia(ctx, id),
    editable ? listarPlantillasReceta(ctx) : Promise.resolve([]),
  ]);
  const [textoEstado, tono] = ESTADO[r.estado];

  return (
    <>
      <Link
        href={
          r.atencionId ? `/atenciones/${r.atencionId}` : `/pacientes/${r.pacienteId}?tab=recetas`
        }
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> {r.atencionId ? "Atención" : r.paciente}
      </Link>
      <header className="mb-3 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {r.numero ? `Receta N.° ${String(r.numero).padStart(6, "0")}` : "Receta"}
          </h1>
          <Insignia tono={tono}>{textoEstado}</Insignia>
        </div>
        <p className="text-texto-suave">
          {r.paciente} · {r.nhc} · {r.profesional}
          {r.emitidaEn ? ` · ${fechaHora(r.emitidaEn)}` : ""}
        </p>
      </header>
      <AlertasPaciente alertas={alertas} />

      {avisos.length && r.estado === "BORRADOR" ? (
        <div
          role="alert"
          className="mb-4 rounded-lg border-2 border-peligro bg-peligro-suave p-3"
          data-testid="aviso-alergia-receta"
        >
          <p className="font-semibold text-peligro">
            Posible alergia con medicamentos de esta receta
          </p>
          <ul className="list-disc pl-5">
            {avisos.map((a) => (
              <li key={`${a.orden}-${a.alergiaId}`}>
                {a.medicamento}: alergia a «{a.alergia}» ({a.motivo})
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {editable ? (
        <Tarjeta>
          <EditorReceta
            id={r.id}
            lineasIniciales={r.lineas.map(({ id: _i, orden: _o, ...l }) => l)}
            indicacionesIniciales={r.indicacionesGenerales ?? ""}
            plantillas={plantillas.map((p) => ({ id: p.id, nombre: p.nombre }))}
            puedeEmitir={!!ctx.usuario.colegiatura}
          />
          {!ctx.usuario.colegiatura ? (
            <p className="mt-3 text-sm text-peligro">
              Tu usuario no tiene colegiatura: no puedes emitir recetas.
            </p>
          ) : null}
          <div className="mt-4 border-t border-borde pt-4">
            <Confirmar
              textoBoton="Descartar borrador"
              titulo="Descartar borrador de receta"
              descripcion="El borrador se elimina. Las recetas emitidas nunca se eliminan."
              textoConfirmar="Descartar"
              accion={accionDescartarReceta}
              campos={{ id: r.id }}
              pedirMotivo={false}
            />
          </div>
        </Tarjeta>
      ) : (
        <div className="flex flex-col gap-4">
          <Tarjeta titulo="Rp.">
            <ol className="flex flex-col gap-3">
              {r.lineas.map((l, i) => (
                <li key={l.id}>
                  <p className="font-semibold">
                    {i + 1}. {l.medicamentoTexto}
                  </p>
                  <p>
                    {[
                      l.dosis,
                      l.frecuencia,
                      l.via ? `vía ${l.via.toLowerCase()}` : null,
                      `durante ${l.duracion}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {l.cantidad ? (
                    <p className="text-sm text-texto-suave">Cantidad: {l.cantidad}</p>
                  ) : null}
                  {l.indicaciones ? <p className="text-sm italic">{l.indicaciones}</p> : null}
                </li>
              ))}
            </ol>
            {r.indicacionesGenerales ? (
              <div className="mt-4">
                <h3 className="text-sm font-semibold tracking-wide text-texto-suave uppercase">
                  Indicaciones
                </h3>
                <p className="whitespace-pre-wrap">{r.indicacionesGenerales}</p>
              </div>
            ) : null}
          </Tarjeta>
          {r.selloHash ? (
            <Tarjeta titulo="Emisión">
              <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <dt className="text-sm text-texto-suave">Registro profesional</dt>
                  <dd>{mostrarRegistro(r.colegiatura)}</dd>
                </div>
                <div>
                  <dt className="text-sm text-texto-suave">Emitida</dt>
                  <dd>{r.emitidaEn ? fechaHora(r.emitidaEn) : "—"}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-sm text-texto-suave">Sello de integridad (SHA-256)</dt>
                  <dd className="font-mono text-sm break-all">{r.selloHash}</dd>
                </div>
                {r.alergiasConfirmadas ? (
                  <div className="sm:col-span-2">
                    <dt className="text-sm text-texto-suave">Aviso de alergia aceptado</dt>
                    <dd>
                      {(r.alergiasConfirmadas as { justificacion?: string }).justificacion ?? "Sí"}
                    </dd>
                  </div>
                ) : null}
                {r.anuladaEn ? (
                  <div className="sm:col-span-2">
                    <dt className="text-sm text-texto-suave">Anulada</dt>
                    <dd>
                      {fechaHora(r.anuladaEn)} · {r.motivoAnulacion}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </Tarjeta>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <EnlacePdf tipo="receta" id={r.id} variante="primario" />
            {autor && r.estado === "EMITIDA" ? (
              <Confirmar
                textoBoton="Anular receta"
                titulo="Anular receta"
                descripcion="La receta queda anulada (no se borra). El PDF mostrará la marca ANULADA."
                textoConfirmar="Anular"
                accion={accionAnularReceta}
                campos={{ id: r.id }}
              />
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}
