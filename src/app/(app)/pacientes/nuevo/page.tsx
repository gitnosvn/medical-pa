import type { Metadata } from "next";
import { EncabezadoPagina, Tarjeta } from "@/components/ui/basicos";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import { accionCrearPaciente, accionCrearPacienteYAdmitir } from "../acciones";
import { FormPaciente } from "../form-paciente";

export const metadata: Metadata = { title: "Nuevo paciente" };

export default async function NuevoPacientePage({
  searchParams,
}: {
  searchParams: Promise<{ admitir?: string }>;
}) {
  const admitir = (await searchParams).admitir === "1";
  const ctx = await exigirContexto();
  await exigir(ctx, "paciente.editar", { accion: "PACIENTE_CREAR" });
  return (
    <>
      <EncabezadoPagina
        titulo="Nuevo paciente"
        descripcion={`El número de historia se asigna automáticamente.${admitir ? " Al registrarlo vuelves a la admisión." : ""}`}
      />
      <Tarjeta>
        <FormPaciente
          accion={admitir ? accionCrearPacienteYAdmitir : accionCrearPaciente}
          textoEnviar={admitir ? "Registrar y admitir" : "Registrar paciente"}
        />
      </Tarjeta>
    </>
  );
}
