import { createDb } from "../src/db/client";
import { ensureDatabase, fijarPasswordApp, runMigrations } from "../src/db/migrar";
import { asegurarPlantillasBase } from "../src/db/plantillas";

/** Plantillas de documentos iniciales (idempotente; nunca sobrescribe). */
async function plantillas(u: string) {
  const db = createDb(u, { max: 1 });
  try {
    return await asegurarPlantillasBase(db);
  } finally {
    await db.$client.end();
  }
}

/** Aplica migraciones con el rol propietario y prepara el rol de la aplicación. */
const url = process.env.DATABASE_URL_ADMIN;
const appPassword = process.env.APP_DB_PASSWORD;
if (!url) throw new Error("DATABASE_URL_ADMIN no definida");
if (!appPassword) throw new Error("APP_DB_PASSWORD no definida");

await runMigrations(url);
await fijarPasswordApp(url, appPassword);
const nuevas = await plantillas(url);
console.log(
  `Migraciones aplicadas y rol de aplicación preparado.${nuevas ? ` Plantillas base: ${nuevas}.` : ""}`,
);

const testUrl = process.env.DATABASE_URL_TEST_ADMIN;
if (testUrl && process.env.NODE_ENV !== "production") {
  await ensureDatabase(testUrl);
  await runMigrations(testUrl);
  await plantillas(testUrl);
  console.log("Base de pruebas preparada.");
}
