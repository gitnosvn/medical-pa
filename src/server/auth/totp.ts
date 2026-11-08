import { generateSecret, generateURI, verify } from "otplib";
import { cifrarTexto, descifrarTexto } from "../cripto";

/** TOTP (RFC 6238): SHA-1, 6 dígitos, 30 s, compatible con las apps habituales. */
export const EMISOR = "Consultorio";

export function generarSecretoTotp(): string {
  return generateSecret({ length: 20 });
}

export function uriTotp(usuario: string, secreto: string): string {
  return generateURI({ issuer: EMISOR, label: usuario, secret: secreto });
}

const contexto = (usuarioId: string) => `totp:${usuarioId}`;

export function cifrarSecretoTotp(usuarioId: string, secreto: string): string {
  return cifrarTexto(secreto, contexto(usuarioId));
}

export function descifrarSecretoTotp(usuarioId: string, cifrado: string): string {
  return descifrarTexto(cifrado, contexto(usuarioId));
}

export type ResultadoTotp =
  { ok: true; epoch: number } | { ok: false; motivo: "invalido" | "reutilizado" };

/**
 * Verifica un código con una tolerancia de ±30 s y rechaza la reutilización:
 * el periodo aceptado debe ser posterior al último usado por ese usuario.
 */
export async function verificarTotp(
  secreto: string,
  codigo: string,
  ultimoEpoch: number | null,
): Promise<ResultadoTotp> {
  const limpio = codigo.replace(/\s/g, "");
  if (!/^[0-9]{6}$/.test(limpio)) return { ok: false, motivo: "invalido" };
  const r = await verify({ secret: secreto, token: limpio, epochTolerance: 30 });
  // El resultado tipado es la unión TOTP|HOTP; en TOTP siempre trae "epoch".
  if (!r.valid || !("epoch" in r) || typeof r.epoch !== "number")
    return { ok: false, motivo: "invalido" };
  if (ultimoEpoch !== null && r.epoch <= ultimoEpoch) return { ok: false, motivo: "reutilizado" };
  return { ok: true, epoch: r.epoch };
}
