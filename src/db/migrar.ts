import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { createDb } from "./client";

/** Crea la base indicada si no existe (útil para la base de pruebas). */
export async function ensureDatabase(url: string): Promise<void> {
  const u = new URL(url);
  const name = u.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Nombre de base no válido: ${name}`);
  u.pathname = "/postgres";
  const admin = postgres(u.toString(), { max: 1, onnotice: () => {} });
  try {
    const rows = await admin`SELECT 1 FROM pg_database WHERE datname = ${name}`;
    if (rows.length === 0) await admin.unsafe(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
}

export async function runMigrations(url: string): Promise<void> {
  const database = createDb(url, { max: 1 });
  try {
    await migrate(database, { migrationsFolder: "./migrations" });
  } finally {
    await database.$client.end();
  }
}

/** Fija la contraseña del rol de aplicación (no se guarda en las migraciones). */
export async function fijarPasswordApp(urlAdmin: string, password: string): Promise<void> {
  if (password.length < 16) throw new Error("APP_DB_PASSWORD debe tener al menos 16 caracteres");
  const admin = postgres(urlAdmin, { max: 1, onnotice: () => {} });
  try {
    const [fila] = await admin<{ sql: string }[]>`
      SELECT format('ALTER ROLE clinico_app WITH LOGIN PASSWORD %L', ${password}::text) AS sql`;
    await admin.unsafe(fila!.sql);
  } finally {
    await admin.end();
  }
}
