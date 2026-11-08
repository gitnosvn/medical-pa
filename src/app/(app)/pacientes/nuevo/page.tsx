import type { Metadata } from "next";
import { EncabezadoPagina, Tarjeta } from "@/components/ui/basicos";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import { accionCrearPaciente } from "../acciones";
import { FormPaciente } from "../form-paciente";

export const metadata: Metadata = { title: "Nuevo paciente" };

export default async function NuevoPacientePage() {
  const ctx = await exigirContexto();
  await exigir(ctx, "paciente.editar", { accion: "PACIENTE_CREAR" });
  return (
    <>
      <EncabezadoPagina
        titulo="Nuevo paciente"
        descripcion="El número de historia se asigna automáticamente."
      />
      <Tarjeta>
        <FormPaciente accion={accionCrearPaciente} textoEnviar="Registrar paciente" />
      </Tarjeta>
    </>
  );
}
