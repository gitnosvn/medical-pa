/** Formatos y cálculos locales: es-PE, PEN y America/Lima. */
export const LOCALE = "es-PE";
export const ZONA = "America/Lima";
export const MONEDA = "PEN";

const fmtSoles = new Intl.NumberFormat(LOCALE, { style: "currency", currency: MONEDA });

/**
 * Formatea importes en soles. Los importes se manejan en céntimos (enteros)
 * para evitar errores de coma flotante.
 */
export function soles(centimos: number): string {
  if (!Number.isInteger(centimos)) throw new Error("El importe debe estar en céntimos enteros");
  return fmtSoles.format(centimos / 100);
}

/** Convierte texto de importe ("1 234,50", "1234.5", "S/ 20") a céntimos. */
export function aCentimos(texto: string): number {
  let t = texto.replace(/S\/|\s/gi, "");
  if (!/^-?[\d.,]+$/.test(t)) throw new Error(`Importe no válido: ${texto}`);
  const ultimaComa = t.lastIndexOf(",");
  const ultimoPunto = t.lastIndexOf(".");
  const decimal = ultimaComa > ultimoPunto ? "," : ".";
  const miles = decimal === "," ? "." : ",";
  t = t.split(miles).join("").replace(decimal, ".");
  const partes = t.split(".");
  if (partes.length > 2 || (partes[1]?.length ?? 0) > 2)
    throw new Error(`Importe no válido: ${texto}`);
  const valor = Math.round(Number(t) * 100);
  if (!Number.isFinite(valor)) throw new Error(`Importe no válido: ${texto}`);
  return valor;
}

/** Fecha de hoy (YYYY-MM-DD) en la zona horaria del consultorio. */
export function hoyISO(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, dateStyle: "short" }).format(ahora);
}

/** Fecha y hora legibles en Lima. */
export function fechaHora(d: Date): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: ZONA,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

/** Fecha (YYYY-MM-DD) en formato dd/mm/aaaa sin conversión de zona. */
export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

export interface Edad {
  anios: number;
  meses: number;
  dias: number;
}

/** Edad exacta a una fecha de referencia (por defecto, hoy en Lima). */
export function calcularEdad(fechaNac: string, referencia: string = hoyISO()): Edad {
  const [an, mn, dn] = fechaNac.split("-").map(Number) as [number, number, number];
  const [ar, mr, dr] = referencia.split("-").map(Number) as [number, number, number];
  if (fechaNac > referencia) throw new Error("La fecha de nacimiento es posterior a la referencia");
  let anios = ar - an;
  let meses = mr - mn;
  let dias = dr - dn;
  if (dias < 0) {
    meses -= 1;
    dias += new Date(Date.UTC(ar, mr - 1, 0)).getUTCDate(); // días del mes anterior
  }
  if (meses < 0) {
    anios -= 1;
    meses += 12;
  }
  return { anios, meses, dias };
}

/** Texto de edad clínica: años en adultos; meses o días en lactantes. */
export function edadTexto(fechaNac: string, referencia?: string): string {
  const e = calcularEdad(fechaNac, referencia);
  if (e.anios >= 2) return `${e.anios} años`;
  if (e.anios >= 1 || e.meses >= 1) {
    const m = e.anios * 12 + e.meses;
    return `${m} ${m === 1 ? "mes" : "meses"}`;
  }
  return `${e.dias} ${e.dias === 1 ? "día" : "días"}`;
}

/** Mayoría de edad en Perú: 18 años. */
export const MAYORIA_EDAD = 18;
export function esMenor(fechaNac: string, referencia?: string): boolean {
  return calcularEdad(fechaNac, referencia).anios < MAYORIA_EDAD;
}

/** Nombre completo calculado, en orden de lectura o "apellidos, nombres". */
export function nombreCompleto(
  p: { nombres: string; apellido1: string; apellido2?: string | null },
  orden: "natural" | "apellidos" = "natural",
): string {
  const apellidos = [p.apellido1, p.apellido2].filter(Boolean).join(" ");
  return orden === "natural" ? `${p.nombres} ${apellidos}` : `${apellidos}, ${p.nombres}`;
}
