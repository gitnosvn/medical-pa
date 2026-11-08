/**
 * Paneles de recetas, estudios, documentos y citas. Se usan en la ficha del
 * paciente y en la atención (filtrados por atencionId).
 */
import Link from "next/link";
import { accionNuevaReceta } from "@/app/(app)/recetas/acciones";
import { FormSolicitarEstudio } from "@/app/(app)/estudios/formularios";
import { SubirAdjunto } from "@/app/(app)/pacientes/[id]/cliente";
import { EstadoVacio, Insignia, Tarjeta } from "@/components/ui/basicos";
import { EnlaceBoton, clasesBoton } from "@/components/ui/boton";
import { horaLocal, instanteALocal } from "@/lib/agenda-fechas";
import { fechaCorta, fechaHora } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { puede } from "@/server/contexto";
import { citasPaciente } from "@/server/datos/agenda";
import {
  consentimientosPaciente,
  documentosPaciente,
  ETIQUETA_TIPO_DOCUMENTO,
} from "@/server/datos/documentos";
import {
  ETIQUETA_ESTADO_ESTUDIO,
  ETIQUETA_TIPO_ESTUDIO,
  estudiosPaciente,
} from "@/server/datos/estudios";
import { recetasPaciente } from "@/server/datos/recetas";
import { InsigniaCita } from "./cita";

const ESTADO_RECETA = {
  BORRADOR: ["Borrador", "aviso"],
  EMITIDA: ["Emitida", "exito"],
  ANULADA: ["Anulada", "peligro"],
} as const;

const ESTADO_CONS = {
  PENDIENTE_FIRMA: ["Pendiente de firma", "aviso"],
  FIRMADO: ["Firmado", "exito"],
  REVOCADO: ["Revocado", "peligro"],
} as const;

export async function PanelRecetas({
  pacienteId,
  atencionId,
}: {
  pacienteId: string;
  atencionId?: string;
}) {
  const ctx = await exigirContexto();
  const recetas = await recetasPaciente(ctx, pacienteId, atencionId);
  const crear = puede(ctx, "receta.emitir") && ctx.usuario.roles.includes("PROFESIONAL");
  return (
    <Tarjeta
      titulo="Recetas"
      acciones={
        crear ? (
          <form action={accionNuevaReceta}>
            <input type="hidden" name="pacienteId" value={pacienteId} />
            {atencionId ? <input type="hidden" name="atencionId" value={atencionId} /> : null}
            <button
              type="submit"
              className={clasesBoton("primario", "text-sm")}
              data-testid="nueva-receta"
            >
              Nueva receta
            </button>
          </form>
        ) : null
      }
    >
      {recetas.length ? (
        <ul className="flex flex-col gap-2">
          {recetas.map((r) => (
            <li key={r.id} className="rounded-lg border border-borde p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={`/recetas/${r.id}`}
                  className="inline-flex min-h-tactil items-center font-semibold text-primario underline-offset-4 hover:underline"
                >
                  {r.numero ? `N.° ${String(r.numero).padStart(6, "0")}` : "Borrador"} ·{" "}
                  {fechaHora(r.fecha)}
                </Link>
                <Insignia tono={ESTADO_RECETA[r.estado][1]}>{ESTADO_RECETA[r.estado][0]}</Insignia>
              </div>
              <p className="text-sm break-words text-texto-suave">
                {r.medicamentos.join(" · ") || "Sin medicamentos"}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <EstadoVacio>Sin recetas.</EstadoVacio>
      )}
    </Tarjeta>
  );
}

export async function PanelEstudios({
  pacienteId,
  atencionId,
}: {
  pacienteId: string;
  atencionId?: string;
}) {
  const ctx = await exigirContexto();
  const estudios = await estudiosPaciente(ctx, pacienteId, atencionId);
  return (
    <Tarjeta titulo="Estudios">
      {estudios.length ? (
        <ul className="mb-4 flex flex-col gap-2">
          {estudios.map((e) => (
            <li key={e.id} className="rounded-lg border border-borde p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={`/estudios/${e.id}`}
                  className="inline-flex min-h-tactil items-center font-semibold break-words text-primario underline-offset-4 hover:underline"
                >
                  {e.descripcion}
                </Link>
                <Insignia
                  tono={
                    e.estado === "RESULTADO"
                      ? "exito"
                      : e.estado === "ANULADO"
                        ? "peligro"
                        : "aviso"
                  }
                >
                  {ETIQUETA_ESTADO_ESTUDIO[e.estado]}
                </Insignia>
              </div>
              <p className="text-sm text-texto-suave">
                {ETIQUETA_TIPO_ESTUDIO[e.tipo]} · {fechaHora(e.fechaSolicitud)}
                {e.fechaResultado ? ` · resultado ${fechaCorta(e.fechaResultado)}` : ""}
                {e.archivos ? ` · ${e.archivos} archivo${e.archivos === 1 ? "" : "s"}` : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mb-4">
          <EstadoVacio>Sin estudios.</EstadoVacio>
        </div>
      )}
      {puede(ctx, "estudio.solicitar") ? (
        <details className="border-t border-borde pt-2">
          <summary className="flex min-h-tactil cursor-pointer items-center font-medium text-primario">
            Solicitar estudio
          </summary>
          <div className="pt-2">
            <FormSolicitarEstudio pacienteId={pacienteId} atencionId={atencionId} />
          </div>
        </details>
      ) : null}
    </Tarjeta>
  );
}

export async function PanelDocumentos({
  pacienteId,
  atencionId,
  menor,
}: {
  pacienteId: string;
  atencionId?: string;
  menor?: boolean;
}) {
  const ctx = await exigirContexto();
  const [documentos, consentimientos] = await Promise.all([
    documentosPaciente(ctx, pacienteId, atencionId),
    atencionId ? Promise.resolve([]) : consentimientosPaciente(ctx, pacienteId),
  ]);
  const clinico = puede(ctx, "clinico.leer");
  const emitir = puede(ctx, "documento.emitir") || puede(ctx, "documento.administrativo");
  const q = `paciente=${pacienteId}${atencionId ? `&atencion=${atencionId}` : ""}`;
  return (
    <div className="flex flex-col gap-4">
      <Tarjeta
        titulo="Documentos"
        acciones={
          <div className="flex flex-wrap gap-2">
            {emitir ? (
              <EnlaceBoton
                href={`/documentos/nuevo?${q}`}
                className="text-sm"
                data-testid="nuevo-documento"
              >
                Nuevo documento
              </EnlaceBoton>
            ) : null}
            {puede(ctx, "documento.emitir") ? (
              <EnlaceBoton
                href={`/consentimientos/nuevo?${q}`}
                variante="secundario"
                className="text-sm"
              >
                Consentimiento
              </EnlaceBoton>
            ) : null}
          </div>
        }
      >
        {documentos.length ? (
          <ul className="flex flex-col gap-2">
            {documentos.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-borde p-2"
              >
                <div className="min-w-0">
                  <Link
                    href={`/documentos/${d.id}`}
                    className="inline-flex min-h-tactil items-center font-semibold break-words text-primario underline-offset-4 hover:underline"
                  >
                    {d.titulo}
                  </Link>
                  <p className="text-sm text-texto-suave">
                    {ETIQUETA_TIPO_DOCUMENTO[d.tipo]} · {fechaHora(d.emitidoEn)} ·{" "}
                    {d.nombreProfesional}
                  </p>
                </div>
                {d.anuladoEn ? <Insignia tono="peligro">Anulado</Insignia> : null}
              </li>
            ))}
          </ul>
        ) : (
          <EstadoVacio>{clinico ? "Sin documentos." : "Sin justificantes emitidos."}</EstadoVacio>
        )}
        {menor && puede(ctx, "documento.emitir") ? (
          <p className="mt-2 text-sm text-texto-suave">
            Menor de edad: los consentimientos los firma un responsable.
          </p>
        ) : null}
      </Tarjeta>
      {consentimientos.length ? (
        <Tarjeta titulo="Consentimientos">
          <ul className="flex flex-col gap-3">
            {consentimientos.map((c) => (
              <li
                key={c.id}
                className="rounded-lg border border-borde p-2"
                data-testid="consentimiento"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    {clinico ? (
                      <Link
                        href={`/documentos/${c.documentoId}`}
                        className="inline-flex min-h-tactil items-center font-semibold break-words text-primario"
                      >
                        {c.procedimiento}
                      </Link>
                    ) : (
                      <p className="flex min-h-tactil items-center font-semibold">
                        Consentimiento informado
                      </p>
                    )}
                    <p className="text-sm text-texto-suave">
                      Firma: {c.firmante}
                      {c.parentesco ? ` (${c.parentesco})` : ""} · {fechaHora(c.creadoEn)}
                    </p>
                  </div>
                  <Insignia tono={ESTADO_CONS[c.estado][1]}>{ESTADO_CONS[c.estado][0]}</Insignia>
                </div>
                {!clinico &&
                c.estado === "PENDIENTE_FIRMA" &&
                puede(ctx, "consentimiento.registrar") ? (
                  <details className="mt-2">
                    <summary className="flex min-h-tactil cursor-pointer items-center font-medium text-primario">
                      Cargar consentimiento firmado
                    </summary>
                    <div className="pt-2">
                      <SubirAdjunto
                        pacienteId={pacienteId}
                        consentimientoId={c.id}
                        puedeClinico
                        etiqueta="Consentimiento firmado (foto o PDF)"
                        textoBoton="Cargar firmado"
                      />
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        </Tarjeta>
      ) : null}
    </div>
  );
}

export async function PanelCitas({ pacienteId }: { pacienteId: string }) {
  const ctx = await exigirContexto();
  const citas = await citasPaciente(ctx, pacienteId);
  return (
    <Tarjeta
      titulo="Citas"
      acciones={
        puede(ctx, "agenda.gestionar") ? (
          <EnlaceBoton href={`/agenda/nueva?paciente=${pacienteId}`} className="text-sm">
            Nueva cita
          </EnlaceBoton>
        ) : null
      }
    >
      {citas.length ? (
        <ul className="flex flex-col gap-2">
          {citas.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-borde p-2"
            >
              <div className="min-w-0">
                <Link
                  href={`/agenda/${c.id}`}
                  className="inline-flex min-h-tactil items-center font-semibold text-primario underline-offset-4 hover:underline"
                >
                  {fechaCorta(instanteALocal(c.inicio).fecha)} · {horaLocal(c.inicio)}
                </Link>
                <p className="text-sm text-texto-suave">
                  {c.profesional}
                  {c.motivo ? ` · ${c.motivo}` : ""}
                </p>
              </div>
              <InsigniaCita estado={c.estado} />
            </li>
          ))}
        </ul>
      ) : (
        <EstadoVacio>Sin citas registradas.</EstadoVacio>
      )}
    </Tarjeta>
  );
}
