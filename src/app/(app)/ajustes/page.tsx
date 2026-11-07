import type { Metadata } from "next";
import Link from "next/link";
import { EncabezadoPagina, Tarjeta } from "@/components/ui/basicos";

export const metadata: Metadata = { title: "Ajustes" };

export default function AjustesPage() {
  return (
    <>
      <EncabezadoPagina
        titulo="Ajustes"
        descripcion="Configuración del consultorio y del sistema."
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Tarjeta titulo="Interfaz">
          <Link
            href="/ajustes/sistema-diseno"
            className="inline-flex min-h-tactil items-center font-medium text-primario underline underline-offset-4"
          >
            Ver el sistema de diseño
          </Link>
        </Tarjeta>
        <Tarjeta titulo="Consultorio">
          <p className="text-texto-suave">Datos del profesional, usuarios y roles: Fase 1.</p>
        </Tarjeta>
      </div>
    </>
  );
}
