import type { ReactNode } from "react";

/** Marco de las pantallas de acceso: una columna centrada, apta para iPhone. */
export function MarcoAcceso({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <main className="area-segura-x barra-superior flex min-h-dvh items-start justify-center py-8 md:items-center">
      <div className="w-full max-w-sm rounded-xl border border-borde bg-superficie p-6">
        <p className="mb-1 font-semibold text-primario">Consultorio</p>
        <h1 className="mb-4 text-2xl font-semibold">{titulo}</h1>
        {children}
        <p className="mt-6 text-sm text-texto-suave">
          Acceso restringido. Toda actividad queda registrada.
        </p>
      </div>
    </main>
  );
}
