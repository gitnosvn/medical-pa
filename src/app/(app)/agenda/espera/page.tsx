import type { Metadata } from "next";
import Link from "next/link";
import { EstadoVacio, Insignia, Tarjeta } from "@/components/ui/basicos";
import { EnlaceBoton } from "@/components/ui/boton";
import { Confirmar } from "@/components/ui/confirmar";
import { IconoVolver } from "@/components/ui/iconos";
import { fechaHora } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { puede } from "@/server/contexto";
import { listarEspera } from "@/server/datos/agenda";
import { accionDescartarEspera } from "../acciones";
import { FormEspera } from "../formularios";

export const metadata: Metadata = { title: "Lista de espera" };

export default async function EsperaPage() {
  const ctx = await exigirContexto();
  const lista = await listarEspera(ctx);
  const gestionar = puede(ctx, "agenda.gestionar");
  return (
    <>
      <Link
        href="/agenda"
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> Agenda
      </Link>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Lista de espera</h1>
      <p className="mb-4 text-texto-suave">Pacientes que esperan una cita.</p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Solicitudes pendientes">
          {lista.length ? (
            <ul className="flex flex-col gap-2" data-testid="lista-espera">
              {lista.map((x) => (
                <li key={x.id} className="rounded-xl border border-borde bg-superficie p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/pacientes/${x.pacienteId}`}
                        className="inline-flex min-h-tactil items-center font-semibold break-words text-primario"
                      >
                        {x.paciente}
                      </Link>
                      <p className="text-sm text-texto-suave">
                        {x.nhc}
                        {x.telefono ? ` · ${x.telefono}` : ""} · desde {fechaHora(x.creadoEn)}
                      </p>
                      <p className="break-words">{x.motivo}</p>
                      {x.preferencia ? (
                        <p className="text-sm text-texto-suave">Prefiere: {x.preferencia}</p>
                      ) : null}
                    </div>
                    {x.prioridad === "ALTA" ? (
                      <Insignia tono="aviso">Prioridad alta</Insignia>
                    ) : null}
                  </div>
                  {gestionar ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <EnlaceBoton href={`/agenda/nueva?espera=${x.id}`} className="text-sm">
                        Dar cita
                      </EnlaceBoton>
                      <Confirmar
                        textoBoton="Descartar"
                        titulo="Descartar solicitud"
                        descripcion="La solicitud sale de la lista. Queda registrada con su motivo."
                        textoConfirmar="Descartar"
                        accion={accionDescartarEspera}
                        campos={{ id: x.id }}
                        claseBoton="text-sm"
                      />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EstadoVacio>No hay pacientes en espera.</EstadoVacio>
          )}
        </section>
        {gestionar ? (
          <Tarjeta titulo="Agregar a la lista">
            <FormEspera />
          </Tarjeta>
        ) : null}
      </div>
    </>
  );
}
