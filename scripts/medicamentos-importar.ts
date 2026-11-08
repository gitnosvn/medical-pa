/**
 * Importa medicamentos desde un CSV
 * (dci;nombre_comercial;concentracion;forma;presentacion;via;grupos).
 * Uso: npx tsx scripts/medicamentos-importar.ts <archivo.csv> --fuente "Fuente y licencia" [--aplicar]
 * Sin --aplicar solo valida e informa. Nunca borra ni modifica medicamentos existentes.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { createDb } from "../src/db/client";
import { analizarCsvMedicamentos, importarMedicamentos } from "../src/db/medicamentos";

const args = process.argv.slice(2);
const archivo = args.find((a) => !a.startsWith("--"));
const iFuente = args.indexOf("--fuente");
const fuente = iFuente >= 0 ? args[iFuente + 1] : undefined;
const aplicar = args.includes("--aplicar");
if (!archivo || !fuente) {
  console.error(
    'Uso: medicamentos-importar <archivo.csv> --fuente "Fuente y licencia" [--aplicar]',
  );
  process.exit(2);
}
const { filas, informe } = analizarCsvMedicamentos(readFileSync(archivo, "utf8"));
if (aplicar) {
  const url = process.env.DATABASE_URL_ADMIN ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL_ADMIN no definida");
  const db = createDb(url, { max: 1 });
  try {
    await importarMedicamentos(db, filas, `${fuente} (${basename(archivo)})`, informe);
  } finally {
    await db.$client.end();
  }
}
console.log(JSON.stringify({ modo: aplicar ? "aplicado" : "prueba", ...informe }, null, 2));
if (informe.errores.length) process.exitCode = 1;
