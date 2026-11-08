import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buscarPacientes } from "@/db/busqueda";
import { runMigrations } from "@/db/migrar";
import { configuracion, paciente } from "@/db/schema";
import { prepararEntorno, URL_ADMIN, type Entorno } from "./entorno";

let e: Entorno;
beforeAll(async () => {
  e = await prepararEntorno();
});
afterAll(async () => {
  await e?.cerrar();
});

describe("migraciones", () => {
  it("instala unaccent, pg_trgm y la configuración es_unaccent", async () => {
    const ext = await e.admin.execute<{ extname: string }>(
      sql`SELECT extname FROM pg_extension WHERE extname IN ('unaccent','pg_trgm') ORDER BY 1`,
    );
    expect(ext.map((r) => r.extname)).toEqual(["pg_trgm", "unaccent"]);
    const [ts] = await e.admin.execute<{ v: string }>(
      sql`SELECT to_tsvector('public.es_unaccent', 'Médicos atendiendo') AS v`,
    );
    expect(ts?.v).toContain("medic");
    expect(ts?.v).not.toMatch(/é/);
  });

  it("son idempotentes (aplicar de nuevo no falla)", async () => {
    await expect(runMigrations(URL_ADMIN)).resolves.toBeUndefined();
  });
});

describe("restricciones del modelo", () => {
  const base = {
    tipoDocumento: "DNI" as const,
    nombres: "Prueba",
    apellido1: "Ficticia",
    sexo: "M" as const,
    fechaNac: "2000-01-01",
    ficticio: true,
  };

  it("rechaza un DNI que no tiene 8 dígitos", async () => {
    await expect(
      e.app.insert(paciente).values({ ...base, nhc: "HC-T-1", numeroDocumento: "123" }),
    ).rejects.toThrow();
  });

  it("rechaza NHC duplicado y documento duplicado", async () => {
    await expect(
      e.app.insert(paciente).values({ ...base, nhc: "HC-00001", numeroDocumento: "99999991" }),
    ).rejects.toThrow();
    await expect(
      e.app.insert(paciente).values({ ...base, nhc: "HC-T-2", numeroDocumento: "99000001" }),
    ).rejects.toThrow();
  });

  it("permite repetir números provisionales cuando falta documento", async () => {
    await e.app.insert(paciente).values({
      ...base,
      tipoDocumento: "OTRO",
      numeroDocumento: "PROV-0001",
      documentoProvisional: true,
      nhc: "HC-T-3",
    });
  });

  it("no admite una retención menor a 20 años", async () => {
    await expect(
      e.app
        .update(configuracion)
        .set({ retencionAnios: 5 })
        .where(sql`id = 1`),
    ).rejects.toThrow();
  });

  it("la semilla solo contiene datos marcados como ficticios", async () => {
    const [r] = await e.admin.execute<{ reales: number }>(
      sql`SELECT count(*)::int AS reales FROM paciente WHERE NOT ficticio`,
    );
    expect(r?.reales).toBe(0);
  });
});

describe("búsqueda de pacientes", () => {
  const nombres = async (q: string) =>
    (await buscarPacientes(e.app, q)).map((r) => r.nombreCompleto);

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
    expect((await buscarPacientes(e.app, "99000004"))[0]?.nombreCompleto).toBe(
      "Óscar Mamani Condori",
    );
    expect((await buscarPacientes(e.app, "HC-00003"))[0]?.nombreCompleto).toBe(
      "Ana Lucía Pérez Cárdenas",
    );
    expect((await buscarPacientes(e.app, "900 000 009"))[0]?.nombreCompleto).toBe(
      "Carmen Rodríguez Ayala",
    );
  });

  it("no falla con entradas maliciosas o vacías", async () => {
    expect(await buscarPacientes(e.app, "")).toEqual([]);
    await expect(buscarPacientes(e.app, "'); DROP TABLE paciente; --")).resolves.toBeInstanceOf(
      Array,
    );
    await expect(buscarPacientes(e.app, "a & | ! :*")).resolves.toBeInstanceOf(Array);
    const [r] = await e.admin.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM paciente`);
    expect(r?.n).toBeGreaterThan(0);
  });
});
