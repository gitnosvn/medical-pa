import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditar } from "@/server/contexto";
import {
  agregarDiagnostico,
  crearBorrador,
  firmarAtencion,
  guardarBorrador,
} from "@/server/datos/atenciones";
import { verificarAuditoria } from "@/server/datos/administracion";
import { errorBd, idPaciente, prepararEntorno, type Entorno } from "./entorno";

const DENEGADO = /permission denied|permiso denegado/i;

let e: Entorno;
let atencionFirmada: string;
beforeAll(async () => {
  e = await prepararEntorno();
  const ctx = e.ctx("profesional");
  const pac = await idPaciente(e.admin, "HC-00002");
  atencionFirmada = await crearBorrador(ctx, pac);
  await guardarBorrador(ctx, atencionFirmada, {
    tipo: "CONSULTA",
    motivo: "Control de presión arterial",
  });
  await agregarDiagnostico(ctx, atencionFirmada, { cie10: "I10", tipo: "D" });
  await firmarAtencion(ctx, atencionFirmada);
});
afterAll(async () => {
  await e?.cerrar();
});

describe("privilegios mínimos del rol de la aplicación", () => {
  it("no puede modificar, borrar ni vaciar la auditoría", async () => {
    await auditar(e.app, null, "test", { accion: "PRUEBA" });
    expect(await errorBd(e.app.execute(sql`UPDATE auditoria SET accion = 'X'`))).toMatch(DENEGADO);
    expect(await errorBd(e.app.execute(sql`DELETE FROM auditoria`))).toMatch(DENEGADO);
    expect(await errorBd(e.app.execute(sql`TRUNCATE auditoria`))).toMatch(DENEGADO);
  });

  it("no puede modificar ni borrar versiones clínicas", async () => {
    expect(await errorBd(e.app.execute(sql`UPDATE version_clinica SET motivo = 'x'`))).toMatch(
      DENEGADO,
    );
    expect(await errorBd(e.app.execute(sql`DELETE FROM version_clinica`))).toMatch(DENEGADO);
  });

  it("no puede borrar pacientes, antecedentes ni adjuntos", async () => {
    expect(await errorBd(e.app.execute(sql`DELETE FROM paciente WHERE nhc = 'HC-00003'`))).toMatch(
      DENEGADO,
    );
    expect(await errorBd(e.app.execute(sql`DELETE FROM antecedente`))).toMatch(DENEGADO);
    expect(await errorBd(e.app.execute(sql`DELETE FROM adjunto`))).toMatch(DENEGADO);
  });

  it("no puede crear tablas ni desactivar disparadores", async () => {
    expect(await errorBd(e.app.execute(sql`CREATE TABLE intrusa (id int)`))).toMatch(DENEGADO);
    expect(await errorBd(e.app.execute(sql`ALTER TABLE auditoria DISABLE TRIGGER ALL`))).toMatch(
      /must be owner|debe ser dueño/i,
    );
  });
});

describe("protecciones que aplican incluso al propietario", () => {
  it("la auditoría es inmutable también para el rol propietario", async () => {
    expect(await errorBd(e.admin.execute(sql`UPDATE auditoria SET accion = 'X'`))).toMatch(
      /no admite UPDATE/,
    );
    expect(await errorBd(e.admin.execute(sql`DELETE FROM auditoria`))).toMatch(/no admite DELETE/);
    expect(await errorBd(e.admin.execute(sql`TRUNCATE auditoria`))).toMatch(/no admite TRUNCATE/);
  });

  it("una atención firmada no se puede modificar ni borrar", async () => {
    expect(
      await errorBd(
        e.admin.execute(sql`UPDATE atencion SET motivo = 'alterado' WHERE id = ${atencionFirmada}`),
      ),
    ).toMatch(/firmada y es inmutable/);
    expect(
      await errorBd(e.admin.execute(sql`DELETE FROM atencion WHERE id = ${atencionFirmada}`)),
    ).toMatch(/No se eliminan atenciones firmadas/);
  });

  it("los diagnósticos de una atención firmada no se pueden tocar", async () => {
    const inmutables = /atención firmada son inmutables/;
    expect(
      await errorBd(
        e.admin.execute(
          sql`INSERT INTO diagnostico (atencion_id, cie10, descripcion, tipo) VALUES (${atencionFirmada}, 'J00', 'x', 'P')`,
        ),
      ),
    ).toMatch(inmutables);
    expect(
      await errorBd(
        e.admin.execute(
          sql`UPDATE diagnostico SET tipo = 'P' WHERE atencion_id = ${atencionFirmada}`,
        ),
      ),
    ).toMatch(inmutables);
    expect(
      await errorBd(
        e.admin.execute(sql`DELETE FROM diagnostico WHERE atencion_id = ${atencionFirmada}`),
      ),
    ).toMatch(inmutables);
  });

  it("los pacientes no se pueden borrar ni por el propietario", async () => {
    expect(
      await errorBd(e.admin.execute(sql`DELETE FROM paciente WHERE nhc = 'HC-00003'`)),
    ).toMatch(/no admite DELETE/);
  });
});

describe("cadena de auditoría", () => {
  it("asigna secuencia consecutiva y encadena los hashes", async () => {
    for (let i = 0; i < 5; i++) await auditar(e.app, null, "test", { accion: `CADENA_${i}` });
    const filas = await e.admin.$client<
      { secuencia: number; hash_anterior: string; hash: string }[]
    >`SELECT secuencia, hash_anterior, hash FROM auditoria ORDER BY secuencia`;
    filas.forEach((f, i) => {
      expect(Number(f.secuencia)).toBe(i + 1);
      expect(f.hash_anterior).toBe(i === 0 ? "0".repeat(64) : filas[i - 1]!.hash);
      expect(f.hash).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  it("se mantiene íntegra con inserciones concurrentes", async () => {
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => auditar(e.app, null, "test", { accion: `CONC_${i}` })),
    );
    const r = await verificarAuditoria(e.ctx("admin"));
    expect(r.primeraAlterada).toBeNull();
  });

  it("detecta una alteración hecha saltándose las protecciones", async () => {
    expect((await verificarAuditoria(e.ctx("admin"))).primeraAlterada).toBeNull();
    // Simula a un atacante con privilegios de propietario que desactiva el disparador.
    await e.admin.execute(sql`ALTER TABLE auditoria DISABLE TRIGGER auditoria_inmutable`);
    await e.admin.execute(sql`UPDATE auditoria SET accion = 'ALTERADA' WHERE secuencia = 3`);
    await e.admin.execute(sql`ALTER TABLE auditoria ENABLE TRIGGER auditoria_inmutable`);
    const r = await verificarAuditoria(e.ctx("admin"));
    expect(r.primeraAlterada).toBe(3);
  });
});
