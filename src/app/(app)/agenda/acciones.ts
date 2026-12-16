"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ejecutar, formAObjeto, type EstadoAccion } from "@/server/acciones";
import { exigirContexto } from "@/server/auth/sesion-next";
import {
  admitirSinCita,
  agregarEspera,
  atenderCita,
  cambiarEstadoCita,
  crearCita,
  descartarEspera,
  reprogramarCita,
  type EstadoCita,
} from "@/server/datos/agenda";

export async function accionCrearCita(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  let id = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    id = await crearCita(ctx, datos);
  }, datos);
  if (r.error) return r;
  revalidatePath("/agenda");
  revalidatePath("/hoy");
  redirect(`/agenda/${id}?creada=1`);
}

/**
 * Admisión sin cita. Con «atender=1» (solo profesionales) abre la atención en
 * el acto; si no, el paciente queda en la sala de espera de Hoy.
 */
export async function accionAdmitir(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const atender = fd.get("atender") === "1";
  let id = "";
  let atencionId = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    id = await admitirSinCita(ctx, datos);
    if (atender) atencionId = await atenderCita(ctx, id);
  }, datos);
  if (r.error) {
    // Si se admitió pero no se pudo abrir la atención, no se repite la admisión.
    if (id) redirect("/hoy?admitido=1");
    return r;
  }
  revalidatePath("/agenda");
  revalidatePath("/hoy");
  redirect(atencionId ? `/atenciones/${atencionId}` : "/hoy?admitido=1");
}

export async function accionReprogramar(
  id: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await reprogramarCita(ctx, id, datos);
  }, datos);
  if (r.error) return r;
  revalidatePath(`/agenda/${id}`);
  revalidatePath("/agenda");
  return { ok: true, mensaje: "Cita reprogramada." };
}

const ESTADOS = new Set<EstadoCita>(["CONFIRMADA", "EN_ESPERA", "NO_ASISTIO", "CANCELADA"]);

/** Cambio de estado (botones de la cita). La cancelación pide motivo (diálogo Confirmar). */
export async function accionEstadoCita(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const id = String(fd.get("id") ?? "");
  const estado = String(fd.get("estado") ?? "") as EstadoCita;
  if (!ESTADOS.has(estado)) return { error: "Estado no válido." };
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await cambiarEstadoCita(ctx, id, estado, String(fd.get("motivo") ?? ""));
  });
  if (r.error) return r;
  revalidatePath(`/agenda/${id}`);
  revalidatePath("/agenda");
  revalidatePath("/hoy");
  return { ok: true };
}

/** Variante para <form action> sin estado (botones simples de Hoy y Agenda). */
export async function accionEstadoCitaSimple(fd: FormData): Promise<void> {
  await accionEstadoCita({}, fd);
}

export async function accionAtender(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  const ctx = await exigirContexto();
  const atencionId = await atenderCita(ctx, id);
  revalidatePath("/hoy");
  redirect(`/atenciones/${atencionId}`);
}

export async function accionAgregarEspera(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await agregarEspera(ctx, datos);
  }, datos);
  if (r.error) return r;
  revalidatePath("/agenda/espera");
  revalidatePath("/hoy");
  return { ok: true, mensaje: "Agregado a la lista de espera." };
}

export async function accionDescartarEspera(_: EstadoAccion, fd: FormData): Promise<EstadoAccion> {
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await descartarEspera(ctx, String(fd.get("id") ?? ""), String(fd.get("motivo") ?? ""));
  });
  if (r.error) return r;
  revalidatePath("/agenda/espera");
  return { ok: true };
}
