import { connection } from "next/server";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ETIQUETA_ROL } from "@/server/permisos";

export default async function AppLayout({ children }: { children: ReactNode }) {
  // Render dinámico por petición: CSP con nonce y ninguna vista con datos en caché.
  await connection();
  const ctx = await exigirContexto();
  const demo = process.env.APP_DEMO_MODE === "true";
  return (
    <AppShell
      demo={demo}
      usuario={{
        nombre: ctx.usuario.nombre,
        roles: ctx.usuario.roles.map((r) => ETIQUETA_ROL[r]).join(" · "),
      }}
      admin={ctx.permisos.has("usuarios.gestionar") || ctx.permisos.has("auditoria.leer")}
      inactividadMinutos={ctx.sesion.inactividadMinutos}
    >
      {children}
    </AppShell>
  );
}
