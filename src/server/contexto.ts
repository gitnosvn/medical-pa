import type { Db } from "@/db/client";
import { auditoria } from "@/db/schema";
import type { Permiso, Rol } from "./permisos";

/** Quién actúa y desde dónde. Toda función de datos lo recibe explícitamente. */
export interface Contexto {
  db: Db;
  usuario: {
    id: string;
    nombre: string;
    usuario: string;
    roles: Rol[];
    colegiatura: string | null;
  };
  permisos: Set<Permiso>;
  origen: string | null;
}

export class ErrorPermiso extends Error {
  constructor(public permiso: Permiso) {
    super("No tienes permiso para realizar esta acción.");
    this.name = "ErrorPermiso";
  }
}

export class ErrorValidacion extends Error {
  constructor(
    mensaje: string,
    public campos: Record<string, string> = {},
  ) {
    super(mensaje);
    this.name = "ErrorValidacion";
  }
}

export class ErrorNoEncontrado extends Error {
  constructor(entidad: string) {
    super(`${entidad} no encontrado.`);
    this.name = "ErrorNoEncontrado";
  }
}

export interface EventoAuditoria {
  accion: string;
  entidad?: string;
  entidadId?: string;
  pacienteId?: string | null;
  resultado?: "OK" | "DENEGADO" | "ERROR";
  detalle?: Record<string, unknown>;
}

/** Registra un evento de auditoría (la cadena de hash la calcula la base). */
export async function auditar(
  db: Db,
  usuarioId: string | null,
  origen: string | null,
  e: EventoAuditoria,
): Promise<void> {
  await db.insert(auditoria).values({
    usuarioId,
    origen,
    accion: e.accion,
    entidad: e.entidad,
    entidadId: e.entidadId,
    pacienteId: e.pacienteId ?? null,
    resultado: e.resultado ?? "OK",
    detalle: e.detalle ?? null,
    // La secuencia y los hashes los asigna el disparador; estos valores se sobrescriben.
    secuencia: 0,
    hashAnterior: "",
    hash: "",
  });
}

export function auditarCtx(ctx: Contexto, e: EventoAuditoria): Promise<void> {
  return auditar(ctx.db, ctx.usuario.id, ctx.origen, e);
}

export function puede(ctx: Contexto, permiso: Permiso): boolean {
  return ctx.permisos.has(permiso);
}

/** Exige un permiso; si falta, audita el intento denegado y lanza ErrorPermiso. */
export async function exigir(
  ctx: Contexto,
  permiso: Permiso,
  e?: Omit<EventoAuditoria, "resultado">,
): Promise<void> {
  if (ctx.permisos.has(permiso)) return;
  await auditarCtx(ctx, {
    accion: e?.accion ?? "ACCESO_DENEGADO",
    entidad: e?.entidad,
    entidadId: e?.entidadId,
    pacienteId: e?.pacienteId,
    resultado: "DENEGADO",
    detalle: { permiso, ...e?.detalle },
  });
  throw new ErrorPermiso(permiso);
}
