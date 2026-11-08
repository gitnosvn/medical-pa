#!/usr/bin/env node
// Crea .env a partir de .env.example sustituyendo los marcadores "cambiar-*"
// por secretos aleatorios. Si .env ya existe, no lo toca.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) {
  console.log(".env ya existe; no se modifica.");
  process.exit(0);
}

const hex = (n) => randomBytes(n).toString("hex");
const pgPass = hex(24);
const appPass = hex(24);
const values = {
  POSTGRES_PASSWORD: pgPass,
  APP_DB_PASSWORD: appPass,
  S3_ACCESS_KEY: `GK${hex(12)}`,
  S3_SECRET_KEY: hex(32),
  GARAGE_RPC_SECRET: hex(32),
  GARAGE_ADMIN_TOKEN: hex(32),
  SESSION_SECRET: hex(32),
  DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  RESTIC_PASSWORD: hex(32),
};

const out = readFileSync(".env.example", "utf8")
  .split(/\r?\n/)
  .map((line) => {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!m) return line;
    const [, key, value] = m;
    if (key in values) return `${key}=${values[key]}`;
    if (key.startsWith("DATABASE_URL")) {
      return `${key}=${value.replace("cambiar-postgres", pgPass).replace("cambiar-app-db", appPass)}`;
    }
    return line;
  })
  .join("\n");

writeFileSync(".env", out, { mode: 0o600 });
console.log(
  ".env creado con secretos aleatorios. Guárdalo fuera del repositorio y de los respaldos.",
);
