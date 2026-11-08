import type { Metadata } from "next";
import Link from "next/link";
import { TarjetaCita } from "@/components/clinico/cita";
import { EncabezadoPagina, EstadoVacio } from "@/components/ui/basicos";
import { EnlaceBoton, clasesBoton } from "@/components/ui/boton";
import {
  esFechaIso,
  fechaBreve,
  fechaLarga,
  inicioSemana,
  instanteALocal,
  rangoDias,
  sumarDias,
} from "@/lib/agenda-fechas";
import { hoyISO } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir, puede } from "@/server/contexto";
import { listarCitas, listarEspera, profesionalesActivos } from "@/server/datos/agenda";

export const metadata: Metadata = { title: "Agenda" };

const VISTAS = [
  ["dia", "Día"],
  ["semana", "Semana"],
  ["proximas", "Próximas"],
] as const;
type Vista = (typeof VISTAS)[number][0];

export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ vista?: string; fecha?: string; prof?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await exigirContexto();
  await exigir(ctx, "agenda.leer", { accion: "AGENDA_LEER" });
  const vista: Vista = VISTAS.some(([k]) => k === sp.vista) ? (sp.vista as Vista) : "dia";
  const fecha = sp.fecha && esFechaIso(sp.fecha) ? sp.fecha : hoyISO();
  const profesionales = await profesionalesActivos(ctx);
  const prof = profesionales.some((p) => p.id === sp.prof) ? sp.prof! : null;

  const inicio = vista === "semana" ? inicioSemana(fecha) : fecha;
  const dias = vista === "dia" ? 1 : vista === "semana" ? 7 : 30;
  const { desde, hasta } = rangoDias(inicio, dias);
  const [citas, espera] = await Promise.all([
    listarCitas(ctx, { desde, hasta, profesionalId: prof }),
    listarEspera(ctx),
  ]);
  const permisos = {
    gestionar: puede(ctx, "agenda.gestionar"),
    atender: puede(ctx, "clinico.escribir") && ctx.usuario.roles.includes("PROFESIONAL"),
  };
  const varios = profesionales.length > 1;
  const paso = vista === "semana" ? 7 : vista === "dia" ? 1 : 30;
  const url = (cambios: Record<string, string | null>) => {
    const p = new URLSearchParams({ vista, fecha, ...(prof ? { prof } : {}) });
    for (const [k, v] of Object.entries(cambios)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    return `/agenda?${p.toString()}`;
  };
  const porDia = new Map<string, typeof citas>();
  for (const c of citas) {
    const d = instanteALocal(c.inicio).fecha;
    porDia.set(d, [...(porDia.get(d) ?? []), c]);
  }
  const diasSemana = Array.from({ length: 7 }, (_, i) => sumarDias(inicio, i));

  return (
    <>
      <EncabezadoPagina
        titulo="Agenda"
        descripcion={
          vista === "dia"
            ? fechaLarga(fecha)
            : vista === "semana"
              ? `Semana del ${fechaLarga(inicio)}`
              : "Próximos 30 días"
        }
        acciones={
          <>
            {permisos.gestionar ? (
              <EnlaceBoton href={`/agenda/nueva?fecha=${fecha}`} data-testid="nueva-cita">
                Nueva cita
              </EnlaceBoton>
            ) : null}
            <EnlaceBoton href="/agenda/espera" variante="secundario">
              Lista de espera{espera.length ? ` (${espera.length})` : ""}
            </EnlaceBoton>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label="Vista de la agenda">
          <ul className="flex gap-1 rounded-lg border border-borde bg-superficie p-1">
            {VISTAS.map(([k, t]) => (
              <li key={k} className="flex-1">
                <Link
                  href={url({ vista: k })}
                  aria-current={vista === k ? "page" : undefined}
                  className={`flex min-h-tactil items-center justify-center rounded-md px-3 font-medium ${
                    vista === k
                      ? "bg-primario text-sobre-primario"
                      : "text-texto-suave hover:bg-fondo"
                  }`}
                >
                  {t}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          {vista !== "proximas" ? (
            <>
              <Link
                href={url({ fecha: sumarDias(fecha, -paso) })}
                className={clasesBoton("secundario")}
                aria-label="Anterior"
              >
                ←
              </Link>
              <Link href={url({ fecha: hoyISO() })} className={clasesBoton("secundario")}>
                Hoy
              </Link>
              <Link
                href={url({ fecha: sumarDias(fecha, paso) })}
                className={clasesBoton("secundario")}
                aria-label="Siguiente"
              >
                →
              </Link>
            </>
          ) : null}
          <form action="/agenda" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="vista" value={vista} />
            <label className="sr-only" htmlFor="agenda-fecha">
              Ir a la fecha
            </label>
            <input
              id="agenda-fecha"
              type="date"
              name="fecha"
              defaultValue={fecha}
              className="min-h-tactil rounded-lg border border-borde-control bg-superficie px-3"
            />
            {varios ? (
              <>
                <label className="sr-only" htmlFor="agenda-prof">
                  Profesional
                </label>
                <select
                  id="agenda-prof"
                  name="prof"
                  defaultValue={prof ?? ""}
                  className="min-h-tactil rounded-lg border border-borde-control bg-superficie px-3"
                >
                  <option value="">Todos los profesionales</option>
                  {profesionales.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            <button type="submit" className={clasesBoton("secundario")}>
              Ir
            </button>
          </form>
        </div>
      </div>

      {vista === "semana" ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-7" data-testid="vista-semana">
          {diasSemana.map((d) => {
            const lista = porDia.get(d) ?? [];
            return (
              <section
                key={d}
                aria-label={fechaLarga(d)}
                className={`min-w-0 rounded-xl border p-2 ${d === hoyISO() ? "border-primario" : "border-borde"}`}
              >
                <h2 className="mb-2 flex items-center justify-between gap-2 font-semibold">
                  <Link
                    href={url({ vista: "dia", fecha: d })}
                    className="inline-flex min-h-tactil min-w-tactil items-center capitalize"
                  >
                    {fechaBreve(d)}
                  </Link>
                  <span className="text-sm font-normal text-texto-suave">{lista.length || ""}</span>
                </h2>
                {lista.length ? (
                  <ul className="flex flex-col gap-2">
                    {lista.map((c) => (
                      <TarjetaCita key={c.id} c={c} permisos={permisos} compacta />
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-texto-suave lg:hidden">Sin citas.</p>
                )}
              </section>
            );
          })}
        </div>
      ) : citas.length ? (
        vista === "proximas" ? (
          <div className="flex flex-col gap-4">
            {[...porDia.entries()].map(([d, lista]) => (
              <section key={d} aria-label={fechaLarga(d)}>
                <h2 className="mb-2 font-semibold capitalize">{fechaLarga(d)}</h2>
                <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {lista.map((c) => (
                    <TarjetaCita key={c.id} c={c} permisos={permisos} mostrarProfesional={varios} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <ul
            className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3"
            aria-label="Citas del día"
          >
            {citas.map((c) => (
              <TarjetaCita key={c.id} c={c} permisos={permisos} mostrarProfesional={varios} />
            ))}
          </ul>
        )
      ) : (
        <EstadoVacio>
          No hay citas{vista === "dia" ? " este día" : ""}.
          {permisos.gestionar ? (
            <>
              {" "}
              <Link
                href={`/agenda/nueva?fecha=${fecha}`}
                className="font-medium text-primario underline"
              >
                Crear una cita
              </Link>
            </>
          ) : null}
        </EstadoVacio>
      )}
    </>
  );
}
