import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * Criptografía de aplicación. La clave maestra (DATA_ENCRYPTION_KEY, 32 bytes en
 * base64) nunca se guarda en la base ni en los respaldos. Cada uso deriva su
 * propia clave con HKDF-SHA256 según un contexto (p. ej. "totp:<usuario>").
 */
function claveMaestra(): Buffer {
  const b64 = process.env.DATA_ENCRYPTION_KEY ?? "";
  const clave = Buffer.from(b64, "base64");
  if (clave.length !== 32) throw new Error("DATA_ENCRYPTION_KEY debe ser base64 de 32 bytes");
  return clave;
}

function derivar(contexto: string): Buffer {
  return Buffer.from(hkdfSync("sha256", claveMaestra(), contexto, "sistema-clinico/v1", 32));
}

const IV = 12;
const TAG = 16;

/** AES-256-GCM. Formato: iv (12) | etiqueta (16) | texto cifrado. */
export function cifrarBuffer(datos: Buffer, contexto: string): Buffer {
  const iv = randomBytes(IV);
  const c = createCipheriv("aes-256-gcm", derivar(contexto), iv);
  c.setAAD(Buffer.from(contexto));
  const cifrado = Buffer.concat([c.update(datos), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), cifrado]);
}

export function descifrarBuffer(datos: Buffer, contexto: string): Buffer {
  if (datos.length < IV + TAG) throw new Error("Datos cifrados incompletos");
  const d = createDecipheriv("aes-256-gcm", derivar(contexto), datos.subarray(0, IV));
  d.setAAD(Buffer.from(contexto));
  d.setAuthTag(datos.subarray(IV, IV + TAG));
  return Buffer.concat([d.update(datos.subarray(IV + TAG)), d.final()]);
}

export function cifrarTexto(texto: string, contexto: string): string {
  return `v1.${cifrarBuffer(Buffer.from(texto, "utf8"), contexto).toString("base64url")}`;
}

export function descifrarTexto(valor: string, contexto: string): string {
  if (!valor.startsWith("v1.")) throw new Error("Formato cifrado desconocido");
  return descifrarBuffer(Buffer.from(valor.slice(3), "base64url"), contexto).toString("utf8");
}

export function tokenAleatorio(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(datos: string | Buffer): string {
  return createHash("sha256").update(datos).digest("hex");
}

function secretoFirma(): string {
  const s = process.env.SESSION_SECRET ?? "";
  if (s.length < 32) throw new Error("SESSION_SECRET debe tener al menos 32 caracteres");
  return s;
}

/** Firma HMAC-SHA256 (base64url) para enlaces temporales. */
export function firmar(datos: string): string {
  return createHmac("sha256", secretoFirma()).update(datos).digest("base64url");
}

export function verificarFirma(datos: string, firma: string): boolean {
  const esperada = Buffer.from(firmar(datos));
  const recibida = Buffer.from(firma);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}
