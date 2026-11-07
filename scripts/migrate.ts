import { ensureDatabase, runMigrations } from "../src/db/migrar";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL no definida");

await runMigrations(url);
console.log("Migraciones aplicadas.");

const testUrl = process.env.DATABASE_URL_TEST;
if (testUrl && process.env.NODE_ENV !== "production") {
  await ensureDatabase(testUrl);
  await runMigrations(testUrl);
  console.log("Base de pruebas preparada.");
}
