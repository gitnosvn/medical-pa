import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { obtenerSesion } from "@/server/auth/sesion-next";
import { FormLogin } from "./formularios";
import { MarcoAcceso } from "./marco";

export const metadata: Metadata = { title: "Iniciar sesión" };

const MOTIVOS: Record<string, string> = {
  inactividad: "Tu sesión se cerró por inactividad.",
  expirada: "La verificación expiró. Vuelve a iniciar sesión.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ motivo?: string }>;
}) {
  if (await obtenerSesion()) redirect("/hoy");
  const { motivo } = await searchParams;
  const aviso = motivo ? (MOTIVOS[motivo] ?? motivo.slice(0, 200)) : undefined;
  return (
    <MarcoAcceso titulo="Iniciar sesión">
      <FormLogin aviso={aviso} />
    </MarcoAcceso>
  );
}
