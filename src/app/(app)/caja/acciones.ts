"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ejecutar, formAObjeto, type EstadoAccion } from "@/server/acciones";
import { exigirContexto } from "@/server/auth/sesion-next";
import {
  aceptarPresupuesto,
  anularCobro,
  anularComprobante,
  anularPago,
  cambiarEstadoPresupuesto,
  crearCobro,
  crearPresupuesto,
  registrarComprobante,
  registrarPago,
} from "@/server/datos/caja";
import {
  cambiarActivaAseguradora,
  cambiarActivoActo,
  crearActo,
  crearAseguradora,
  crearTarifa,
} from "@/server/datos/tarifas";

/** Crea el cobro y, si se indicó, registra el pago inicial. */
export async function accionCrearCobro(datos: Record<string, unknown>): Promise<EstadoAccion> {
  let id = "";
  let pagoFallido = false;
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    id = await crearCobro(ctx, datos);
    const pago = datos.pago as
      { importe?: string; medio?: string; referencia?: string } | undefined;
    if (pago?.importe && Number(pago.importe.replace(",", ".")) > 0) {
      // El cobro ya existe: si el pago falla no se devuelve error (evita duplicarlo al reintentar).
      try {
        await registrarPago(ctx, id, pago);
      } catch {
        pagoFallido = true;
      }
    }
  }, datos);
  if (r.error) return r;
  revalidatePath("/caja");
  revalidatePath("/hoy");
  redirect(`/caja/cobros/${id}?creado=1${pagoFallido ? "&pago=error" : ""}`);
}

export async function accionCrearPresupuesto(
  datos: Record<string, unknown>,
): Promise<EstadoAccion> {
  let id = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    id = await crearPresupuesto(ctx, datos);
  }, datos);
  if (r.error) return r;
  revalidatePath("/caja");
  redirect(`/caja/presupuestos/${id}?creado=1`);
}

export async function accionRegistrarPago(
  cobroId: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await registrarPago(ctx, cobroId, datos);
    return { ok: true, mensaje: "Pago registrado." };
  }, datos);
  if (r.ok) {
    revalidatePath(`/caja/cobros/${cobroId}`);
    revalidatePath("/caja");
  }
  return r;
}

export async function accionRegistrarComprobante(
  cobroId: string,
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await registrarComprobante(ctx, cobroId, datos);
    return { ok: true, mensaje: "Comprobante vinculado." };
  }, datos);
  if (r.ok) revalidatePath(`/caja/cobros/${cobroId}`);
  return r;
}

type Ctx = Awaited<ReturnType<typeof exigirContexto>>;

async function conMotivo(
  fd: FormData,
  fn: (ctx: Ctx, id: string, motivo: string) => Promise<void>,
  ruta: string,
): Promise<EstadoAccion> {
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await fn(ctx, String(fd.get("id") ?? ""), String(fd.get("motivo") ?? ""));
  });
  if (!r.error) {
    revalidatePath(ruta);
    revalidatePath("/caja");
  }
  return r;
}

export async function accionAnularPago(_: EstadoAccion, fd: FormData) {
  return conMotivo(fd, anularPago, `/caja/cobros/${String(fd.get("cobroId"))}`);
}
export async function accionAnularComprobante(_: EstadoAccion, fd: FormData) {
  return conMotivo(fd, anularComprobante, `/caja/cobros/${String(fd.get("cobroId"))}`);
}
export async function accionAnularCobro(_: EstadoAccion, fd: FormData) {
  return conMotivo(fd, anularCobro, `/caja/cobros/${String(fd.get("id"))}`);
}
export async function accionRechazarPresupuesto(_: EstadoAccion, fd: FormData) {
  return conMotivo(
    fd,
    (ctx, id, motivo) => cambiarEstadoPresupuesto(ctx, id, "RECHAZADO", motivo),
    `/caja/presupuestos/${String(fd.get("id"))}`,
  );
}
export async function accionAnularPresupuesto(_: EstadoAccion, fd: FormData) {
  return conMotivo(
    fd,
    (ctx, id, motivo) => cambiarEstadoPresupuesto(ctx, id, "ANULADO", motivo),
    `/caja/presupuestos/${String(fd.get("id"))}`,
  );
}

export async function accionAceptarPresupuesto(
  _: EstadoAccion,
  fd: FormData,
): Promise<EstadoAccion> {
  let cobroId = "";
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    cobroId = await aceptarPresupuesto(ctx, String(fd.get("id") ?? ""));
  });
  if (r.error) return r;
  revalidatePath("/caja");
  redirect(`/caja/cobros/${cobroId}?creado=1`);
}

// ---------------------------------------------------------------------------
// Tarifas, actos y aseguradoras
// ---------------------------------------------------------------------------

async function crearCon(
  fd: FormData,
  fn: (ctx: Ctx, d: unknown) => Promise<unknown>,
  mensaje: string,
): Promise<EstadoAccion> {
  const datos = formAObjeto(fd);
  const r = await ejecutar(async () => {
    const ctx = await exigirContexto();
    await fn(ctx, datos);
    return { ok: true, mensaje };
  }, datos);
  if (r.ok) revalidatePath("/ajustes/tarifas");
  return r;
}

export async function accionCrearActo(_: EstadoAccion, fd: FormData) {
  return crearCon(fd, crearActo, "Acto agregado.");
}
export async function accionCrearAseguradora(_: EstadoAccion, fd: FormData) {
  return crearCon(fd, crearAseguradora, "Aseguradora agregada.");
}
export async function accionCrearTarifa(_: EstadoAccion, fd: FormData) {
  return crearCon(fd, crearTarifa, "Tarifa registrada.");
}

export async function accionActivoActo(fd: FormData): Promise<void> {
  const ctx = await exigirContexto();
  await cambiarActivoActo(ctx, String(fd.get("id")), fd.get("activo") === "true");
  revalidatePath("/ajustes/tarifas");
}

export async function accionActivaAseguradora(fd: FormData): Promise<void> {
  const ctx = await exigirContexto();
  await cambiarActivaAseguradora(ctx, String(fd.get("id")), fd.get("activa") === "true");
  revalidatePath("/ajustes/tarifas");
}
