import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "env-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function generar(): Record<string, string> {
  copyFileSync(".env.example", join(dir, ".env.example"));
  rmSync(join(dir, ".env"), { force: true });
  execFileSync(process.execPath, [resolve("scripts/generar-env.mjs")], { cwd: dir });
  return Object.fromEntries(
    readFileSync(join(dir, ".env"), "utf8")
      .split("\n")
      .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => [m[1]!, m[2]!]),
  );
}

describe("generador de .env", () => {
  const env = generar();

  it("no deja ningún marcador «cambiar-*», tampoco dentro de las URL", () => {
    const conMarcador = Object.entries(env).filter(([, v]) => v.includes("cambiar"));
    expect(conMarcador).toEqual([]);
  });

  it("las URL de base de datos usan las contraseñas generadas de cada rol", () => {
    expect(new URL(env.DATABASE_URL!).password).toBe(env.APP_DB_PASSWORD);
    expect(new URL(env.DATABASE_URL_TEST!).password).toBe(env.APP_DB_PASSWORD);
    expect(new URL(env.DATABASE_URL_ADMIN!).password).toBe(env.POSTGRES_PASSWORD);
    expect(env.APP_DB_PASSWORD).not.toBe(env.POSTGRES_PASSWORD);
  });

  it("genera claves con el formato exigido", () => {
    expect(Buffer.from(env.DATA_ENCRYPTION_KEY!, "base64")).toHaveLength(32);
    expect(env.S3_ACCESS_KEY).toMatch(/^GK[0-9a-f]{24}$/);
    expect(env.S3_SECRET_KEY).toMatch(/^[0-9a-f]{64}$/);
    expect(env.SESSION_SECRET!.length).toBeGreaterThanOrEqual(32);
  });

  it("produce secretos distintos en cada ejecución", () => {
    expect(generar().SESSION_SECRET).not.toBe(env.SESSION_SECRET);
  });
});
