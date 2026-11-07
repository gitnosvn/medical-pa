import { existsSync } from "node:fs";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buscarPacientes } from "@/db/busqueda";
import { createDb, type Db } from "@/db/client";
import { ensureDatabase, runMigrations } from "@/db/migrar";
import { configuracion, paciente } from "@/db/schema";
import { sembrar } from "@/db/semilla";

if (!process.env.DATABASE_URL_TEST && existsSync(".env")) process.loadEnvFile(".env");
const url = process.env.DATABASE_URL_TEST;
if (!url)
  throw new Error("DATABASE_URL_TEST no definida: arranca el entorno con `npm run dev:up`.");
if (!/_test$/.test(new URL(url).pathname)) {
  throw new Error(
    "Por seguridad, las pruebas solo corren sobre una base cuyo nombre termina en _test.",
  );
}

let db: Db;

beforeAll(async () => {
  await ensureDatabase(url);
  await runMigrations(url);
  db = createDb(url, { max: 2 });
  await db.execute(sql`TRUNCATE paciente, configuracion`);
  await sembrar(db);
});

afterAll(async () => {
  await db?.$client.end();
});

describe("migraciones", () => {
  it("instala unaccent, pg_trgm y la configuración es_unaccent", async () => {
    const ext = await db.execute<{ extname: string }>(
      sql`SELECT extname FROM pg_extension WHERE extname IN ('unaccent','pg_trgm') ORDER BY 1`,
    );
    expect(ext.map((r) => r.extname)).toEqual(["pg_trgm", "unaccent"]);
    const [ts] = await db.execute<{ v: string }>(
      sql`SELECT to_tsvector('public.es_unaccent', 'Médicos atendiendo') AS v`,
    );
    expect(ts?.v).toContain("medic");
    expect(ts?.v).not.toMatch(/é/);
  });

  it("son idempotentes (aplicar de nuevo no falla)", async () => {
    await expect(runMigrations(url)).resolves.toBeUndefined();
  });
});

describe("restricciones del modelo", () => {
  it("rechaza un DNI que no tiene 8 dígitos", async () => {
    await expect(
      db.insert(paciente).values({
        nhc: "HC-T-1",
        tipoDocumento: "DNI",
        numeroDocumento: "123",
        nombres: "Prueba",
        apellido1: "Ficticia",
        sexo: "F",
        fechaNac: "2000-01-01",
        ficticio: true,
      }),
    ).rejects.toThrow();
  });

  it("rechaza NHC duplicado y documento duplicado", async () => {
    const base = {
      tipoDocumento: "DNI" as const,
      nombres: "Prueba",
      apellido1: "Ficticia",
      sexo: "M" as const,
      fechaNac: "2000-01-01",
      ficticio: true,
    };
    await expect(
      db.insert(paciente).values({ ...base, nhc: "HC-00001", numeroDocumento: "99999991" }),
    ).rejects.toThrow();
    await expect(
      db.insert(paciente).values({ ...base, nhc: "HC-T-2", numeroDocumento: "99000001" }),
    ).rejects.toThrow();
  });

  it("permite repetir números provisionales cuando falta documento", async () => {
    const prov = {
      tipoDocumento: "OTRO" as const,
      numeroDocumento: "PROV-0001",
      documentoProvisional: true,
      nombres: "Otro",
      apellido1: "Provisional",
      sexo: "X" as const,
      fechaNac: "1995-01-01",
      ficticio: true,
    };
    await db.insert(paciente).values({ ...prov, nhc: "HC-T-3" });
    await db.execute(sql`DELETE FROM paciente WHERE nhc = 'HC-T-3'`);
  });

  it("no admite una retención menor a 20 años", async () => {
    await expect(
      db
        .update(configuracion)
        .set({ retencionAnios: 5 })
        .where(sql`id = 1`),
    ).rejects.toThrow();
  });

  it("la semilla solo contiene datos marcados como ficticios", async () => {
    const [r] = await db.execute<{ reales: number }>(
      sql`SELECT count(*)::int AS reales FROM paciente WHERE NOT ficticio`,
    );
    expect(r?.reales).toBe(0);
  });
});

describe("búsqueda de pacientes", () => {
  const nombres = async (q: string) => (await buscarPacientes(db, q)).map((r) => r.nombreCompleto);

  it("ignora tildes y mayúsculas", async () => {
    expect(await nombres("JOSE NANEZ")).toContain("José Luis Ñañez Ríos");
    expect(await nombres("huaman")).toEqual(
      expect.arrayContaining(["María José Huamán Quispe", "Valeria Quispe Huamán"]),
    );
  });

  it("busca por prefijo mientras se escribe", async () => {
    expect(await nombres("Gutié")).toContain("Rosa Elvira Gutiérrez Paredes");
  });

  it("tolera errores de escritura", async () => {
    expect(await nombres("Gutierres")).toContain("Rosa Elvira Gutiérrez Paredes");
    expect(await nombres("Zuniga Loaiza")).toContain("Iñaki Zúñiga Loayza");
  });

  it("encuentra por documento, NHC y teléfono exactos, primero", async () => {
    expect((await buscarPacientes(db, "99000004"))[0]?.nombreCompleto).toBe("Óscar Mamani Condori");
    expect((await buscarPacientes(db, "HC-00003"))[0]?.nombreCompleto).toBe(
      "Ana Lucía Pérez Cárdenas",
    );
    expect((await buscarPacientes(db, "900 000 009"))[0]?.nombreCompleto).toBe(
      "Carmen Rodríguez Ayala",
    );
  });

  it("no falla con entradas maliciosas o vacías", async () => {
    expect(await buscarPacientes(db, "")).toEqual([]);
    await expect(buscarPacientes(db, "'); DROP TABLE paciente; --")).resolves.toBeInstanceOf(Array);
    await expect(buscarPacientes(db, "a & | ! :*")).resolves.toBeInstanceOf(Array);
    const [r] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM paciente`);
    expect(r?.n).toBeGreaterThan(0);
  });
});
