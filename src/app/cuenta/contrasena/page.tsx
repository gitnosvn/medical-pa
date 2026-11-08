import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormCambiarPassword } from "@/app/login/formularios";
import { MarcoAcceso } from "@/app/login/marco";
import { obtenerSesion } from "@/server/auth/sesion-next";

export const metadata: Metadata = { title: "Cambiar contraseña" };

export default async function CambiarPasswordPage() {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  return (
    <MarcoAcceso titulo={s.debeCambiarPassword ? "Crea tu contraseña" : "Cambiar contraseña"}>
      {s.debeCambiarPassword ? (
        <p className="mb-4 text-texto-suave">
          Debes reemplazar la contraseña temporal antes de continuar.
        </p>
      ) : null}
      <FormCambiarPassword />
    </MarcoAcceso>
  );
}
