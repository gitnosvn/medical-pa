import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Lee los tokens de color de globals.css y verifica contraste WCAG 2.2 AA. */
const css = readFileSync("src/app/globals.css", "utf8");
const color = (nombre: string): string => {
  const m = new RegExp(`--color-${nombre}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m?.[1]) throw new Error(`Token no encontrado: ${nombre}`);
  return m[1];
};

function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Texto normal: ≥ 4.5:1 (WCAG 1.4.3). */
const PARES_TEXTO: [string, string][] = [
  ["texto", "fondo"],
  ["texto", "superficie"],
  ["texto-suave", "fondo"],
  ["texto-suave", "superficie"],
  ["primario", "superficie"],
  ["primario", "fondo"],
  ["primario", "primario-suave"],
  ["sobre-primario", "primario"],
  ["sobre-primario", "primario-hover"],
  ["peligro", "peligro-suave"],
  ["peligro", "superficie"],
  ["texto", "peligro-suave"],
  ["aviso", "aviso-suave"],
  ["exito", "exito-suave"],
  ["texto", "primario-suave"],
  ["texto-suave", "primario-suave"],
  ["texto-suave", "fondo"],
];

describe("contraste WCAG 2.2 AA", () => {
  it.each(PARES_TEXTO)("%s sobre %s ≥ 4.5:1", (fg, bg) => {
    expect(contraste(color(fg), color(bg))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["fondo", "superficie"])("el indicador de foco contrasta ≥ 3:1 con %s", (bg) => {
    expect(contraste(color("foco"), color(bg))).toBeGreaterThanOrEqual(3);
  });
  it.each(["fondo", "superficie"])(
    "el borde de controles contrasta ≥ 3:1 con %s (WCAG 1.4.11)",
    (bg) => {
      expect(contraste(color("borde-control"), color(bg))).toBeGreaterThanOrEqual(3);
    },
  );
});
