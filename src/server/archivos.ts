/**
 * Detección del tipo real de archivo por su firma de bytes ("números mágicos").
 * Se ignoran la extensión y el tipo declarado por el navegador.
 */
export type TipoAdmitido =
  "image/jpeg" | "image/png" | "image/webp" | "image/heic" | "application/pdf";

export const EXTENSION: Record<TipoAdmitido, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
};

const coincide = (b: Uint8Array, firma: number[], desde = 0) =>
  b.length >= desde + firma.length && firma.every((x, i) => b[desde + i] === x);

const ascii = (b: Uint8Array, desde: number, largo: number) =>
  String.fromCharCode(...b.subarray(desde, desde + largo));

export function detectarTipo(b: Uint8Array): TipoAdmitido | null {
  if (coincide(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (coincide(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "image/webp";
  if (ascii(b, 0, 5) === "%PDF-") return "application/pdf";
  // HEIC/HEIF (fotos de iPhone): caja "ftyp" con marca heic/heix/heif/mif1/msf1/hevc.
  if (
    ascii(b, 4, 4) === "ftyp" &&
    ["heic", "heix", "heif", "mif1", "msf1", "hevc", "heis"].includes(ascii(b, 8, 4))
  ) {
    return "image/heic";
  }
  return null;
}

/** Nombre de archivo seguro para cabeceras (sin rutas ni caracteres de control). */
export function nombreSeguro(nombre: string): string {
  const base = nombre.split(/[\\/]/).pop() ?? "archivo";
  const limpio = base
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "_")
    .trim()
    .slice(0, 150);
  return limpio || "archivo";
}
