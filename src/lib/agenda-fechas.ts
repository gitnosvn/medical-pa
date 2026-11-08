/**
 * Fechas de la agenda en la zona del consultorio (America/Lima, sin horario de
 * verano). Las citas se guardan como timestamptz; la interfaz trabaja con
 * fechas locales "YYYY-MM-DD" y horas "HH:MM".
 */
import { LOCALE, ZONA } from "./formato";

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export const esFechaIso = (s: string) =>
  RE_FECHA.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
export const esHora = (s: string) => RE_HORA.test(s);

/** Desfase en minutos de la zona respecto de UTC en un instante (Lima: -300). */
export function desfaseMinutos(instante: Date, zona = ZONA): number {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zona,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instante);
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value);
  const local = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
  return Math.round((local - Math.floor(instante.getTime() / 1000) * 1000) / 60000);
}

/** "2026-11-08" + "10:30" (hora local del consultorio) → instante UTC. */
export function localAInstante(fecha: string, hora: string, zona = ZONA): Date {
  if (!esFechaIso(fecha) || !esHora(hora))
    throw new Error(`Fecha u hora no válida: ${fecha} ${hora}`);
  const [a, m, d] = fecha.split("-").map(Number) as [number, number, number];
  const [h, min] = hora.split(":").map(Number) as [number, number];
  const comoUtc = Date.UTC(a, m - 1, d, h, min);
  // Dos pasadas para cubrir zonas con cambio de hora (Lima no tiene).
  let t = comoUtc - desfaseMinutos(new Date(comoUtc), zona) * 60000;
  t = comoUtc - desfaseMinutos(new Date(t), zona) * 60000;
  return new Date(t);
}

/** Instante → { fecha: "YYYY-MM-DD", hora: "HH:MM" } en la zona del consultorio. */
export function instanteALocal(d: Date, zona = ZONA): { fecha: string; hora: string } {
  const fecha = new Intl.DateTimeFormat("en-CA", { timeZone: zona, dateStyle: "short" }).format(d);
  const hora = new Intl.DateTimeFormat("en-GB", {
    timeZone: zona,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
  return { fecha, hora };
}

/** Suma días a una fecha local "YYYY-MM-DD". */
export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** Lunes de la semana de una fecha local. */
export function inicioSemana(fecha: string): string {
  const [a, m, d] = fecha.split("-").map(Number) as [number, number, number];
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay(); // 0 = domingo
  return sumarDias(fecha, dia === 0 ? -6 : 1 - dia);
}

/** Rango [desde, hasta) en UTC que cubre los días locales indicados. */
export function rangoDias(fecha: string, dias = 1): { desde: Date; hasta: Date } {
  return {
    desde: localAInstante(fecha, "00:00"),
    hasta: localAInstante(sumarDias(fecha, dias), "00:00"),
  };
}

/** "lunes 9 de noviembre" (fecha local). */
export function fechaLarga(fecha: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(`${fecha}T12:00:00Z`));
}

/** "lun 9" (fecha local, para cabeceras de la vista semanal). */
export function fechaBreve(fecha: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
  }).format(new Date(`${fecha}T12:00:00Z`));
}

/** Hora local "HH:MM" de un instante. */
export const horaLocal = (d: Date) => instanteALocal(d).hora;
