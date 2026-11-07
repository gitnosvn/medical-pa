import type { Metadata } from "next";
import { EncabezadoPagina, EstadoVacio } from "@/components/ui/basicos";

export const metadata: Metadata = { title: "Pacientes" };

export default function PacientesPage() {
  return (
    <>
      <EncabezadoPagina titulo="Pacientes" descripcion="Fichas, antecedentes y línea de tiempo." />
      <EstadoVacio>
        La lista y la ficha de pacientes se implementan en la Fase 1, tras el inicio de sesión.
      </EstadoVacio>
    </>
  );
}
