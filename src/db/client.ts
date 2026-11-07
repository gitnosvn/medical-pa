import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = ReturnType<typeof createDb>;

export function createDb(url: string, opts: { max?: number } = {}) {
  const sqlClient = postgres(url, {
    max: opts.max ?? 10,
    // Fechas DATE como texto ISO: evita desplazamientos de zona horaria.
    types: {
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    },
    connection: { TimeZone: "America/Lima", application_name: "sistema-clinico" },
  });
  return Object.assign(drizzle(sqlClient, { schema }), { $client: sqlClient });
}

const globalForDb = globalThis as unknown as { __db?: Db };

/** Conexión compartida del servidor (perezosa). */
export function db(): Db {
  if (!globalForDb.__db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL no definida");
    globalForDb.__db = createDb(url);
  }
  return globalForDb.__db;
}
