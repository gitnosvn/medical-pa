import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { medicamento } from "./schema";

export interface FilaMedicamento {
  dci: string;
  nombreComercial: string | null;
  concentracion: string;
  forma: string;
  presentacion: string | null;
  viaDefecto: string | null;
  gruposAlergia: string[];
}

export interface InformeMedicamentos {
  leidas: number;
  validas: number;
  insertadas: number;
  errores: { linea: number; motivo: string; contenido: string }[];
}

const GRUPO = /^[a-z]{3,20}$/;

/**
 * CSV con cabecera: dci;nombre_comercial;concentracion;forma;presentacion;via;grupos
 * (grupos separados por «|»: penicilina|aine…). Separador «;» o tabulador.
 */
export function analizarCsvMedicamentos(texto: string): {
  filas: FilaMedicamento[];
  informe: InformeMedicamentos;
} {
  const informe: InformeMedicamentos = { leidas: 0, validas: 0, insertadas: 0, errores: [] };
  const filas: FilaMedicamento[] = [];
  const vistos = new Set<string>();
  const lineas = texto.replace(/^﻿/, "").split(/\r?\n/);
  const sep = lineas[0]?.includes("\t") ? "\t" : ";";
  lineas.forEach((linea, i) => {
    if (i === 0 && /^dci/i.test(linea)) return;
    if (!linea.trim()) return;
    informe.leidas++;
    const c = linea.split(sep).map((x) => x.trim());
    const error = (motivo: string) =>
      informe.errores.push({ linea: i + 1, motivo, contenido: linea.slice(0, 120) });
    const [dci = "", comercial = "", conc = "", forma = "", pres = "", via = "", grupos = ""] = c;
    if (dci.length < 3) return error("DCI vacía");
    if (!conc) return error("Concentración vacía");
    if (!forma) return error("Forma farmacéutica vacía");
    const g = grupos
      .split("|")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
    const malo = g.find((x) => !GRUPO.test(x));
    if (malo) return error(`Grupo de alergia no válido: ${malo}`);
    const clave = [dci, conc, forma, comercial].join("|").toLowerCase();
    if (vistos.has(clave)) return error("Fila duplicada en el archivo");
    vistos.add(clave);
    filas.push({
      dci: dci.slice(0, 200),
      nombreComercial: comercial || null,
      concentracion: conc.slice(0, 100),
      forma: forma.slice(0, 100),
      presentacion: pres || null,
      viaDefecto: via || null,
      gruposAlergia: g,
    });
  });
  informe.validas = filas.length;
  return { filas, informe };
}

/** Inserta medicamentos nuevos; nunca borra ni sobrescribe los existentes. */
export async function importarMedicamentos(
  db: Db,
  filas: FilaMedicamento[],
  fuente: string,
  informe: InformeMedicamentos,
  ficticio = false,
): Promise<InformeMedicamentos> {
  for (let i = 0; i < filas.length; i += 200) {
    const lote = filas.slice(i, i + 200).map((f) => ({ ...f, fuente, ficticio }));
    const r = await db
      .insert(medicamento)
      .values(lote)
      .onConflictDoNothing()
      .returning({ id: medicamento.id });
    informe.insertadas += r.length;
  }
  return informe;
}

/** Catálogo de prueba (no oficial). Ver docs/pendientes-legales.md (Medicamentos). */
export async function sembrarMedicamentos(db: Db): Promise<number> {
  const ruta = join(process.cwd(), "datos-prueba", "medicamentos-prueba.csv");
  const { filas, informe } = analizarCsvMedicamentos(readFileSync(ruta, "utf8"));
  await importarMedicamentos(db, filas, "catálogo de prueba (no oficial)", informe, true);
  const [r] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM medicamento`);
  return r?.n ?? 0;
}
