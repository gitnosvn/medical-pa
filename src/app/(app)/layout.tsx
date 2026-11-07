import { connection } from "next/server";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";

export default async function AppLayout({ children }: { children: ReactNode }) {
  // Render dinámico por petición: necesario para la CSP con nonce y para
  // que ninguna vista con datos quede prerenderizada o en caché.
  await connection();
  const demo = process.env.APP_DEMO_MODE === "true";
  return <AppShell demo={demo}>{children}</AppShell>;
}
