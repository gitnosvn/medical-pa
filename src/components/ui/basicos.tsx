import type { ReactNode } from "react";
import { IconoAlerta } from "./iconos";

export function EncabezadoPagina({
  titulo,
  descripcion,
  acciones,
}: {
  titulo: string;
  descripcion?: string;
  acciones?: ReactNode;
}) {
  return (
    <header className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
        {descripcion ? <p className="text-texto-suave">{descripcion}</p> : null}
      </div>
      {acciones ? <div className="flex flex-wrap gap-2">{acciones}</div> : null}
    </header>
  );
}

export function Tarjeta({
  titulo,
  children,
  acciones,
  className = "",
}: {
  titulo?: string;
  children: ReactNode;
  acciones?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`min-w-0 rounded-xl border border-borde bg-superficie p-4 ${className}`}>
      {titulo ? (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{titulo}</h2>
          {acciones}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function EstadoVacio({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-borde p-4 text-center text-texto-suave">
      {children}
    </p>
  );
}

/** Aviso clínico persistente (alergias, riesgos). No se puede descartar. */
export function AvisoClinico({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div
      role="note"
      aria-label={titulo}
      className="flex gap-3 rounded-lg border-2 border-peligro bg-peligro-suave p-3 text-peligro"
    >
      <IconoAlerta className="mt-0.5 shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">{titulo}</p>
        <div className="text-texto">{children}</div>
      </div>
    </div>
  );
}

export function Insignia({
  children,
  tono = "neutro",
}: {
  children: ReactNode;
  tono?: "neutro" | "exito" | "aviso" | "peligro";
}) {
  const tonos = {
    neutro: "bg-fondo text-texto border-borde",
    exito: "bg-exito-suave text-exito border-exito",
    aviso: "bg-aviso-suave text-aviso border-aviso",
    peligro: "bg-peligro-suave text-peligro border-peligro",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-sm font-medium ${tonos[tono]}`}
    >
      {children}
    </span>
  );
}
