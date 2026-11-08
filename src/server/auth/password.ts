import { randomInt } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

/**
 * Argon2id (algoritmo por defecto de @node-rs/argon2) con parámetros por encima
 * del mínimo de OWASP (m=19 MiB, t=2): 64 MiB, 3 iteraciones, 1 hilo.
 */
const OPCIONES = { memoryCost: 65536, timeCost: 3, parallelism: 1, outputLen: 32 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password.normalize("NFKC"), OPCIONES);
}

export async function verificarPassword(hashGuardado: string, password: string): Promise<boolean> {
  try {
    return await verify(hashGuardado, password.normalize("NFKC"));
  } catch {
    return false;
  }
}

/** Hash ficticio para igualar el tiempo de respuesta cuando el usuario no existe. */
let hashFicticio: Promise<string> | undefined;
export async function verificarPasswordFicticio(password: string): Promise<false> {
  hashFicticio ??= hashPassword("contraseña-inexistente-para-tiempo-constante");
  await verificarPassword(await hashFicticio, password);
  return false;
}

const COMUNES = new Set([
  "123456789012",
  "contraseña123",
  "contrasena123",
  "password1234",
  "qwertyuiop12",
  "consultorio1",
  "peru12345678",
  "lima12345678",
  "medico123456",
  "admin1234567",
]);

export const PASSWORD_MIN = 12;

/**
 * Política de contraseña fuerte: al menos 12 caracteres y 3 de 4 tipos
 * (minúsculas, mayúsculas, dígitos, símbolos), o 16 o más caracteres de cualquier
 * tipo (frase de paso). No puede contener el usuario ni ser una contraseña común.
 */
export function validarPolitica(
  password: string,
  datos: { usuario?: string; nombre?: string } = {},
): string[] {
  const errores: string[] = [];
  const p = password.normalize("NFKC");
  if (p.length < PASSWORD_MIN) errores.push(`Debe tener al menos ${PASSWORD_MIN} caracteres.`);
  if (p.length > 256) errores.push("Es demasiado larga (máximo 256 caracteres).");
  const tipos = [/[a-zñáéíóú]/, /[A-ZÑÁÉÍÓÚ]/, /[0-9]/, /[^A-Za-z0-9ñÑáéíóúÁÉÍÓÚ]/].filter((r) =>
    r.test(p),
  ).length;
  if (p.length >= PASSWORD_MIN && p.length < 16 && tipos < 3) {
    errores.push(
      "Combina al menos 3 tipos: minúsculas, mayúsculas, números y símbolos (o usa 16+ caracteres).",
    );
  }
  const bajo = p.toLowerCase();
  if (COMUNES.has(bajo)) errores.push("Es una contraseña demasiado común.");
  if (/^(.)\1+$/.test(p)) errores.push("No puede repetir un solo carácter.");
  for (const dato of [datos.usuario, ...(datos.nombre?.split(/\s+/) ?? [])]) {
    if (dato && dato.length >= 4 && bajo.includes(dato.toLowerCase())) {
      errores.push("No puede contener tu usuario ni tu nombre.");
      break;
    }
  }
  return errores;
}

/** Contraseña temporal legible (20 caracteres, sin caracteres ambiguos). */
export function generarPasswordTemporal(): string {
  const alfabeto = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const grupos = Array.from({ length: 4 }, () =>
    Array.from({ length: 5 }, () => alfabeto[randomInt(alfabeto.length)]).join(""),
  );
  return `${grupos.join("-")}`;
}
