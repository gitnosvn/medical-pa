import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccionesCita, InsigniaCita } from "@/components/clinico/cita";
import { AvisoFormulario } from "@/components/ui/formulario";
import { Insignia, Tarjeta } from "@/components/ui/basicos";
import { clasesBoton } from "@/components/ui/boton";
import { Confirmar } from "@/components/ui/confirmar";
import { IconoVolver } from "@/components/ui/iconos";
import { fechaLarga, horaLocal, instanteALocal } from "@/lib/agenda-fechas";
import { fechaHora } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ErrorNoEncontrado, puede } from "@/server/contexto";
import { obtenerCita, TRANSICIONES } from "@/server/datos/agenda";
import { accionEstadoCita, accionEstadoCitaSimple } from "../acciones";
import { FormReprogramar } from "../formularios";

export const metadata: Metadata = { title: "Cita" };

const ESTADO_RECORDATORIO = {
  PENDIENTE: "Pendiente",
  ENVIADO: "Enviado",
  ERROR: "Error",
  OMITIDO: "Omitido",
  CANCELADO: "Cancelado",
} as const;

export default async function CitaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ creada?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await exigirContexto();
  const c = await obtenerCita(ctx, id).catch((e) => {
    if (e instanceof ErrorNoEncontrado) notFound();
    throw e;
  });
  const permisos = {
    gestionar: puede(ctx, "agenda.gestionar"),
    atender: puede(ctx, "clinico.escribir") && ctx.usuario.roles.includes("PROFESIONAL"),
  };
  const local = instanteALocal(c.inicio);
  const transiciones = TRANSICIONES[c.estado];
  const reprogramable = c.estado === "PROGRAMADA" || c.estado === "CONFIRMADA";

  return (
    <>
      <Link
        href={`/agenda?fecha=${local.fecha}`}
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> Agenda
      </Link>
      <header className="mb-4 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {c.sinReserva
              ? `Sin cita · llegó ${horaLocal(c.llegadaEn ?? c.inicio)}`
              : `${horaLocal(c.inicio)}–${horaLocal(c.fin)}`}
          </h1>
          <InsigniaCita estado={c.estado} />
        </div>
        <p className="text-texto-suave capitalize">{fechaLarga(local.fecha)}</p>
      </header>
      {sp.creada ? <AvisoFormulario mensaje="Cita creada." /> : null}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Tarjeta titulo="Datos de la cita">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <dt className="text-sm text-texto-suave">Paciente</dt>
              <dd>
                <Link
                  href={`/pacientes/${c.pacienteId}`}
                  className="inline-flex min-h-tactil items-center font-semibold text-primario underline-offset-4 hover:underline"
                >
                  {c.paciente}
                </Link>{" "}
                <span className="text-sm text-texto-suave">{c.nhc}</span>
              </dd>
            </div>
            <div>
              <dt className="text-sm text-texto-suave">Profesional</dt>
              <dd>{c.profesional}</dd>
            </div>
            <div>
              <dt className="text-sm text-texto-suave">Teléfono</dt>
              <dd>
                {c.telefono ? (
                  <a
                    href={`tel:${c.telefono}`}
                    className="inline-flex min-h-tactil items-center text-primario underline"
                  >
                    {c.telefono}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-sm text-texto-suave">Motivo</dt>
              <dd className="break-words">{c.motivo ?? "—"}</dd>
            </div>
            {c.notas ? (
              <div className="sm:col-span-2">
                <dt className="text-sm text-texto-suave">Notas</dt>
                <dd className="break-words whitespace-pre-wrap">{c.notas}</dd>
              </div>
            ) : null}
            {c.motivoCancelacion ? (
              <div className="sm:col-span-2">
                <dt className="text-sm text-texto-suave">Motivo de cancelación</dt>
                <dd>{c.motivoCancelacion}</dd>
              </div>
            ) : null}
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <AccionesCita c={c} permisos={permisos} />
            {puede(ctx, "caja.cobrar") && c.estado !== "CANCELADA" ? (
              <Link
                href={`/caja/cobros/nuevo?paciente=${c.pacienteId}&cita=${c.id}${c.atencionId ? `&atencion=${c.atencionId}` : ""}`}
                className={clasesBoton("secundario", "text-sm")}
              >
                Cobrar
              </Link>
            ) : null}
            {permisos.gestionar && transiciones.includes("CONFIRMADA") ? (
              <form action={accionEstadoCitaSimple}>
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="estado" value="CONFIRMADA" />
                <button type="submit" className={clasesBoton("secundario", "text-sm")}>
                  Confirmar
                </button>
              </form>
            ) : null}
            {permisos.gestionar && transiciones.includes("NO_ASISTIO") ? (
              <Confirmar
                textoBoton="No asistió"
                titulo="Marcar como no asistió"
                descripcion="La cita quedará como «No asistió» y se liberará el horario."
                textoConfirmar="Marcar"
                accion={accionEstadoCita}
                campos={{ id: c.id, estado: "NO_ASISTIO" }}
                pedirMotivo={false}
                claseBoton="text-sm"
              />
            ) : null}
            {permisos.gestionar && transiciones.includes("CANCELADA") ? (
              <Confirmar
                textoBoton="Cancelar cita"
                titulo="Cancelar cita"
                descripcion="La cita no se borra: queda cancelada con su motivo y se libera el horario."
                textoConfirmar="Cancelar cita"
                accion={accionEstadoCita}
                campos={{ id: c.id, estado: "CANCELADA" }}
                claseBoton="text-sm"
              />
            ) : null}
          </div>
        </Tarjeta>

        <div className="flex flex-col gap-4">
          {permisos.gestionar && reprogramable ? (
            <Tarjeta titulo="Reprogramar">
              <FormReprogramar
                id={c.id}
                fecha={local.fecha}
                hora={local.hora}
                duracion={Math.round((c.fin.getTime() - c.inicio.getTime()) / 60000)}
              />
            </Tarjeta>
          ) : null}
          <Tarjeta titulo="Recordatorios">
            {c.recordatorios.length ? (
              <ul className="flex flex-col gap-2">
                {c.recordatorios.map((r) => (
                  <li key={r.canal} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {r.canal === "EMAIL" ? "Correo" : "WhatsApp"} ·{" "}
                      <span className="text-sm text-texto-suave">
                        {r.enviadoEn
                          ? `enviado ${fechaHora(r.enviadoEn)}`
                          : `programado ${fechaHora(r.programadoPara)}`}
                      </span>
                      {r.detalle ? (
                        <span className="block text-sm text-texto-suave">{r.detalle}</span>
                      ) : null}
                    </span>
                    <Insignia
                      tono={
                        r.estado === "ENVIADO"
                          ? "exito"
                          : r.estado === "ERROR"
                            ? "peligro"
                            : "neutro"
                      }
                    >
                      {ESTADO_RECORDATORIO[r.estado]}
                    </Insignia>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-texto-suave">
                Sin recordatorios. Se programan si los recordatorios están activos en Ajustes y el
                paciente dio su consentimiento y eligió un canal.
              </p>
            )}
          </Tarjeta>
        </div>
      </div>
    </>
  );
}
