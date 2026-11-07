import type { Metadata } from "next";
import { EncabezadoPagina, EstadoVacio } from "@/components/ui/basicos";

export const metadata: Metadata = { title: "Agenda" };

export default function AgendaPage() {
  return (
    <>
      <EncabezadoPagina titulo="Agenda" descripcion="Citas, estados y lista de espera." />
      <EstadoVacio>La agenda se implementa en la Fase 2.</EstadoVacio>
    </>
  );
}
