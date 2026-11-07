import type { Metadata } from "next";
import { EncabezadoPagina, EstadoVacio, Tarjeta } from "@/components/ui/basicos";
import { fechaHora } from "@/lib/formato";

export const metadata: Metadata = { title: "Hoy" };

export default function HoyPage() {
  return (
    <>
      <EncabezadoPagina titulo="Hoy" descripcion={fechaHora(new Date())} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Tarjeta titulo="Citas">
          <EstadoVacio>Sin citas programadas. La agenda llega en la Fase 2.</EstadoVacio>
        </Tarjeta>
        <Tarjeta titulo="En espera">
          <EstadoVacio>Nadie en espera.</EstadoVacio>
        </Tarjeta>
        <Tarjeta titulo="Pendientes de firma">
          <EstadoVacio>No hay atenciones por firmar.</EstadoVacio>
        </Tarjeta>
        <Tarjeta titulo="Cobros abiertos">
          <EstadoVacio>No hay cobros pendientes.</EstadoVacio>
        </Tarjeta>
      </div>
    </>
  );
}
