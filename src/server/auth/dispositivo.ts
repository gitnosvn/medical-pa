import { and, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { dispositivoConfiable } from "@/db/schema";
import { auditar } from "../contexto";
import { sha256, tokenAleatorio } from "../cripto";

/** Máximo de tokens que guarda un navegador (varios usuarios en un mismo equipo). */
export const MAX_TOKENS_COOKIE = 5;

/** La cookie guarda varios tokens base64url separados por punto. */
export function leerTokens(valor: string | undefined): string[] {
  if (!valor) return [];
  return valor
    .split(".")
    .filter((t) => /^[A-Za-z0-9_-]{32,64}$/.test(t))
    .slice(0, MAX_TOKENS_COOKIE);
}

export function unirTokens(nuevo: string, previos: string[]): string {
  return [nuevo, ...previos.filter((t) => t !== nuevo)].slice(0, MAX_TOKENS_COOKIE).join(".");
}

/** Registra el dispositivo tras un segundo factor correcto. Devuelve el token en claro. */
export async function registrarDispositivo(
  db: Db,
  usuarioId: string,
  dias: number,
  datos: { ip: string | null; agente: string | null },
): Promise<string> {
  const token = tokenAleatorio();
  await db.insert(dispositivoConfiable).values({
    usuarioId,
    tokenHash: sha256(token),
    ip: datos.ip,
    agente: datos.agente?.slice(0, 300) ?? null,
    expiraEn: sql`now() + make_interval(days => ${dias})`,
  });
  await auditar(db, usuarioId, datos.ip, {
    accion: "DISPOSITIVO_CONFIABLE_REGISTRADO",
    entidad: "usuario",
    entidadId: usuarioId,
    detalle: { dias },
  });
  return token;
}

/** Devuelve el id del dispositivo vigente de ese usuario entre los tokens del navegador. */
export async function dispositivoVigente(
  db: Db,
  usuarioId: string,
  tokens: string[],
): Promise<string | null> {
  if (tokens.length === 0) return null;
  const [d] = await db
    .update(dispositivoConfiable)
    .set({ ultimoUso: sql`now()` })
    .where(
      and(
        eq(dispositivoConfiable.usuarioId, usuarioId),
        inArray(dispositivoConfiable.tokenHash, tokens.map(sha256)),
        isNull(dispositivoConfiable.revocadoEn),
        gt(dispositivoConfiable.expiraEn, sql`now()`),
      ),
    )
    .returning({ id: dispositivoConfiable.id });
  return d?.id ?? null;
}

/**
 * Revoca los dispositivos de confianza de un usuario (todos, o todos menos
 * el indicado). Se usa al restablecer el acceso, cambiar la contraseña o
 * desactivar al usuario.
 */
export async function revocarDispositivos(
  db: Db,
  usuarioId: string,
  motivo: string,
  origen: string | null,
  excepto?: { tokens: string[] },
): Promise<number> {
  const condiciones = [
    eq(dispositivoConfiable.usuarioId, usuarioId),
    isNull(dispositivoConfiable.revocadoEn),
  ];
  const conservar = excepto?.tokens.map(sha256) ?? [];
  for (const h of conservar) condiciones.push(ne(dispositivoConfiable.tokenHash, h));
  const filas = await db
    .update(dispositivoConfiable)
    .set({ revocadoEn: sql`now()` })
    .where(and(...condiciones))
    .returning({ id: dispositivoConfiable.id });
  if (filas.length > 0) {
    await auditar(db, usuarioId, origen, {
      accion: "DISPOSITIVOS_REVOCADOS",
      entidad: "usuario",
      entidadId: usuarioId,
      detalle: { motivo, cantidad: filas.length },
    });
  }
  return filas.length;
}

export async function listarDispositivos(db: Db, usuarioId: string) {
  return db
    .select({
      id: dispositivoConfiable.id,
      agente: dispositivoConfiable.agente,
      ip: dispositivoConfiable.ip,
      creadoEn: dispositivoConfiable.creadoEn,
      ultimoUso: dispositivoConfiable.ultimoUso,
      expiraEn: dispositivoConfiable.expiraEn,
    })
    .from(dispositivoConfiable)
    .where(
      and(
        eq(dispositivoConfiable.usuarioId, usuarioId),
        isNull(dispositivoConfiable.revocadoEn),
        gt(dispositivoConfiable.expiraEn, sql`now()`),
      ),
    )
    .orderBy(desc(dispositivoConfiable.ultimoUso));
}
