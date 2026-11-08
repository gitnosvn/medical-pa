import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { cie10 } from "./schema";

export interface FilaCie10 {
  codigo: string;
  descripcion: string;
}

export interface InformeImportacion {
  leidas: number;
  validas: number;
  insertadas: number;
  actualizadas: number;
  errores: { linea: number; motivo: string; contenido: string }[];
}

const FORMATO = /^[A-Z][0-9]{2}(\.[0-9A-Z]{1,2})?$/;

/** Normaliza "J069" o "j06.9" a "J06.9". */
export function normalizarCodigo(c: string): string {
  const t = c.trim().toUpperCase().replace(/\s/g, "");
  if (/^[A-Z][0-9]{2}[0-9A-Z]{1,2}$/.test(t)) return `${t.slice(0, 3)}.${t.slice(3)}`;
  return t;
}

/** Analiza CSV con separador ; , o tabulador y cabecera "codigo;descripcion". */
export function analizarCsv(texto: string): { filas: FilaCie10[]; informe: InformeImportacion } {
  const informe: InformeImportacion = {
    leidas: 0,
    validas: 0,
    insertadas: 0,
    actualizadas: 0,
    errores: [],
  };
  const filas: FilaCie10[] = [];
  const vistos = new Set<string>();
  const lineas = texto.replace(/^﻿/, "").split(/\r?\n/);
  const sep = [";", "\t", ","].find((s) => lineas[0]?.includes(s)) ?? ";";
  lineas.forEach((linea, i) => {
    if (i === 0 && /c[oó]digo/i.test(linea)) return;
    if (!linea.trim()) return;
    informe.leidas++;
    const pos = linea.indexOf(sep);
    const codigo = normalizarCodigo(pos >= 0 ? linea.slice(0, pos) : linea);
    const descripcion = (pos >= 0 ? linea.slice(pos + 1) : "").trim().replace(/^"|"$/g, "");
    const error = (motivo: string) =>
      informe.errores.push({ linea: i + 1, motivo, contenido: linea.slice(0, 120) });
    if (!FORMATO.test(codigo)) return error(`Código con formato no válido: ${codigo}`);
    if (descripcion.length < 3) return error("Descripción vacía o demasiado corta");
    if (vistos.has(codigo)) return error(`Código duplicado en el archivo: ${codigo}`);
    vistos.add(codigo);
    filas.push({ codigo, descripcion: descripcion.slice(0, 500) });
  });
  informe.validas = filas.length;
  return { filas, informe };
}

/** Inserta o actualiza el catálogo. Nunca borra códigos (pueden estar en uso). */
export async function importarCie10(
  db: Db,
  filas: FilaCie10[],
  fuente: string,
  informe: InformeImportacion,
  prueba = false,
): Promise<InformeImportacion> {
  const existentes = new Set(
    (await db.select({ codigo: cie10.codigo }).from(cie10)).map((r) => r.codigo),
  );
  informe.insertadas = filas.filter((f) => !existentes.has(f.codigo)).length;
  informe.actualizadas = filas.length - informe.insertadas;
  if (prueba || filas.length === 0) return informe;
  for (let i = 0; i < filas.length; i += 500) {
    await db
      .insert(cie10)
      .values(filas.slice(i, i + 500).map((f) => ({ ...f, fuente })))
      .onConflictDoUpdate({
        target: cie10.codigo,
        set: { descripcion: sql`excluded.descripcion`, fuente: sql`excluded.fuente` },
      });
  }
  return informe;
}
