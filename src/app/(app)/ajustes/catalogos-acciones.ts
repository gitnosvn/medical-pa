"use server";

import { revalidatePath } from "next/cache";
import { ejecutar, formAObjeto, type EstadoAccion } from "@/server/acciones";
import { exigirContexto } from "@/server/auth/sesion-next";
import { cambiarActivaPlantilla, guardarPlantilla } from "@/server/datos/documentos";
import { cambiarActivoMedicamento, crearMedicamento } from "@/server/datos/medicamentos";

export async function accionCrearMedicamento(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await crearMedicamento(ctx, datos);
    return { ok: true, mensaje: "Medicamento agregado." };
  }, datos);
  if (r.ok) revalidatePath("/ajustes/medicamentos");
  return r;
}

export async function accionActivoMedicamento(fd: FormData): Promise<void> {
  const ctx = await exigirContexto();
  await cambiarActivoMedicamento(ctx, String(fd.get("id") ?? ""), fd.get("activo") === "true");
  revalidatePath("/ajustes/medicamentos");
}

export async function accionGuardarPlantilla(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    const v = await guardarPlantilla(ctx, datos);
    return { ok: true, mensaje: `Guardada como versión ${v}.` };
  }, datos);
  if (r.ok) revalidatePath("/ajustes/plantillas");
  return r;
}

export async function accionActivaPlantilla(fd: FormData): Promise<void> {
  const ctx = await exigirContexto();
  await cambiarActivaPlantilla(ctx, String(fd.get("id") ?? ""), fd.get("activa") === "true");
  revalidatePath("/ajustes/plantillas");
}
