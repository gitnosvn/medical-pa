import type { Metadata } from "next";
import Link from "next/link";
import { EncabezadoPagina, EstadoVacio, Tarjeta } from "@/components/ui/basicos";
import { fechaHora } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { puede } from "@/server/contexto";
import { pendientesDeFirma } from "@/server/datos/atenciones";

export const metadata: Metadata = { title: "Hoy" };

export default async function HoyPage() {
  const ctx = await exigirContexto();
  const pendientes =
    puede(ctx, "clinico.leer") && ctx.usuario.roles.includes("PROFESIONAL")
      ? await pendientesDeFirma(ctx)
      : null;
  return (
    <>
      <EncabezadoPagina titulo="Hoy" descripcion={fechaHora(new Date())} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Tarjeta titulo="Citas">
          <EstadoVacio>La agenda llega en la Fase 2.</EstadoVacio>
        </Tarjeta>
        <Tarjeta titulo="En espera">
          <EstadoVacio>La lista de espera llega en la Fase 2.</EstadoVacio>
        </Tarjeta>
        <Tarjeta titulo="Pendientes de firma">
          {pendientes === null ? (
            <EstadoVacio>Solo para profesionales.</EstadoVacio>
          ) : pendientes.length ? (
            <ul className="flex flex-col gap-1" data-testid="pendientes-firma">
              {pendientes.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/atenciones/${p.id}`}
                    className="flex min-h-tactil flex-col justify-center rounded-lg px-2 py-1 hover:bg-fondo"
                  >
                    <span className="font-medium text-primario">{p.paciente}</span>
                    <span className="text-sm text-texto-suave">
                      {fechaHora(p.fechaHora)} · {p.nhc}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EstadoVacio>No hay atenciones por firmar.</EstadoVacio>
          )}
        </Tarjeta>
        <Tarjeta titulo="Cobros abiertos">
          <EstadoVacio>La caja llega en la Fase 3.</EstadoVacio>
        </Tarjeta>
      </div>
    </>
  );
}
