import type { ReactNode } from "react";

export interface Columna<T> {
  clave: string;
  titulo: string;
  celda: (fila: T) => ReactNode;
  /** Columna principal: título de la tarjeta en móvil. */
  principal?: boolean;
  alinear?: "izq" | "der";
}

/**
 * Tabla en tableta y computadora (≥ 768 px); lista de tarjetas en iPhone.
 * Solo una de las dos vistas está visible (la otra es display:none y queda
 * fuera del árbol de accesibilidad).
 */
export function TablaResponsive<T>({
  filas,
  columnas,
  claveFila,
  titulo,
  accion,
}: {
  filas: T[];
  columnas: Columna<T>[];
  claveFila: (fila: T) => string;
  titulo: string;
  accion?: (fila: T) => ReactNode;
}) {
  const principal = columnas.find((c) => c.principal) ?? columnas[0];
  const resto = columnas.filter((c) => c !== principal);
  return (
    <>
      <ul className="flex flex-col gap-2 md:hidden" aria-label={titulo}>
        {filas.map((f) => (
          <li key={claveFila(f)} className="rounded-xl border border-borde bg-superficie p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 font-semibold break-words">{principal?.celda(f)}</div>
              {accion ? <div className="shrink-0">{accion(f)}</div> : null}
            </div>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              {resto.map((c) => (
                <div key={c.clave} className="contents">
                  <dt className="text-texto-suave">{c.titulo}</dt>
                  <dd className="min-w-0 break-words">{c.celda(f)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-xl border border-borde bg-superficie md:block">
        <table className="w-full text-left">
          <caption className="sr-only">{titulo}</caption>
          <thead className="border-b border-borde bg-fondo text-sm">
            <tr>
              {columnas.map((c) => (
                <th
                  key={c.clave}
                  scope="col"
                  className={`px-3 py-2 font-semibold ${c.alinear === "der" ? "text-right" : ""}`}
                >
                  {c.titulo}
                </th>
              ))}
              {accion ? (
                <th scope="col" className="px-3 py-2">
                  <span className="sr-only">Acciones</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={claveFila(f)} className="border-b border-borde last:border-0">
                {columnas.map((c) => (
                  <td
                    key={c.clave}
                    className={`px-3 py-2 ${c.alinear === "der" ? "text-right" : ""}`}
                  >
                    {c.celda(f)}
                  </td>
                ))}
                {accion ? <td className="px-3 py-1 text-right">{accion(f)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
