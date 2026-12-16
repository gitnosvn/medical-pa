import { describe, expect, it } from "vitest";
import { aCsv, soles2 } from "@/server/datos/reportes";
import { importeEsquema } from "@/server/datos/tarifas";

describe("importes escritos por el usuario → céntimos", () => {
  it.each([
    ["80", 8000],
    ["80.5", 8050],
    ["1 234,50", 123450],
    ["S/ 20", 2000],
    ["0.10", 10],
    [12.34, 1234],
  ])("%s → %d", (entrada, esperado) => {
    expect(importeEsquema.parse(entrada)).toBe(esperado);
  });

  it.each(["", "abc", "1.234", "-5", "1.2.3"])("rechaza «%s»", (entrada) => {
    expect(importeEsquema.safeParse(entrada).success).toBe(false);
  });

  it("evita errores de coma flotante (0.1 + 0.2)", () => {
    expect(importeEsquema.parse("0.1") + importeEsquema.parse("0.2")).toBe(30);
  });
});

describe("CSV de reportes", () => {
  it("formatea soles con dos decimales y neutraliza fórmulas", () => {
    expect(soles2(123450)).toBe("1234.50");
    expect(aCsv(["x"], [["@SUMA(A1)"], ["-1"]])).toBe("﻿x\r\n'@SUMA(A1)\r\n'-1\r\n");
  });
});

describe("registro profesional en documentos", () => {
  it("compone CMP + colegiatura + RNE", async () => {
    const { registroProfesional, mostrarRegistro } = await import("@/lib/registro");
    expect(registroProfesional({ colegio: "CMP", colegiatura: "35132", rne: "28290" })).toBe(
      "CMP35132-RNE28290",
    );
    expect(registroProfesional({ colegio: "cop", colegiatura: "1234", rne: null })).toBe("COP1234");
    expect(registroProfesional({ colegiatura: null })).toBeNull();
    // Registros antiguos (solo número) y nuevos (completos).
    expect(mostrarRegistro("35132")).toBe("CMP35132");
    expect(mostrarRegistro("CMP35132-RNE28290")).toBe("CMP35132-RNE28290");
    expect(mostrarRegistro(null)).toBe("—");
  });
});
