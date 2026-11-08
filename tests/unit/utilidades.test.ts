import { describe, expect, it } from "vitest";
import { analizarCsv, normalizarCodigo } from "@/db/cie10";
import { formAObjeto } from "@/lib/formulario";
import { jsonCanonico } from "@/lib/json-canonico";
import { detectarTipo, nombreSeguro } from "@/server/archivos";
import { compararManifiesto, msHastaProxima } from "@/server/copias/comun";
import { imc } from "@/server/datos/atenciones";

const bytes = (...x: number[]) => Uint8Array.from(x);
const texto = (s: string, relleno = 16) =>
  new Uint8Array([...Buffer.from(s), ...new Array(relleno).fill(0)]);

describe("detección del tipo real de archivo", () => {
  it.each([
    ["JPEG", bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0), "image/jpeg"],
    ["PNG", bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), "image/png"],
    ["PDF", texto("%PDF-1.7"), "application/pdf"],
    ["WEBP", texto("RIFF\0\0\0\0WEBPVP8 "), "image/webp"],
    ["HEIC", texto("\0\0\0\x18ftypheic"), "image/heic"],
  ])("reconoce %s", (_, b, mime) => {
    expect(detectarTipo(b)).toBe(mime);
  });

  it.each([
    ["ejecutable", texto("MZ\x90\0")],
    ["HTML", texto("<!doctype html><script>")],
    ["SVG", texto("<svg xmlns=")],
    ["vacío", new Uint8Array()],
  ])("rechaza %s", (_, b) => {
    expect(detectarTipo(b)).toBeNull();
  });

  it("limpia nombres de archivo peligrosos", () => {
    expect(nombreSeguro("../../etc/passwd")).toBe("passwd");
    expect(nombreSeguro('C:\\x\\a"b<c>.pdf')).toBe("a_b_c_.pdf");
    expect(nombreSeguro("")).toBe("archivo");
  });
});

describe("formularios y JSON canónico", () => {
  it("convierte FormData anidado, listas y casillas", () => {
    const fd = new FormData();
    fd.set("nombres", "Ana");
    fd.set("responsable.nombre", "Madre");
    fd.set("signosVitales.peso", "60");
    fd.append("roles[]", "A");
    fd.append("roles[]", "B");
    fd.set("sinDocumento", "on");
    expect(formAObjeto(fd)).toEqual({
      nombres: "Ana",
      responsable: { nombre: "Madre" },
      signosVitales: { peso: "60" },
      roles: ["A", "B"],
      sinDocumento: true,
    });
  });

  it("produce la misma cadena con distinto orden de claves", () => {
    expect(jsonCanonico({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: null } })).toBe(
      jsonCanonico({ a: { c: null, d: [2, { x: 2, y: 1 }] }, b: 1 }),
    );
    expect(jsonCanonico({ a: undefined, b: 1 })).toBe('{"b":1}');
  });
});

describe("cálculos clínicos", () => {
  it("IMC calculado al consultar", () => {
    expect(imc(82.5, 170)).toBe(28.5);
    expect(imc(null, 170)).toBeNull();
    expect(imc(60, 0)).toBeNull();
  });
});

describe("importador CIE-10", () => {
  it("valida formato, normaliza códigos e informa errores por línea", () => {
    const { filas, informe } = analizarCsv(
      "codigo;descripcion\nJ069;Infección aguda vías respiratorias\nj00;Resfriado común\nXX1;Malo\nI10;\nJ00;Duplicado\n",
    );
    expect(filas.map((f) => f.codigo)).toEqual(["J06.9", "J00"]);
    expect(informe).toMatchObject({ leidas: 5, validas: 2 });
    expect(informe.errores.map((e) => e.linea)).toEqual([4, 5, 6]);
    expect(informe.errores[2]?.motivo).toMatch(/duplicado/);
  });

  it("admite coma o tabulador como separador", () => {
    expect(analizarCsv("codigo,descripcion\nK29.7,Gastritis").filas).toHaveLength(1);
    expect(analizarCsv("codigo\tdescripcion\nK29.7\tGastritis").filas).toHaveLength(1);
    expect(normalizarCodigo(" e11.9 ")).toBe("E11.9");
  });
});

describe("copias de seguridad", () => {
  const manifiesto = {
    tablas: { paciente: { filas: 3, md5: "a" }, auditoria: { filas: 10, md5: "b" } },
    auditoria: { total: 10, ultimoHash: "h" },
  };

  it("acepta una restauración idéntica", () => {
    expect(compararManifiesto(manifiesto, { ...manifiesto }, [{ clave: "x", ok: true }])).toEqual(
      [],
    );
  });

  it("detecta filas perdidas, contenido distinto, cadena alterada y objetos dañados", () => {
    const dif = compararManifiesto(
      manifiesto,
      {
        tablas: { paciente: { filas: 2, md5: "a" }, auditoria: { filas: 10, md5: "z" } },
        auditoria: { total: 10, ultimoHash: "h", primeraAlterada: 4 },
      },
      [{ clave: "obj1", ok: false }],
    );
    expect(dif.join("\n")).toMatch(/paciente: 2 filas/);
    expect(dif.join("\n")).toMatch(/auditoria: el contenido no coincide/);
    expect(dif.join("\n")).toMatch(/alterada desde la secuencia 4/);
    expect(dif.join("\n")).toMatch(/obj1/);
  });

  it("calcula la próxima copia en hora de Lima", () => {
    // 2026-11-07 06:00 UTC = 01:00 en Lima → 02:30 Lima en 90 min.
    expect(msHastaProxima(2, 30, new Date("2026-11-07T06:00:00Z"))).toBe(90 * 60_000);
    // 08:00 UTC = 03:00 Lima → la del día siguiente (23 h 30 min).
    expect(msHastaProxima(2, 30, new Date("2026-11-07T08:00:00Z"))).toBe((23 * 60 + 30) * 60_000);
  });
});
