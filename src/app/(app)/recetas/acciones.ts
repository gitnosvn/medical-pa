"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ejecutar, formAObjeto, type EstadoAccion } from "@/server/acciones";
import { exigirContexto } from "@/server/auth/sesion-next";
import {
  anularReceta,
  aplicarPlantillaReceta,
  crearReceta,
  descartarReceta,
  emitirReceta,
  guardarPlantillaReceta,
  guardarReceta,
  type LineaReceta,
} from "@/server/datos/recetas";

/** Crea un borrador de receta (desde la ficha o la atención) y abre el editor. */
export async function accionNuevaReceta(fd: FormData): Promise<void> {
  const ctx = await exigirContexto();
  const atencionId = String(fd.get("atencionId") ?? "") || null;
  const id = await crearReceta(ctx, {
    pacienteId: String(fd.get("pacienteId") ?? ""),
    atencionId,
  });
  // Desde la consulta, la receta se edita en la misma atención (tras el tratamiento).
  if (atencionId && fd.get("volver") === "atencion") {
    revalidatePath(`/atenciones/${atencionId}`);
    redirect(`/atenciones/${atencionId}#receta`);
  }
  redirect(`/recetas/${id}`);
}

export async function accionGuardarReceta(
  id: string,
  datos: { indicacionesGenerales: string; lineas: LineaReceta[] },
): Promise<EstadoAccion> {
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await guardarReceta(ctx, id, datos);
    return { ok: true, mensaje: "Borrador guardado." };
  });
}

export async function accionEmitirReceta(
  id: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    const numero = await emitirReceta(ctx, id, datos);
    return { ok: true, mensaje: `Receta N.° ${numero} emitida.` };
  }, datos);
  if (r.ok) revalidatePath(`/recetas/${id}`);
  return r;
}

export async function accionAnularReceta(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const id = String(fd.get("id") ?? "");
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await anularReceta(ctx, id, String(fd.get("motivo") ?? ""));
  });
  if (r.ok) revalidatePath(`/recetas/${id}`);
  return r;
}

export async function accionDescartarReceta(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  let pacienteId = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    pacienteId = await descartarReceta(ctx, String(fd.get("id") ?? ""));
  });
  if (r.error) return r;
  redirect(`/pacientes/${pacienteId}?tab=recetas`);
}

export async function accionGuardarPlantillaReceta(
  id: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await guardarPlantillaReceta(ctx, id, String(fd.get("nombre") ?? ""));
    return { ok: true, mensaje: "Plantilla guardada." };
  });
}

export async function accionAplicarPlantilla(
  id: string,
  plantillaId: string,
): Promise<EstadoAccion> {
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await aplicarPlantillaReceta(ctx, id, plantillaId);
  });
  if (r.ok !== false && !r.error) revalidatePath(`/recetas/${id}`);
  return r;
}
