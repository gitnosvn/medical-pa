"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ejecutar, formAObjeto, type EstadoAccion } from "@/server/acciones";
import { exigirContexto } from "@/server/auth/sesion-next";
import { enlaceTemporal, retirarAdjunto } from "@/server/datos/adjuntos";
import { crearBorrador } from "@/server/datos/atenciones";
import {
  actualizarPaciente,
  agregarResponsable,
  cambiarEstadoAntecedente,
  crearAntecedente,
  crearPaciente,
  eliminarResponsable,
} from "@/server/datos/pacientes";

/** Prepara los datos del formulario de paciente (casillas y responsable opcional). */
function datosPaciente(fd: FormData) {
  const o = formAObjeto(fd);
  o.sinDocumento = o.sinDocumento === true;
  o.recordatorioConsentimiento = o.recordatorioConsentimiento === true;
  const r = o.responsable as Record<string, string> | undefined;
  if (!r || !r.nombre?.trim()) delete o.responsable;
  return o;
}

export async function accionCrearPaciente(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const datos = datosPaciente(fd);
  let id = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    id = await crearPaciente(ctx, datos);
  }, datos);
  if (r.error) return r;
  redirect(`/pacientes/${id}`);
}

/** Alta desde «Admisión sin cita»: al registrar, vuelve a la admisión con el paciente elegido. */
export async function accionCrearPacienteYAdmitir(
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = datosPaciente(fd);
  let id = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    id = await crearPaciente(ctx, datos);
  }, datos);
  if (r.error) return r;
  redirect(`/agenda/admision?paciente=${id}`);
}

export async function accionEditarPaciente(
  id: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = datosPaciente(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await actualizarPaciente(ctx, id, datos);
  }, datos);
  if (r.error) return r;
  redirect(`/pacientes/${id}?tab=datos`);
}

export async function accionCrearAntecedente(
  pacienteId: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await crearAntecedente(ctx, pacienteId, datos);
    revalidatePath(`/pacientes/${pacienteId}`);
    return { ok: true, mensaje: "Antecedente registrado." };
  }, datos);
}

export async function accionEstadoAntecedente(fd: FormData): Promise<void> {
  const ctx = await exigirContexto();
  const estado = String(fd.get("estado"));
  if (estado !== "ACTIVO" && estado !== "RESUELTO" && estado !== "INACTIVO") return;
  await cambiarEstadoAntecedente(ctx, String(fd.get("id")), estado);
  revalidatePath(`/pacientes/${String(fd.get("pacienteId"))}`);
}

export async function accionAgregarResponsable(
  pacienteId: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await agregarResponsable(ctx, pacienteId, datos);
    revalidatePath(`/pacientes/${pacienteId}`);
    return { ok: true, mensaje: "Responsable agregado." };
  }, datos);
}

export async function accionEliminarResponsable(
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    await eliminarResponsable(ctx, String(fd.get("id")), String(fd.get("motivo") ?? ""));
    revalidatePath(`/pacientes/${String(fd.get("pacienteId"))}`);
  });
}

export async function accionNuevaAtencion(fd: FormData): Promise<void> {
  const ctx = await exigirContexto();
  const tipo = fd.get("tipo") === "CONTROL" ? "CONTROL" : "CONSULTA";
  const id = await crearBorrador(ctx, String(fd.get("pacienteId")), tipo);
  redirect(`/atenciones/${id}`);
}

export async function accionEnlaceAdjunto(id: string): Promise<{ url?: string; error?: string }> {
  const r: { url?: string } = {};
  const e = await ejecutar(async () => {
    const ctx = await exigirContexto();
    r.url = await enlaceTemporal(ctx, id);
  });
  return e.error ? { error: e.error } : r;
}

export async function accionRetirarAdjunto(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  return ejecutar(async () => {
    const ctx = await exigirContexto();
    const pacienteId = await retirarAdjunto(
      ctx,
      String(fd.get("id")),
      String(fd.get("motivo") ?? ""),
    );
    revalidatePath(`/pacientes/${pacienteId}`);
  });
}
