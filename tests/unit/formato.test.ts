import { describe, expect, it } from "vitest";
import {
  aCentimos,
  calcularEdad,
  edadTexto,
  esMenor,
  fechaCorta,
  hoyISO,
  nombreCompleto,
  soles,
} from "@/lib/formato";

describe("importes en soles", () => {
  it("formatea céntimos en PEN con formato es-PE", () => {
    expect(soles(123450)).toMatch(/S\/\s?1,234\.50/);
    expect(soles(0)).toMatch(/S\/\s?0\.00/);
  });
  it("rechaza importes no enteros en céntimos", () => {
    expect(() => soles(10.5)).toThrow();
  });
  it.each([
    ["150", 15000],
    ["150.5", 15050],
    ["150,50", 15050],
    ["1,234.56", 123456],
    ["1.234,56", 123456],
    ["S/ 20", 2000],
    ["0.1", 10],
  ])("convierte %s a %i céntimos", (txt, esperado) => {
    expect(aCentimos(txt)).toBe(esperado);
  });
  it.each(["abc", "1.234.5x", "10.123", ""])("rechaza %s", (txt) => {
    expect(() => aCentimos(txt)).toThrow();
  });
  it("suma sin errores de coma flotante", () => {
    expect(aCentimos("0.1") + aCentimos("0.2")).toBe(30);
  });
});

describe("fechas en America/Lima", () => {
  it("hoyISO usa la zona de Lima (UTC-5), no UTC", () => {
    // 2026-01-01 03:00 UTC = 2025-12-31 22:00 en Lima
    expect(hoyISO(new Date("2026-01-01T03:00:00Z"))).toBe("2025-12-31");
    expect(hoyISO(new Date("2026-01-01T06:00:00Z"))).toBe("2026-01-01");
  });
  it("fechaCorta no desplaza el día", () => {
    expect(fechaCorta("2024-02-29")).toBe("29/02/2024");
  });
});

describe("edad calculada al consultar", () => {
  it("cuenta años cumplidos", () => {
    expect(calcularEdad("1985-03-14", "2026-03-13").anios).toBe(40);
    expect(calcularEdad("1985-03-14", "2026-03-14").anios).toBe(41);
  });
  it("maneja nacidos el 29 de febrero", () => {
    expect(calcularEdad("2000-02-29", "2026-02-28")).toEqual({ anios: 25, meses: 11, dias: 30 });
    expect(calcularEdad("2000-02-29", "2026-03-01").anios).toBe(26);
  });
  it("expresa lactantes en meses o días", () => {
    expect(edadTexto("2026-01-10", "2026-11-07")).toBe("9 meses");
    expect(edadTexto("2026-11-01", "2026-11-07")).toBe("6 días");
    expect(edadTexto("2025-10-07", "2026-11-07")).toBe("13 meses");
    expect(edadTexto("1990-05-05", "2026-11-07")).toBe("36 años");
  });
  it("detecta menores de edad (18 años en Perú)", () => {
    expect(esMenor("2008-11-08", "2026-11-07")).toBe(true);
    expect(esMenor("2008-11-07", "2026-11-07")).toBe(false);
  });
  it("rechaza nacimientos futuros", () => {
    expect(() => calcularEdad("2030-01-01", "2026-01-01")).toThrow();
  });
});

describe("nombre completo calculado", () => {
  it("compone en orden natural y por apellidos", () => {
    const p = { nombres: "Ana Lucía", apellido1: "Pérez", apellido2: "Cárdenas" };
    expect(nombreCompleto(p)).toBe("Ana Lucía Pérez Cárdenas");
    expect(nombreCompleto(p, "apellidos")).toBe("Pérez Cárdenas, Ana Lucía");
    expect(nombreCompleto({ ...p, apellido2: null })).toBe("Ana Lucía Pérez");
  });
});
