"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { ejecutar, formAObjeto, type EstadoAccion } from "@/server/acciones";
import { exigirContexto } from "@/server/auth/sesion-next";
import {
  actualizarUsuario,
  cambiarActivoUsuario,
  crearUsuario,
  guardarConfiguracion,
  guardarIncidente,
  restablecerAcceso,
  verificarAuditoria,
  type CredencialesIniciales,
} from "@/server/datos/administracion";

export interface EstadoCredenciales extends EstadoAccion {
  credenciales?: { usuario: string; password: string; secreto: string; qr: string };
}

async function mostrar(c: CredencialesIniciales): Promise<EstadoCredenciales["credenciales"]> {
  return {
    usuario: c.usuario,
    password: c.passwordTemporal,
    secreto: c.secretoTotp,
    qr: await QRCode.toDataURL(c.uriTotp, { margin: 1, width: 220 }),
  };
}

function datosUsuario(fd: FormData) {
  const o = formAObjeto(fd);
  o.roles = fd.getAll("roles").map(String);
  return o;
}

export async function accionCrearUsuario(
  _: EstadoCredenciales,
  fd: FormData,
): Promise<EstadoCredenciales> {
  const datos = datosUsuario(fd);
  let credenciales: EstadoCredenciales["credenciales"];
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    credenciales = await mostrar(await crearUsuario(ctx, datos));
    revalidatePath("/ajustes/usuarios");
  }, datos);
  return { ...r, credenciales };
}

export async function accionEditarUsuario(
  id: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = datosUsuario(fd);
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await actualizarUsuario(ctx, id, datos);
    revalidatePath("/ajustes/usuarios");
    return { ok: true, mensaje: "Usuario actualizado." };
  }, datos);
}

export async function accionRestablecer(
  _: EstadoCredenciales,
  fd: FormData,
): Promise<EstadoCredenciales> {
  let credenciales: EstadoCredenciales["credenciales"];
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    credenciales = await mostrar(await restablecerAcceso(ctx, String(fd.get("id"))));
    revalidatePath("/ajustes/usuarios");
  });
  return { ...r, credenciales };
}

export async function accionActivoUsuario(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await cambiarActivoUsuario(
      ctx,
      String(fd.get("id")),
      fd.get("activo") === "true",
      String(fd.get("motivo") ?? ""),
    );
    revalidatePath("/ajustes/usuarios");
  });
}

export async function accionVerificarAuditoria(): Promise<EstadoAccion> {
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    const r = await verificarAuditoria(ctx);
    return r.primeraAlterada
      ? {
          error: `¡Alerta! La cadena de auditoría está alterada desde el registro ${r.primeraAlterada}. Registra un incidente.`,
        }
      : { ok: true, mensaje: `Cadena íntegra: ${r.total} registros verificados.` };
  });
}

export async function accionGuardarIncidente(
  id: string | null,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  let nuevoId = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    nuevoId = await guardarIncidente(ctx, id, datos);
  }, datos);
  if (r.error) return r;
  revalidatePath("/ajustes/incidentes");
  redirect(`/ajustes/incidentes/${nuevoId}?guardado=1`);
}

export async function accionGuardarConfiguracion(
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  datos.asistenteVeClinico = datos.asistenteVeClinico === true;
  datos.recordatoriosActivos = datos.recordatoriosActivos === true;
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await guardarConfiguracion(ctx, datos);
    revalidatePath("/ajustes");
    return { ok: true, mensaje: "Configuración guardada." };
  }, datos);
}
