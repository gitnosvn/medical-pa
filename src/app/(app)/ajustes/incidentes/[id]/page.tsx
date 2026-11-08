import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EncabezadoPagina, Tarjeta } from "@/components/ui/basicos";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ErrorNoEncontrado } from "@/server/contexto";
import { obtenerIncidente } from "@/server/datos/administracion";
import { FormIncidente } from "../form";

export const metadata: Metadata = { title: "Incidente" };

/** datetime-local en hora de Lima (UTC−5). */
const local = (d: Date | null) =>
  d ? new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 16) : "";

export default async function IncidentePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ guardado?: string }>;
}) {
  const [{ id }, { guardado }] = await Promise.all([params, searchParams]);
  const ctx = await exigirContexto();
  const i = await obtenerIncidente(ctx, id).catch((e) => {
    if (e instanceof ErrorNoEncontrado) notFound();
    throw e;
  });
  return (
    <>
      <EncabezadoPagina titulo="Incidente" descripcion={i.titulo} />
      <Tarjeta>
        <FormIncidente
          id={i.id}
          guardado={guardado === "1"}
          inicial={{
            ...i,
            fechaDeteccion: local(i.fechaDeteccion),
            fechaIncidente: local(i.fechaIncidente),
          }}
        />
      </Tarjeta>
    </>
  );
}
