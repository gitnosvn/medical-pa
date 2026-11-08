/**
 * Copia de seguridad cifrada con restic:
 *   1. pg_dump (formato custom) de la base completa.
 *   2. Objetos del almacén S3 (ya cifrados con AES-256-GCM por la aplicación).
 *   3. manifiesto.json con conteos y huellas para verificar la restauración.
 * La contraseña de restic (RESTIC_PASSWORD) y la clave de datos (DATA_ENCRYPTION_KEY)
 * NO se incluyen en la copia: deben custodiarse aparte.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import postgres from "postgres";
import { leerObjeto, listarObjetos } from "../../src/server/almacen";
import {
  ejecutarComando,
  estadoAuditoria,
  huellasTablas,
  type Manifiesto,
} from "../../src/server/copias/comun";
import { sha256 } from "../../src/server/cripto";

const url = process.env.DATABASE_URL_ADMIN;
if (!url) throw new Error("DATABASE_URL_ADMIN no definida");
if (!process.env.RESTIC_REPOSITORY || !process.env.RESTIC_PASSWORD) {
  throw new Error("RESTIC_REPOSITORY y RESTIC_PASSWORD son obligatorias");
}

async function registrarAuditoria(resultado: "OK" | "ERROR", detalle: Record<string, unknown>) {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  try {
    await sql`INSERT INTO auditoria (secuencia, accion, resultado, origen, detalle, hash_anterior, hash)
              VALUES (0, 'COPIA_SEGURIDAD', ${resultado}, 'copias', ${sql.json(detalle as never)}, '', '')`;
  } finally {
    await sql.end();
  }
}

const inicio = Date.now();
// Ruta fija: restic agrupa instantáneas por ruta y así la retención funciona.
const dir = join(tmpdir(), "copia-sistema-clinico");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
try {
  // 1. Base de datos
  ejecutarComando("pg_dump", [
    "--format=custom",
    "--no-owner",
    "--file",
    join(dir, "bd.dump"),
    "--dbname",
    url,
  ]);

  // 2. Objetos (se copian tal cual: cifrados)
  const objetos: Manifiesto["objetos"] = [];
  for await (const o of listarObjetos()) {
    const datos = await leerObjeto(o.clave);
    const destino = join(dir, "objetos", o.clave);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, datos);
    objetos.push({ clave: o.clave, tamano: datos.length, sha256: sha256(datos) });
  }

  // 3. Manifiesto
  const auditoria = await estadoAuditoria(url);
  const manifiesto: Manifiesto = {
    formato: "sistema-clinico/copia/v1",
    creado: new Date().toISOString(),
    baseDatos: new URL(url).pathname.slice(1),
    tablas: await huellasTablas(url),
    objetos,
    auditoria: { total: auditoria.total, ultimoHash: auditoria.ultimoHash },
  };
  writeFileSync(join(dir, "manifiesto.json"), JSON.stringify(manifiesto, null, 2));

  // 4. restic: iniciar el repositorio si hace falta, respaldar, podar y comprobar
  try {
    ejecutarComando("restic", ["cat", "config"]);
  } catch {
    ejecutarComando("restic", ["init"]);
    console.log("Repositorio restic creado.");
  }
  const salida = ejecutarComando(
    "restic",
    ["backup", ".", "--tag", "sistema-clinico", "--host", "consultorio", "--json"],
    { cwd: dir },
  );
  const resumen = salida
    .trim()
    .split("\n")
    .map((l) => {
      try {
        return JSON.parse(l) as { message_type?: string; snapshot_id?: string };
      } catch {
        return {};
      }
    })
    .find((m) => m.message_type === "summary");
  ejecutarComando("restic", [
    "forget",
    "--group-by",
    "host,tags",
    "--tag",
    "sistema-clinico",
    "--keep-daily",
    process.env.COPIAS_RETENER_DIARIAS ?? "14",
    "--keep-weekly",
    process.env.COPIAS_RETENER_SEMANALES ?? "8",
    "--keep-monthly",
    process.env.COPIAS_RETENER_MENSUALES ?? "24",
    "--prune",
  ]);
  ejecutarComando("restic", ["check"]);

  const detalle = {
    snapshot: resumen?.snapshot_id?.slice(0, 12),
    tablas: Object.keys(manifiesto.tablas).length,
    filas: Object.values(manifiesto.tablas).reduce((s, t) => s + t.filas, 0),
    objetos: objetos.length,
    segundos: Math.round((Date.now() - inicio) / 1000),
  };
  await registrarAuditoria("OK", detalle);
  console.log(`Copia completada: ${JSON.stringify(detalle)}`);
} catch (e) {
  await registrarAuditoria("ERROR", { error: String(e).slice(0, 500) }).catch(() => {});
  console.error("La copia falló:", e);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
