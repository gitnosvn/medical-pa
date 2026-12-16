import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { generate } from "otplib";

export const DIR_AUTH = join("tests", "e2e", ".auth");
export const RUTA_DATOS = join(DIR_AUTH, "datos.json");

export interface Credencial {
  usuario: string;
  password: string;
  secreto: string;
}

/** Datos creados por la preparación (todos ficticios). */
export interface DatosE2E {
  usuarios: Record<string, Credencial>;
  pacientes: { adulto: string; menor: string; asistente: string; otro: string };
  atenciones: { firmada: string; borrador: string };
  fase2: {
    citaHoy: string;
    citaManana: string;
    recetaEmitida: string;
    recetaBorrador: string;
    estudio: string;
    documento: string;
    documentoConsentimiento: string;
  };
  fase3: { cobro: string; presupuesto: string };
}

export function datos(): DatosE2E {
  return JSON.parse(readFileSync(RUTA_DATOS, "utf8")) as DatosE2E;
}

export const estado = (rol: "profesional" | "asistente" | "admin") => join(DIR_AUTH, `${rol}.json`);

export function codigoTotp(secreto: string): Promise<string> {
  return generate({ secret: secreto });
}

/** Inicio de sesión completo por la interfaz (contraseña + código TOTP). */
export async function iniciarSesion(page: Page, c: Credencial): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Usuario").fill(c.usuario);
  await page.getByLabel("Contraseña").fill(c.password);
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForURL("**/login/codigo");
  await page.getByLabel("Código de 6 dígitos").fill(await codigoTotp(c.secreto));
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}
