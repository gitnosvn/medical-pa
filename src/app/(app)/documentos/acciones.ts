"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ejecutar, formAObjeto, type EstadoAccion } from "@/server/acciones";
import { exigirContexto } from "@/server/auth/sesion-next";
import {
  anularDocumento,
  crearConsentimiento,
  emitirDocumento,
  prepararDocumento,
  revocarConsentimiento,
} from "@/server/datos/documentos";

export interface EstadoPreparar extends EstadoAccion {
  titulo?: string;
  cuerpo?: string;
  plantillaId?: string;
}

/** Genera el texto a partir de la plantilla y los campos (no guarda nada). */
export async function accionPrepararDocumento(
  _: EstadoPreparar,
  fd: FormData,
): Promise<EstadoPreparar> {
  const datos = formAObjeto(fd);
  let res: { titulo: string; cuerpo: string } | undefined;
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    res = await prepararDocumento(ctx, datos);
  }, datos);
  if (r.error || !res) return r;
  return {
    ok: true,
    titulo: res.titulo,
    cuerpo: res.cuerpo,
    plantillaId: String(datos.plantillaId),
  };
}

export async function accionEmitirDocumento(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  let id = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    id = await emitirDocumento(ctx, datos);
  }, datos);
  if (r.error) return r;
  revalidatePath(`/pacientes/${String(datos.pacienteId)}`);
  redirect(`/documentos/${id}?emitido=1`);
}

export async function accionAnularDocumento(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const id = String(fd.get("id") ?? "");
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await anularDocumento(ctx, id, String(fd.get("motivo") ?? ""));
  });
  if (r.ok !== false && !r.error) revalidatePath(`/documentos/${id}`);
  return r;
}

export async function accionCrearConsentimiento(
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  let documentoId = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    const id = await crearConsentimiento(ctx, datos);
    const { obtenerConsentimiento } = await import("@/server/datos/documentos");
    documentoId = (await obtenerConsentimiento(ctx, id)).documentoId;
  }, datos);
  if (r.error) return r;
  revalidatePath(`/pacientes/${String(datos.pacienteId)}`);
  redirect(`/documentos/${documentoId}?emitido=1`);
}

export async function accionRevocarConsentimiento(
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await revocarConsentimiento(ctx, String(fd.get("id") ?? ""), String(fd.get("motivo") ?? ""));
  });
  if (!r.error) revalidatePath(`/documentos/${String(fd.get("documentoId") ?? "")}`);
  return r;
}
