import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db/client";
import type { Contexto } from "../contexto";
import { validarSesion, type UsuarioSesion } from "./acceso";

/**
 * Cookie de sesión: HttpOnly, SameSite=Strict y, con HTTPS, Secure y prefijo
 * __Host- (sin dominio, ruta /). La cookie de sesión dura lo mismo que la
 * sesión (SESSION_MAX_HOURS) y sobrevive al cierre del navegador; la de
 * dispositivo de confianza dura MFA_DISPOSITIVO_DIAS.
 */
const seguro = () => (process.env.APP_URL ?? "").startsWith("https://");
export const nombreCookie = () => (seguro() ? "__Host-sesion" : "sesion");
export const nombreCookiePendiente = () => (seguro() ? "__Host-sesion-mfa" : "sesion-mfa");
export const nombreCookieDispositivo = () => (seguro() ? "__Host-dispositivo" : "dispositivo");

const opcionesCookie = () => ({
  httpOnly: true,
  secure: seguro(),
  sameSite: "strict" as const,
  path: "/",
});

/** maxAgeSegundos omitido: cookie de sesión del navegador (p. ej. la pendiente de TOTP). */
export async function fijarCookie(
  nombre: string,
  token: string,
  maxAgeSegundos?: number,
): Promise<void> {
  (await cookies()).set(nombre, token, {
    ...opcionesCookie(),
    ...(maxAgeSegundos ? { maxAge: maxAgeSegundos } : {}),
  });
}

export async function borrarCookie(nombre: string): Promise<void> {
  (await cookies()).set(nombre, "", { ...opcionesCookie(), maxAge: 0 });
}

export async function leerCookie(nombre: string): Promise<string | undefined> {
  return (await cookies()).get(nombre)?.value;
}

/** IP de origen tal como la entrega Caddy (único punto de entrada). */
export async function origenPeticion(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

export async function agentePeticion(): Promise<string | null> {
  return (await headers()).get("user-agent");
}

/** Sesión válida de la petición actual (memorizada durante la petición). */
export const obtenerSesion = cache(async (): Promise<UsuarioSesion | null> => {
  const token = await leerCookie(nombreCookie());
  if (!token) return null;
  return validarSesion(db(), token, await origenPeticion());
});

/** Contexto autenticado o redirección al inicio de sesión. */
export const exigirContexto = cache(async (): Promise<Contexto & { sesion: UsuarioSesion }> => {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  if (s.debeCambiarPassword) redirect("/cuenta/contrasena");
  return {
    db: db(),
    usuario: {
      id: s.id,
      nombre: s.nombre,
      usuario: s.usuario,
      roles: s.roles,
      colegiatura: s.colegiatura,
    },
    permisos: s.permisos,
    origen: await origenPeticion(),
    sesion: s,
  };
});
