import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EncabezadoPagina, Tarjeta } from "@/components/ui/basicos";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ErrorNoEncontrado, exigir } from "@/server/contexto";
import { obtenerPacienteBasico } from "@/server/datos/pacientes";
import { nombreCompleto } from "@/lib/formato";
import { accionEditarPaciente } from "../../acciones";
import { FormPaciente } from "../../form-paciente";
import { db } from "@/db/client";
import { responsable } from "@/db/schema";
import { eq, sql } from "drizzle-orm";

export const metadata: Metadata = { title: "Editar paciente" };

export default async function EditarPacientePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await exigirContexto();
  await exigir(ctx, "paciente.editar", { accion: "PACIENTE_EDITAR", pacienteId: id });
  const p = await obtenerPacienteBasico(ctx, id).catch((e) => {
    if (e instanceof ErrorNoEncontrado) notFound();
    throw e;
  });
  const [r] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(responsable)
    .where(eq(responsable.pacienteId, id));
  return (
    <>
      <EncabezadoPagina titulo="Editar datos" descripcion={`${nombreCompleto(p)} · ${p.nhc}`} />
      <Tarjeta>
        <FormPaciente
          accion={accionEditarPaciente.bind(null, id)}
          tieneResponsable={(r?.n ?? 0) > 0}
          inicial={{
            ...p,
            numeroDocumento: p.documentoProvisional ? "" : p.numeroDocumento,
          }}
          textoEnviar="Guardar cambios"
        />
      </Tarjeta>
    </>
  );
}
