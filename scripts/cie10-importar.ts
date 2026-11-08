/**
 * Importa el catálogo CIE-10 desde un CSV (codigo;descripcion).
 * Uso: npx tsx scripts/cie10-importar.ts <archivo.csv> --fuente "Nombre y licencia" [--aplicar]
 * Sin --aplicar funciona en modo de prueba: valida e informa sin escribir.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { analizarCsv, importarCie10 } from "../src/db/cie10";
import { createDb } from "../src/db/client";

const args = process.argv.slice(2);
const archivo = args.find((a) => !a.startsWith("--"));
const iFuente = args.indexOf("--fuente");
const fuente = iFuente >= 0 ? args[iFuente + 1] : undefined;
const aplicar = args.includes("--aplicar");
if (!archivo || !fuente) {
  console.error('Uso: cie10-importar <archivo.csv> --fuente "Fuente y licencia" [--aplicar]');
  process.exit(2);
}
const url = process.env.DATABASE_URL_ADMIN ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL_ADMIN no definida");

const { filas, informe } = analizarCsv(readFileSync(archivo, "utf8"));
const db = createDb(url, { max: 1 });
try {
  await importarCie10(db, filas, `${fuente} (${basename(archivo)})`, informe, !aplicar);
} finally {
  await db.$client.end();
}
console.log(JSON.stringify({ modo: aplicar ? "aplicado" : "prueba", ...informe }, null, 2));
if (informe.errores.length) process.exitCode = 1;
