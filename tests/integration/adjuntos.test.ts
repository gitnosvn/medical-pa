import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leerObjeto } from "@/server/almacen";
import { ErrorPermiso, ErrorValidacion } from "@/server/contexto";
import { sha256 } from "@/server/cripto";
import {
  descargarAdjunto,
  enlaceTemporal,
  retirarAdjunto,
  subirAdjunto,
} from "@/server/datos/adjuntos";
import { obtenerFicha } from "@/server/datos/pacientes";
import { idPaciente, prepararEntorno, ultimosEventos, type Entorno } from "./entorno";

/** PNG mínimo válido de 1×1 píxel. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

let e: Entorno;
let pacienteId: string;
beforeAll(async () => {
  e = await prepararEntorno();
  pacienteId = await idPaciente(e.admin, "HC-00008");
});
afterAll(async () => {
  await e?.cerrar();
});

function parametros(url: string) {
  const u = new URL(url, "http://x");
  return { exp: Number(u.searchParams.get("exp")), f: u.searchParams.get("f") ?? "" };
}

describe("subida", () => {
  it("guarda el archivo cifrado y registra tipo real, tamaño y SHA-256", async () => {
    const id = await subirAdjunto(e.ctx("profesional"), {
      pacienteId,
      categoria: "CLINICO",
      descripcion: "Radiografía",
      nombre: "../../etc/rx.png",
      datos: PNG,
    });
    const [a] = await e.admin.$client<
      {
        mime: string;
        tamano: number;
        sha256: string;
        clave_objeto: string;
        nombre_original: string;
      }[]
    >`
      SELECT mime, tamano, sha256, clave_objeto, nombre_original FROM adjunto WHERE id = ${id}`;
    expect(a).toMatchObject({
      mime: "image/png",
      tamano: PNG.length,
      sha256: sha256(PNG),
      nombre_original: "rx.png",
    });
    const guardado = await leerObjeto(a!.clave_objeto);
    expect(guardado.subarray(0, 8).equals(PNG.subarray(0, 8))).toBe(false);
    expect(guardado.includes(PNG.subarray(16, 32))).toBe(false);
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({ accion: "ADJUNTO_SUBIR" });
  });

  it("rechaza archivos cuyo contenido no es un tipo admitido, aunque la extensión lo sea", async () => {
    const ejecutable = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(100)]);
    await expect(
      subirAdjunto(e.ctx("profesional"), {
        pacienteId,
        categoria: "CLINICO",
        nombre: "foto.png",
        datos: ejecutable,
      }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({
      accion: "ADJUNTO_RECHAZADO",
      resultado: "DENEGADO",
    });
  });

  it("rechaza archivos vacíos y por encima del tamaño máximo", async () => {
    const original = process.env.ADJUNTO_MAX_MB;
    process.env.ADJUNTO_MAX_MB = "1";
    try {
      await expect(
        subirAdjunto(e.ctx("profesional"), {
          pacienteId,
          categoria: "CLINICO",
          nombre: "x.pdf",
          datos: Buffer.alloc(0),
        }),
      ).rejects.toBeInstanceOf(ErrorValidacion);
      const grande = Buffer.concat([PDF, Buffer.alloc(1024 * 1024)]);
      await expect(
        subirAdjunto(e.ctx("profesional"), {
          pacienteId,
          categoria: "CLINICO",
          nombre: "x.pdf",
          datos: grande,
        }),
      ).rejects.toThrow(/máximo/);
    } finally {
      process.env.ADJUNTO_MAX_MB = original;
    }
  });
});

describe("descarga con enlace temporal", () => {
  let id: string;
  beforeAll(async () => {
    id = await subirAdjunto(e.ctx("profesional"), {
      pacienteId,
      categoria: "CLINICO",
      nombre: "informe.pdf",
      datos: PDF,
    });
  });

  it("descifra y verifica la integridad", async () => {
    const url = await enlaceTemporal(e.ctx("profesional"), id);
    expect(url).toMatch(new RegExp(`^/api/adjuntos/${id}\\?exp=\\d+&f=`));
    const { exp, f } = parametros(url);
    const a = await descargarAdjunto(e.ctx("profesional"), id, exp, f);
    expect(a.datos.equals(PDF)).toBe(true);
    expect(a.mime).toBe("application/pdf");
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({
      accion: "ADJUNTO_DESCARGAR",
      resultado: "OK",
    });
  });

  it("rechaza enlaces caducados, alterados o de otro usuario", async () => {
    const url = await enlaceTemporal(e.ctx("profesional"), id, Date.now() - 10 * 60_000);
    const caducado = parametros(url);
    await expect(
      descargarAdjunto(e.ctx("profesional"), id, caducado.exp, caducado.f),
    ).rejects.toThrow(/caducó/);

    const vigente = parametros(await enlaceTemporal(e.ctx("profesional"), id));
    await expect(
      descargarAdjunto(e.ctx("profesional"), id, vigente.exp + 600, vigente.f),
    ).rejects.toThrow(/caducó/);
    // Un enlace firmado para la profesional no sirve a otro usuario.
    await expect(
      descargarAdjunto(
        e.ctx("asistente", { asistenteVeClinico: true }),
        id,
        vigente.exp,
        vigente.f,
      ),
    ).rejects.toThrow(/caducó/);
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({
      accion: "ADJUNTO_DESCARGAR",
      resultado: "DENEGADO",
    });
  });

  it("el Asistente no obtiene enlaces de adjuntos clínicos, solo administrativos", async () => {
    await expect(enlaceTemporal(e.ctx("asistente"), id)).rejects.toBeInstanceOf(ErrorPermiso);
    const admin = await subirAdjunto(e.ctx("asistente"), {
      pacienteId,
      categoria: "ADMINISTRATIVO",
      nombre: "dni.png",
      datos: PNG,
    });
    const { exp, f } = parametros(await enlaceTemporal(e.ctx("asistente"), admin));
    await expect(descargarAdjunto(e.ctx("asistente"), admin, exp, f)).resolves.toMatchObject({
      mime: "image/png",
    });
    const ficha = await obtenerFicha(e.ctx("asistente"), pacienteId);
    expect(ficha.adjuntos.every((a) => a.categoria === "ADMINISTRATIVO")).toBe(true);
  });
});

describe("retiro lógico", () => {
  it("oculta el adjunto, conserva el objeto y exige motivo", async () => {
    const id = await subirAdjunto(e.ctx("profesional"), {
      pacienteId,
      categoria: "CLINICO",
      nombre: "dup.png",
      datos: PNG,
    });
    await expect(retirarAdjunto(e.ctx("profesional"), id, "")).rejects.toBeInstanceOf(
      ErrorValidacion,
    );
    await expect(retirarAdjunto(e.ctx("asistente"), id, "no tiene permiso")).rejects.toBeInstanceOf(
      ErrorPermiso,
    );
    await retirarAdjunto(e.ctx("profesional"), id, "subido por duplicado");
    const ficha = await obtenerFicha(e.ctx("profesional"), pacienteId);
    expect(ficha.adjuntos.map((a) => a.id)).not.toContain(id);
    const [a] = await e.admin.$client<{ clave_objeto: string; motivo_retiro: string }[]>`
      SELECT clave_objeto, motivo_retiro FROM adjunto WHERE id = ${id}`;
    expect(a?.motivo_retiro).toBe("subido por duplicado");
    await expect(leerObjeto(a!.clave_objeto)).resolves.toBeInstanceOf(Buffer);
    // Ni el propietario puede cambiar el contenido registrado o volver a modificarlo.
    await expect(
      e.admin.execute(sql`UPDATE adjunto SET motivo_retiro = 'otro' WHERE id = ${id}`),
    ).rejects.toThrow();
  });
});
