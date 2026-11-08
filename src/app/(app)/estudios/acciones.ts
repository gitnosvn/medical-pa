"use server";

import { revalidatePath } from "next/cache";
import { ejecutar, formAObjeto, type EstadoAccion } from "@/server/acciones";
import { exigirContexto } from "@/server/auth/sesion-next";
import { anularEstudio, registrarResultado, solicitarEstudio } from "@/server/datos/estudios";

export async function accionSolicitarEstudio(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await solicitarEstudio(ctx, datos);
    return { ok: true, mensaje: "Estudio solicitado." };
  }, datos);
  if (r.ok) {
    revalidatePath(`/pacientes/${String(datos.pacienteId)}`);
    if (datos.atencionId) revalidatePath(`/atenciones/${String(datos.atencionId)}`);
  }
  return r;
}

export async function accionResultadoEstudio(
  id: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await registrarResultado(ctx, id, datos);
    return { ok: true, mensaje: "Resultado registrado." };
  }, datos);
  if (r.ok) revalidatePath(`/estudios/${id}`);
  return r;
}

export async function accionAnularEstudio(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const id = String(fd.get("id") ?? "");
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await anularEstudio(ctx, id, String(fd.get("motivo") ?? ""));
  });
  if (r.ok !== false && !r.error) revalidatePath(`/estudios/${id}`);
  return r;
}
