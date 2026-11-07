import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

const base = {
  NODE_ENV: "development",
  APP_URL: "https://localhost:8443",
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  S3_ENDPOINT: "http://localhost:9000",
  S3_REGION: "us-east-1",
  S3_BUCKET: "adjuntos",
  S3_ACCESS_KEY: "minio-abc",
  S3_SECRET_KEY: "secreto-largo",
  SESSION_SECRET: "x".repeat(32),
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
};

describe("configuración", () => {
  it("aplica valores por defecto de Perú", () => {
    const env = parseEnv(base);
    expect(env.APP_TIMEZONE).toBe("America/Lima");
    expect(env.APP_CURRENCY).toBe("PEN");
    expect(env.RETENTION_YEARS).toBe(20);
  });
  it("no admite retención menor a 20 años", () => {
    expect(() => parseEnv({ ...base, RETENTION_YEARS: "10" })).toThrow(/20 años/);
  });
  it("exige secreto de sesión largo", () => {
    expect(() => parseEnv({ ...base, SESSION_SECRET: "corto" })).toThrow();
  });
  it("en producción rechaza marcadores de .env.example", () => {
    expect(() =>
      parseEnv({ ...base, NODE_ENV: "production", S3_SECRET_KEY: "cambiar-s3-secreto" }),
    ).toThrow(/valor de ejemplo/);
  });
  it("en producción exige clave de cifrado de 32 bytes", () => {
    expect(() =>
      parseEnv({ ...base, NODE_ENV: "production", DATA_ENCRYPTION_KEY: "YWJj" }),
    ).toThrow(/32 bytes/);
  });
  it(".env.example no contiene secretos reales", () => {
    const txt = readFileSync(".env.example", "utf8");
    for (const clave of [
      "POSTGRES_PASSWORD",
      "S3_SECRET_KEY",
      "SESSION_SECRET",
      "RESTIC_PASSWORD",
    ]) {
      expect(txt).toMatch(new RegExp(`^${clave}=cambiar`, "m"));
    }
  });
});
