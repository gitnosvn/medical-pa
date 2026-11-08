import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { leerCookie, nombreCookiePendiente } from "@/server/auth/sesion-next";
import { FormCodigo } from "../formularios";
import { MarcoAcceso } from "../marco";

export const metadata: Metadata = { title: "Verificación" };

export default async function CodigoPage() {
  if (!(await leerCookie(nombreCookiePendiente()))) redirect("/login");
  return (
    <MarcoAcceso titulo="Segundo factor">
      <FormCodigo />
    </MarcoAcceso>
  );
}
