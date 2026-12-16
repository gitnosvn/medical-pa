import type { Metadata } from "next";
import Link from "next/link";
import { TarjetaCita } from "@/components/clinico/cita";
import { EncabezadoPagina, EstadoVacio, Tarjeta } from "@/components/ui/basicos";
import { EnlaceBoton } from "@/components/ui/boton";
import { fechaLarga, rangoDias } from "@/lib/agenda-fechas";
import { fechaHora, hoyISO, soles } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { puede } from "@/server/contexto";
import { listarCitas, listarEspera } from "@/server/datos/agenda";
import { pendientesDeFirma } from "@/server/datos/atenciones";
import { resumenPendientes } from "@/server/datos/caja";
import { estudiosPendientes } from "@/server/datos/estudios";

export const metadata: Metadata = { title: "Hoy" };

export default async function HoyPage({
  searchParams,
}: {
  searchParams: Promise<{ admitido?: string }>;
}) {
  const admitido = (await searchParams).admitido === "1";
  const ctx = await exigirContexto();
  const hoy = hoyISO();
  const esProfesional = ctx.usuario.roles.includes("PROFESIONAL");
  const verAgenda = puede(ctx, "agenda.leer");
  const clinico = puede(ctx, "clinico.leer") && esProfesional;
  const { desde, hasta } = rangoDias(hoy);
  const [citas, espera, pendientes, estudios] = await Promise.all([
    verAgenda
      ? listarCitas(ctx, { desde, hasta, profesionalId: esProfesional ? ctx.usuario.id : null })
      : Promise.resolve(null),
    verAgenda ? listarEspera(ctx) : Promise.resolve(null),
    clinico ? pendientesDeFirma(ctx) : Promise.resolve(null),
    clinico ? estudiosPendientes(ctx) : Promise.resolve(null),
  ]);
  const cobrosAbiertos = puede(ctx, "caja.leer") ? await resumenPendientes(ctx) : null;
  const permisos = {
    gestionar: puede(ctx, "agenda.gestionar"),
    atender: puede(ctx, "clinico.escribir") && esProfesional,
  };
  const enConsultorio =
    citas?.filter((c) => c.estado === "EN_ESPERA" || c.estado === "EN_ATENCION") ?? [];
  const porLlegar =
    citas?.filter((c) => c.estado === "PROGRAMADA" || c.estado === "CONFIRMADA") ?? [];
  const cerradas = citas?.filter((c) => ["ATENDIDA", "NO_ASISTIO"].includes(c.estado)) ?? [];

  return (
    <>
      <EncabezadoPagina
        titulo="Hoy"
        descripcion={`${fechaLarga(hoy)}${citas ? ` · ${citas.length} cita${citas.length === 1 ? "" : "s"}` : ""}`}
        acciones={
          permisos.gestionar ? (
            <div className="flex flex-wrap gap-2">
              <EnlaceBoton href="/agenda/admision" data-testid="admision-sin-cita">
                Admitir sin cita
              </EnlaceBoton>
              <EnlaceBoton href={`/agenda/nueva?fecha=${hoy}`} variante="secundario">
                Nueva cita
              </EnlaceBoton>
            </div>
          ) : null
        }
      />
      {admitido ? (
        <p
          role="status"
          className="mb-4 rounded-lg border border-exito bg-exito-suave p-3 font-medium text-exito"
        >
          Paciente admitido: está en la sala de espera.
        </p>
      ) : null}
      {!verAgenda ? (
        <EstadoVacio>Tu rol no tiene agenda. Usa Ajustes para la administración.</EstadoVacio>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-4">
            <Tarjeta titulo={`En el consultorio (${enConsultorio.length})`}>
              {enConsultorio.length ? (
                <ul className="flex flex-col gap-2" data-testid="en-consultorio">
                  {enConsultorio.map((c) => (
                    <TarjetaCita key={c.id} c={c} permisos={permisos} />
                  ))}
                </ul>
              ) : (
                <EstadoVacio>Nadie esperando ahora.</EstadoVacio>
              )}
            </Tarjeta>
            <Tarjeta titulo={`Por llegar (${porLlegar.length})`}>
              {porLlegar.length ? (
                <ul className="grid grid-cols-1 gap-2 md:grid-cols-2" data-testid="por-llegar">
                  {porLlegar.map((c) => (
                    <TarjetaCita key={c.id} c={c} permisos={permisos} />
                  ))}
                </ul>
              ) : (
                <EstadoVacio>No quedan citas por llegar hoy.</EstadoVacio>
              )}
            </Tarjeta>
            {cerradas.length ? (
              <details className="rounded-xl border border-borde bg-superficie p-3">
                <summary className="flex min-h-tactil cursor-pointer items-center font-semibold">
                  Atendidas o ausentes ({cerradas.length})
                </summary>
                <ul className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                  {cerradas.map((c) => (
                    <TarjetaCita key={c.id} c={c} permisos={permisos} compacta />
                  ))}
                </ul>
              </details>
            ) : null}
          </div>

          <aside className="flex min-w-0 flex-col gap-4" aria-label="Pendientes">
            {pendientes ? (
              <Tarjeta titulo="Pendientes de firma">
                {pendientes.length ? (
                  <ul className="flex flex-col gap-1" data-testid="pendientes-firma">
                    {pendientes.map((p) => (
                      <li key={p.id}>
                        <Link
                          href={`/atenciones/${p.id}`}
                          className="flex min-h-tactil flex-col justify-center rounded-lg px-2 py-1 hover:bg-fondo"
                        >
                          <span className="font-medium text-primario">{p.paciente}</span>
                          <span className="text-sm text-texto-suave">
                            {fechaHora(p.fechaHora)} · {p.nhc}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EstadoVacio>No hay atenciones por firmar.</EstadoVacio>
                )}
              </Tarjeta>
            ) : null}
            <Tarjeta
              titulo={`Lista de espera (${espera?.length ?? 0})`}
              acciones={
                <Link
                  href="/agenda/espera"
                  className="inline-flex min-h-tactil min-w-tactil items-center justify-center px-2 text-sm font-medium text-primario"
                >
                  Ver
                </Link>
              }
            >
              {espera?.length ? (
                <ul className="flex flex-col gap-1">
                  {espera.slice(0, 5).map((x) => (
                    <li key={x.id} className="text-sm">
                      <span className="font-medium">{x.paciente}</span>
                      <span className="text-texto-suave"> · {x.motivo}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EstadoVacio>Nadie en espera.</EstadoVacio>
              )}
            </Tarjeta>
            {estudios ? (
              <Tarjeta titulo="Estudios sin resultado">
                {estudios.length ? (
                  <ul className="flex flex-col gap-1">
                    {estudios.map((x) => (
                      <li key={x.id}>
                        <Link
                          href={`/estudios/${x.id}`}
                          className="flex min-h-tactil flex-col justify-center rounded-lg px-2 py-1 hover:bg-fondo"
                        >
                          <span className="font-medium text-primario">{x.descripcion}</span>
                          <span className="text-sm text-texto-suave">
                            {x.paciente} · {fechaHora(x.fechaSolicitud)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EstadoVacio>Sin estudios pendientes.</EstadoVacio>
                )}
              </Tarjeta>
            ) : null}
            {cobrosAbiertos ? (
              <Tarjeta
                titulo="Cobros con saldo"
                acciones={
                  <Link
                    href="/caja?tab=pendientes"
                    className="inline-flex min-h-tactil min-w-tactil items-center justify-center px-2 text-sm font-medium text-primario"
                  >
                    Ver
                  </Link>
                }
              >
                {cobrosAbiertos.cobros ? (
                  <p data-testid="cobros-abiertos">
                    {cobrosAbiertos.cobros} cobro{cobrosAbiertos.cobros === 1 ? "" : "s"} ·{" "}
                    <span className="font-semibold tabular-nums">
                      {soles(cobrosAbiertos.saldo)}
                    </span>{" "}
                    pendiente
                  </p>
                ) : (
                  <EstadoVacio>No hay saldos pendientes.</EstadoVacio>
                )}
              </Tarjeta>
            ) : null}
          </aside>
        </div>
      )}
    </>
  );
}
