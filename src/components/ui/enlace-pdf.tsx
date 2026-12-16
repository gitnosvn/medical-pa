import type { ReactNode } from "react";
import { clasesBoton } from "./boton";

/**
 * Abre el PDF en una pestaña nueva (en Safari se imprime o se comparte desde
 * ahí). La impresión queda auditada en el servidor.
 */
export function EnlacePdf({
  tipo,
  id,
  children = "Imprimir / PDF",
  variante = "secundario",
  className = "",
}: {
  tipo: "receta" | "atencion" | "documento" | "estudio" | "paciente" | "cobro" | "presupuesto";
  id: string;
  children?: ReactNode;
  variante?: "primario" | "secundario" | "fantasma";
  className?: string;
}) {
  return (
    <a
      href={`/api/imprimir/${tipo}/${id}`}
      target="_blank"
      rel="noopener"
      className={clasesBoton(variante, className)}
      data-testid={`pdf-${tipo}`}
    >
      {children}
    </a>
  );
}
