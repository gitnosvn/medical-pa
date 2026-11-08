/**
 * Restauración verificable desde restic.
 *
 *   restaurar.ts --verificar [--snapshot latest] [--conservar]
 *     Restaura en una base APARTE (<base>_restauracion), compara conteos y huellas
 *     de todas las tablas con el manifiesto, verifica la cadena de auditoría y el
 *     SHA-256 de cada objeto. Sale con código 0 solo si todo coincide.
 *
 *   restaurar.ts --produccion --confirmar [--snapshot <id>]
 *     Reemplaza la base y los objetos actuales. Detén antes la aplicación
 *     (docker compose stop app). Ver docs/operacion.md.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { guardarObjeto } from "../../src/server/almacen";
import {
  compararManifiesto,
  ejecutarComando,
  estadoAuditoria,
  huellasTablas,
  type Manifiesto,
} from "../../src/server/copias/comun";
import { sha256 } from "../../src/server/cripto";

const args = process.argv.slice(2);
const snapshot = args.includes("--snapshot") ? args[args.indexOf("--snapshot") + 1]! : "latest";
const produccion = args.includes("--produccion");
const urlAdmin = process.env.DATABASE_URL_ADMIN;
if (!urlAdmin) throw new Error("DATABASE_URL_ADMIN no definida");
if (produccion && !args.includes("--confirmar")) {
  console.error("La restauración sobre producción es destructiva: añade --confirmar.");
  process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), "restauracion-"));
const urlDestino = new URL(urlAdmin);
const baseOriginal = urlDestino.pathname.slice(1);
const baseDestino = produccion ? baseOriginal : `${baseOriginal}_restauracion`;
urlDestino.pathname = `/${baseDestino}`;

async function recrearBase(nombre: string) {
  if (!/^[a-z0-9_]+$/.test(nombre)) throw new Error(`Nombre de base no válido: ${nombre}`);
  const u = new URL(urlAdmin!);
  u.pathname = "/postgres";
  const sql = postgres(u.toString(), { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`);
    await sql.unsafe(`CREATE DATABASE "${nombre}"`);
  } finally {
    await sql.end();
  }
}

try {
  console.log(`Restaurando snapshot ${snapshot} → ${produccion ? "PRODUCCIÓN" : baseDestino}`);
  ejecutarComando("restic", ["restore", snapshot, "--target", dir]);
  // restic restaura con la ruta absoluta original: se localiza el manifiesto.
  const rel = readdirSync(dir, { recursive: true, encoding: "utf8" }).find(
    (p) => p.replaceAll("\\", "/").split("/").pop() === "manifiesto.json",
  );
  if (!rel) throw new Error("La copia no contiene manifiesto.json");
  const raiz = join(dir, rel, "..");
  const manifiesto = JSON.parse(readFileSync(join(raiz, "manifiesto.json"), "utf8")) as Manifiesto;

  // Objetos: verificar SHA-256 de cada archivo restaurado.
  const objetos = manifiesto.objetos.map((o) => {
    const ruta = join(raiz, "objetos", o.clave);
    const ok = existsSync(ruta) && sha256(readFileSync(ruta)) === o.sha256;
    return { clave: o.clave, ok, ruta };
  });

  // Base de datos: restauración completa (los disparadores se crean después de cargar los datos).
  await recrearBase(baseDestino);
  ejecutarComando("pg_restore", [
    "--no-owner",
    "--exit-on-error",
    "--dbname",
    urlDestino.toString(),
    join(raiz, "bd.dump"),
  ]);

  const diferencias = compararManifiesto(
    manifiesto,
    {
      tablas: await huellasTablas(urlDestino.toString()),
      auditoria: await estadoAuditoria(urlDestino.toString()),
    },
    objetos,
  );

  if (produccion && diferencias.length === 0) {
    for (const o of objetos) await guardarObjeto(o.clave, readFileSync(o.ruta));
  }

  const filas = Object.values(manifiesto.tablas).reduce((s, t) => s + t.filas, 0);
  if (diferencias.length) {
    console.error(
      `RESTAURACIÓN NO VÁLIDA (${diferencias.length} diferencias):\n- ${diferencias.join("\n- ")}`,
    );
    process.exitCode = 1;
  } else {
    console.log(
      `RESTAURACIÓN VERIFICADA: ${Object.keys(manifiesto.tablas).length} tablas, ${filas} filas, ` +
        `${objetos.length} objetos, auditoría íntegra (${manifiesto.auditoria.total} registros). ` +
        `Copia del ${manifiesto.creado}.`,
    );
  }
  if (!produccion && !args.includes("--conservar")) {
    const u = new URL(urlAdmin);
    u.pathname = "/postgres";
    const sql = postgres(u.toString(), { max: 1, onnotice: () => {} });
    await sql.unsafe(`DROP DATABASE IF EXISTS "${baseDestino}" WITH (FORCE)`);
    await sql.end();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
