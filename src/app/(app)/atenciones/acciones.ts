"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ejecutar, type EstadoAccion } from "@/server/acciones";
import { exigirContexto } from "@/server/auth/sesion-next";
import {
  agregarDiagnostico,
  corregirAtencion,
  descartarBorrador,
  firmarAtencion,
  guardarBorrador,
  quitarDiagnostico,
} from "@/server/datos/atenciones";

/** Autoguardado del borrador en el servidor. */
export async function accionGuardarBorrador(
  id: string,
  datos: Record<string, unknown>,
): Promise<EstadoAccion & { guardadoEn?: string }> {
  let guardadoEn: string | undefined;
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    guardadoEn = (await guardarBorrador(ctx, id, datos)).toISOString();
  });
  return { ...r, guardadoEn };
}

export async function accionAgregarDiagnostico(
  atencionId: string,
  datos: { cie10: string; tipo: "P" | "D" | "R"; descripcion?: string },
): Promise<EstadoAccion> {
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await agregarDiagnostico(ctx, atencionId, datos);
    revalidatePath(`/atenciones/${atencionId}`);
  });
}

export async function accionQuitarDiagnostico(
  atencionId: string,
  diagnosticoId: string,
): Promise<EstadoAccion> {
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await quitarDiagnostico(ctx, diagnosticoId);
    revalidatePath(`/atenciones/${atencionId}`);
  });
}

export async function accionFirmar(id: string): Promise<EstadoAccion> {
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await firmarAtencion(ctx, id);
  });
  if (r.error) return r;
  revalidatePath(`/atenciones/${id}`);
  return { ok: true, mensaje: "Atención firmada." };
}

export async function accionDescartar(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  let pacienteId = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    pacienteId = await descartarBorrador(ctx, String(fd.get("id")), String(fd.get("motivo") ?? ""));
  });
  if (r.error) return r;
  redirect(`/pacientes/${pacienteId}`);
}

export async function accionCorregir(
  id: string,
  datos: { motivo: string; contenido: Record<string, unknown>; diagnosticos: unknown[] },
): Promise<EstadoAccion> {
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    const version = await corregirAtencion(ctx, id, datos);
    revalidatePath(`/atenciones/${id}`);
    return { ok: true, mensaje: `Corrección registrada como versión ${version}.` };
  });
}
