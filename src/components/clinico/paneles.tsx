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
import { fechaCorta, fechaHora, soles } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { puede } from "@/server/contexto";
import { citasPaciente } from "@/server/datos/agenda";
import { listarCobros, presupuestosPaciente, saldoPaciente } from "@/server/datos/caja";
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
import { EditorReceta } from "@/app/(app)/recetas/[id]/editor";
import { EnlacePdf } from "@/components/ui/enlace-pdf";
import { listarPlantillasReceta, obtenerReceta, recetasPaciente } from "@/server/datos/recetas";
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

/**
 * Receta dentro de la consulta (después del tratamiento): el borrador propio se
 * edita aquí mismo; las emitidas se listan con su PDF.
 */
export async function SeccionRecetaAtencion({
  pacienteId,
  atencionId,
}: {
  pacienteId: string;
  atencionId: string;
}) {
  const ctx = await exigirContexto();
  const recetas = await recetasPaciente(ctx, pacienteId, atencionId);
  const crear = puede(ctx, "receta.emitir") && ctx.usuario.roles.includes("PROFESIONAL");
  const resumenBorrador = crear
    ? recetas.find((r) => r.estado === "BORRADOR" && r.profesionalId === ctx.usuario.id)
    : undefined;
  const [borrador, plantillas] = resumenBorrador
    ? await Promise.all([obtenerReceta(ctx, resumenBorrador.id), listarPlantillasReceta(ctx)])
    : [null, []];
  const otras = recetas.filter((r) => r.id !== resumenBorrador?.id);
  return (
    <div className="flex flex-col gap-3" data-testid="receta-atencion">
      {otras.length ? (
        <ul className="flex flex-col gap-2">
          {otras.map((r) => (
            <li key={r.id} className="rounded-lg border border-borde p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={`/recetas/${r.id}`}
                  className="inline-flex min-h-tactil items-center font-semibold text-primario underline-offset-4 hover:underline"
                >
                  {r.numero ? `Receta N.° ${String(r.numero).padStart(6, "0")}` : "Borrador"} ·{" "}
                  {fechaHora(r.fecha)}
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  <Insignia tono={ESTADO_RECETA[r.estado][1]}>
                    {ESTADO_RECETA[r.estado][0]}
                  </Insignia>
                  {r.estado !== "BORRADOR" ? <EnlacePdf tipo="receta" id={r.id} /> : null}
                </div>
              </div>
              <p className="text-sm break-words text-texto-suave">
                {r.medicamentos.join(" · ") || "Sin medicamentos"}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      {borrador ? (
        <div className="flex flex-col gap-2 rounded-lg border border-aviso p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">Receta en borrador</p>
            <Link
              href={`/recetas/${borrador.id}`}
              className="inline-flex min-h-tactil items-center text-sm font-medium text-primario underline-offset-4 hover:underline"
            >
              Abrir en pantalla completa
            </Link>
          </div>
          <EditorReceta
            id={borrador.id}
            lineasIniciales={borrador.lineas.map(({ id: _i, orden: _o, ...l }) => l)}
            indicacionesIniciales={borrador.indicacionesGenerales ?? ""}
            plantillas={plantillas.map((p) => ({ id: p.id, nombre: p.nombre }))}
            puedeEmitir={!!ctx.usuario.colegiatura}
          />
        </div>
      ) : crear ? (
        <form action={accionNuevaReceta}>
          <input type="hidden" name="pacienteId" value={pacienteId} />
          <input type="hidden" name="atencionId" value={atencionId} />
          <input type="hidden" name="volver" value="atencion" />
          <button
            type="submit"
            className={clasesBoton(otras.length ? "secundario" : "primario")}
            data-testid="nueva-receta"
          >
            {otras.length ? "Otra receta" : "Crear receta"}
          </button>
        </form>
      ) : !otras.length ? (
        <EstadoVacio>Sin recetas en esta atención.</EstadoVacio>
      ) : null}
    </div>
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

/** Cuenta del paciente: saldo, cobros y presupuestos (Fase 3). */
export async function PanelCuenta({ pacienteId }: { pacienteId: string }) {
  const ctx = await exigirContexto();
  const [saldo, cobros, presupuestos] = await Promise.all([
    saldoPaciente(ctx, pacienteId),
    listarCobros(ctx, { pacienteId, limite: 100 }),
    presupuestosPaciente(ctx, pacienteId),
  ]);
  const cobrar = puede(ctx, "caja.cobrar");
  return (
    <div className="flex flex-col gap-4">
      <Tarjeta
        titulo="Saldo"
        acciones={
          cobrar ? (
            <div className="flex flex-wrap gap-2">
              <EnlaceBoton href={`/caja/cobros/nuevo?paciente=${pacienteId}`} className="text-sm">
                Nuevo cobro
              </EnlaceBoton>
              <EnlaceBoton
                href={`/caja/presupuestos/nuevo?paciente=${pacienteId}`}
                variante="secundario"
                className="text-sm"
              >
                Presupuesto
              </EnlaceBoton>
            </div>
          ) : null
        }
      >
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="saldo-paciente">
          <div>
            <dt className="text-sm text-texto-suave">Facturado</dt>
            <dd className="font-semibold tabular-nums">{soles(saldo.total)}</dd>
          </div>
          <div>
            <dt className="text-sm text-texto-suave">Pagado</dt>
            <dd className="font-semibold tabular-nums">{soles(saldo.pagado)}</dd>
          </div>
          <div>
            <dt className="text-sm text-texto-suave">Debe el paciente</dt>
            <dd className={`font-semibold tabular-nums ${saldo.saldoPaciente ? "text-aviso" : ""}`}>
              {soles(saldo.saldoPaciente)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-texto-suave">Pendiente aseguradoras</dt>
            <dd className="font-semibold tabular-nums">{soles(saldo.saldoAseguradoras)}</dd>
          </div>
        </dl>
      </Tarjeta>
      <Tarjeta titulo="Cobros">
        {cobros.length ? (
          <ul className="flex flex-col gap-2">
            {cobros.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-borde p-2"
              >
                <div className="min-w-0">
                  <Link
                    href={`/caja/cobros/${c.id}`}
                    className="inline-flex min-h-tactil items-center font-semibold text-primario"
                  >
                    N.° {String(c.numero).padStart(6, "0")} · {fechaCorta(c.fecha)}
                  </Link>
                  <p className="text-sm text-texto-suave">
                    {c.aseguradora ?? "Particular"} · total {soles(c.total)}
                  </p>
                </div>
                {c.estado === "ANULADO" ? (
                  <Insignia tono="peligro">Anulado</Insignia>
                ) : c.saldo ? (
                  <Insignia tono="aviso">Saldo {soles(c.saldo)}</Insignia>
                ) : (
                  <Insignia tono="exito">Pagado</Insignia>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EstadoVacio>Sin cobros.</EstadoVacio>
        )}
      </Tarjeta>
      {presupuestos.length ? (
        <Tarjeta titulo="Presupuestos">
          <ul className="flex flex-col gap-2">
            {presupuestos.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-borde p-2"
              >
                <Link
                  href={`/caja/presupuestos/${p.id}`}
                  className="inline-flex min-h-tactil items-center font-semibold text-primario"
                >
                  N.° {String(p.numero).padStart(6, "0")} · {soles(p.total)}
                </Link>
                <span className="text-sm text-texto-suave">
                  {p.vencido ? "Vencido" : p.estado.toLowerCase()} · hasta{" "}
                  {fechaCorta(p.vigenteHasta)}
                </span>
              </li>
            ))}
          </ul>
        </Tarjeta>
      ) : null}
    </div>
  );
}
