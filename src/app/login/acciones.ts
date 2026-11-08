"use server";

import { redirect } from "next/navigation";
import { db } from "@/db/client";
import type { EstadoAccion } from "@/server/acciones";
import {
  cambiarPassword,
  cerrarSesion,
  iniciarSesion,
  opcionesDesdeEnv,
  verificarSegundoFactor,
} from "@/server/auth/acceso";
import { leerTokens, unirTokens } from "@/server/auth/dispositivo";
import {
  agentePeticion,
  borrarCookie,
  fijarCookie,
  leerCookie,
  nombreCookie,
  nombreCookieDispositivo,
  nombreCookiePendiente,
  obtenerSesion,
  origenPeticion,
} from "@/server/auth/sesion-next";

export async function accionLogin(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const usuario = String(fd.get("usuario") ?? "");
  const password = String(fd.get("password") ?? "");
  if (!usuario || !password)
    return { error: "Escribe tu usuario y contraseña.", valores: { usuario } };
  const r = await iniciarSesion(db(), {
    usuario,
    password,
    origen: await origenPeticion(),
    agente: await agentePeticion(),
    dispositivos: leerTokens(await leerCookie(nombreCookieDispositivo())),
  });
  if (!r.ok) return { error: r.error, valores: { usuario } };
  if (r.pendienteMfa) {
    await fijarCookie(nombreCookiePendiente(), r.token);
    redirect("/login/codigo");
  }
  // Dispositivo de confianza: no se vuelve a pedir el código TOTP.
  await fijarCookie(nombreCookie(), r.token, opcionesDesdeEnv().maxHoras * 3600);
  redirect(r.debeCambiarPassword ? "/cuenta/contrasena" : "/hoy");
}

export async function accionCodigo(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const token = await leerCookie(nombreCookiePendiente());
  if (!token) redirect("/login?motivo=expirada");
  const r = await verificarSegundoFactor(
    db(),
    token,
    String(fd.get("codigo") ?? ""),
    await origenPeticion(),
  );
  if (!r.ok) {
    if (r.reiniciar) {
      await borrarCookie(nombreCookiePendiente());
      redirect(`/login?motivo=${encodeURIComponent(r.error)}`);
    }
    return { error: r.error };
  }
  const op = opcionesDesdeEnv();
  await borrarCookie(nombreCookiePendiente());
  await fijarCookie(nombreCookie(), token, op.maxHoras * 3600);
  if (r.dispositivo) {
    const previos = leerTokens(await leerCookie(nombreCookieDispositivo()));
    await fijarCookie(
      nombreCookieDispositivo(),
      unirTokens(r.dispositivo, previos),
      op.dispositivoDias * 86400,
    );
  }
  redirect(r.debeCambiarPassword ? "/cuenta/contrasena" : "/hoy");
}

export async function accionCambiarPassword(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const s = await obtenerSesion();
  if (!s) redirect("/login");
  const nueva = String(fd.get("nueva") ?? "");
  if (nueva !== String(fd.get("confirmacion") ?? "")) {
    return {
      error: "Revisa los campos.",
      campos: { confirmacion: "Las contraseñas no coinciden" },
    };
  }
  const r = await cambiarPassword(
    db(),
    s.id,
    String(fd.get("actual") ?? ""),
    nueva,
    await origenPeticion(),
    leerTokens(await leerCookie(nombreCookieDispositivo())),
  );
  if (!r.ok) return { error: r.errores.join(" "), campos: { nueva: r.errores[0] ?? "" } };
  redirect("/hoy");
}

export async function accionCerrarSesion(
  motivo: "usuario" | "inactividad" = "usuario",
): Promise<void> {
  const token = await leerCookie(nombreCookie());
  if (token) await cerrarSesion(db(), token, await origenPeticion(), motivo);
  await borrarCookie(nombreCookie());
  redirect(motivo === "inactividad" ? "/login?motivo=inactividad" : "/login");
}
