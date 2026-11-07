import type { Metadata } from "next";
import { EncabezadoPagina, EstadoVacio } from "@/components/ui/basicos";

export const metadata: Metadata = { title: "Caja" };

export default function CajaPage() {
  return (
    <>
      <EncabezadoPagina titulo="Caja" descripcion="Cobros, presupuestos y saldos en soles (PEN)." />
      <EstadoVacio>La caja se implementa en la Fase 3.</EstadoVacio>
    </>
  );
}
