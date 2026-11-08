import type { Metadata } from "next";
import Link from "next/link";
import { EncabezadoPagina, EstadoVacio } from "@/components/ui/basicos";
import { EnlaceBoton } from "@/components/ui/boton";
import { IconoBuscar } from "@/components/ui/iconos";
import { TablaResponsive, type Columna } from "@/components/ui/tabla-responsive";
import { exigirContexto } from "@/server/auth/sesion-next";
import { puede } from "@/server/contexto";
import { listarPacientes, type PacienteLista } from "@/server/datos/pacientes";

export const metadata: Metadata = { title: "Pacientes" };

const COLUMNAS: Columna<PacienteLista>[] = [
  {
    clave: "nombre",
    titulo: "Paciente",
    principal: true,
    celda: (p) => (
      <Link
        href={`/pacientes/${p.id}`}
        className="inline-flex min-h-tactil items-center font-semibold text-primario underline-offset-4 hover:underline"
      >
        {p.nombreCompleto}
      </Link>
    ),
  },
  { clave: "nhc", titulo: "N.º historia", celda: (p) => p.nhc },
  { clave: "doc", titulo: "Documento", celda: (p) => p.documento },
  { clave: "edad", titulo: "Edad", celda: (p) => p.edad },
  { clave: "tel", titulo: "Teléfono", celda: (p) => p.telefono ?? "—" },
];

export default async function PacientesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const ctx = await exigirContexto();
  const { q = "" } = await searchParams;
  const pacientes = await listarPacientes(ctx, q);
  return (
    <>
      <EncabezadoPagina
        titulo="Pacientes"
        descripcion={q ? `Resultados para «${q}»` : "Atendidos o actualizados recientemente."}
        acciones={
          puede(ctx, "paciente.editar") ? (
            <EnlaceBoton href="/pacientes/nuevo">Nuevo paciente</EnlaceBoton>
          ) : null
        }
      />
      <form role="search" className="mb-4 flex gap-2" action="/pacientes">
        <label htmlFor="q-pacientes" className="sr-only">
          Buscar pacientes
        </label>
        <input
          id="q-pacientes"
          name="q"
          type="search"
          enterKeyHint="search"
          defaultValue={q}
          placeholder="Nombre, DNI, N.º historia o teléfono"
          className="min-h-tactil w-full min-w-0 rounded-lg border border-borde-control bg-superficie px-3"
        />
        <button
          type="submit"
          className="inline-flex min-h-tactil min-w-tactil items-center justify-center rounded-lg bg-primario px-3 text-sobre-primario"
        >
          <IconoBuscar />
          <span className="sr-only">Buscar</span>
        </button>
      </form>
      {pacientes.length ? (
        <TablaResponsive
          titulo="Lista de pacientes"
          filas={pacientes}
          columnas={COLUMNAS}
          claveFila={(p) => p.id}
        />
      ) : (
        <EstadoVacio>
          {q ? "Ningún paciente coincide con la búsqueda." : "Aún no hay pacientes."}
        </EstadoVacio>
      )}
    </>
  );
}
