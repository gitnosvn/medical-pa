import type { Metadata } from "next";
import Link from "next/link";
import { EncabezadoPagina, EstadoVacio, Insignia, Tarjeta } from "@/components/ui/basicos";
import { fechaHora } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { listarIncidentes } from "@/server/datos/administracion";
import { FormIncidente } from "./form";

export const metadata: Metadata = { title: "Incidentes" };

export default async function IncidentesPage() {
  const ctx = await exigirContexto();
  const lista = await listarIncidentes(ctx);
  return (
    <>
      <EncabezadoPagina
        titulo="Incidentes de seguridad"
        descripcion="Registro de incidentes, medidas y notificaciones."
      />
      <div className="flex flex-col gap-4">
        {lista.length ? (
          <ul className="flex flex-col gap-2" aria-label="Incidentes">
            {lista.map((i) => (
              <li key={i.id} className="rounded-xl border border-borde bg-superficie p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/ajustes/incidentes/${i.id}`}
                    className="inline-flex min-h-tactil items-center font-semibold text-primario underline-offset-4 hover:underline"
                  >
                    {i.titulo}
                  </Link>
                  <Insignia tono={i.estado === "CERRADO" ? "exito" : "aviso"}>
                    {i.estado.replace("_", " ").toLowerCase()}
                  </Insignia>
                </div>
                <p className="text-sm text-texto-suave">Detectado: {fechaHora(i.fechaDeteccion)}</p>
              </li>
            ))}
          </ul>
        ) : (
          <EstadoVacio>Sin incidentes registrados.</EstadoVacio>
        )}
        <Tarjeta titulo="Registrar incidente">
          <FormIncidente id={null} />
        </Tarjeta>
      </div>
    </>
  );
}
