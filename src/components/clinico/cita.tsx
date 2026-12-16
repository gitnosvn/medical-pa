import Link from "next/link";
import { accionAtender, accionEstadoCitaSimple } from "@/app/(app)/agenda/acciones";
import { Insignia } from "@/components/ui/basicos";
import { clasesBoton } from "@/components/ui/boton";
import { horaLocal } from "@/lib/agenda-fechas";
import { ETIQUETA_ESTADO_CITA, type CitaVista, type EstadoCita } from "@/server/datos/agenda";

const TONO: Record<EstadoCita, "neutro" | "exito" | "aviso" | "peligro"> = {
  PROGRAMADA: "neutro",
  CONFIRMADA: "neutro",
  EN_ESPERA: "aviso",
  EN_ATENCION: "aviso",
  ATENDIDA: "exito",
  NO_ASISTIO: "peligro",
  CANCELADA: "peligro",
};

export function InsigniaCita({ estado }: { estado: EstadoCita }) {
  return <Insignia tono={TONO[estado]}>{ETIQUETA_ESTADO_CITA[estado]}</Insignia>;
}

export interface PermisosCita {
  gestionar: boolean;
  atender: boolean;
}

/** Botones rápidos según el estado (Llegó / Atender / Abrir atención). */
export function AccionesCita({ c, permisos }: { c: CitaVista; permisos: PermisosCita }) {
  return (
    <div className="flex flex-wrap gap-2">
      {permisos.gestionar && (c.estado === "PROGRAMADA" || c.estado === "CONFIRMADA") ? (
        <form action={accionEstadoCitaSimple}>
          <input type="hidden" name="id" value={c.id} />
          <input type="hidden" name="estado" value="EN_ESPERA" />
          <button type="submit" className={clasesBoton("secundario", "text-sm")}>
            Llegó
          </button>
        </form>
      ) : null}
      {permisos.atender && ["PROGRAMADA", "CONFIRMADA", "EN_ESPERA"].includes(c.estado) ? (
        <form action={accionAtender}>
          <input type="hidden" name="id" value={c.id} />
          <button
            type="submit"
            className={clasesBoton(c.estado === "EN_ESPERA" ? "primario" : "secundario", "text-sm")}
          >
            Atender
          </button>
        </form>
      ) : null}
      {permisos.atender && c.atencionId && c.estado === "EN_ATENCION" ? (
        <Link href={`/atenciones/${c.atencionId}`} className={clasesBoton("primario", "text-sm")}>
          Abrir atención
        </Link>
      ) : null}
    </div>
  );
}

export function TarjetaCita({
  c,
  permisos,
  compacta,
  mostrarProfesional,
}: {
  c: CitaVista;
  permisos: PermisosCita;
  compacta?: boolean;
  mostrarProfesional?: boolean;
}) {
  return (
    <li
      className={`rounded-xl border bg-superficie p-3 ${c.estado === "EN_ESPERA" ? "border-aviso" : "border-borde"}`}
      data-testid="cita"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold tabular-nums">
            {c.sinReserva
              ? `Llegó ${horaLocal(c.llegadaEn ?? c.inicio)} · sin cita`
              : `${horaLocal(c.inicio)}–${horaLocal(c.fin)}`}
          </p>
          <Link
            href={`/agenda/${c.id}`}
            className="inline-flex min-h-tactil items-center font-semibold break-words text-primario underline-offset-4 hover:underline"
          >
            {c.paciente}
          </Link>
          {!compacta ? (
            <p className="text-sm text-texto-suave">
              {c.nhc}
              {c.motivo ? ` · ${c.motivo}` : ""}
              {mostrarProfesional ? ` · ${c.profesional}` : ""}
            </p>
          ) : null}
        </div>
        <InsigniaCita estado={c.estado} />
      </div>
      {!compacta ? (
        <div className="mt-2">
          <AccionesCita c={c} permisos={permisos} />
        </div>
      ) : null}
    </li>
  );
}
