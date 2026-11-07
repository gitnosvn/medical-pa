import { describe, expect, it } from "vitest";
import { normalizar, terminosTsquery } from "@/lib/texto";

describe("normalización de búsqueda", () => {
  it("ignora tildes, eñes y mayúsculas", () => {
    expect(normalizar("  JOSÉ   Ñañez  Huamán ")).toBe("jose nanez huaman");
    expect(normalizar("Zúñiga")).toBe(normalizar("zuniga"));
  });
  it("genera tsquery con prefijos y sin operadores inyectados", () => {
    expect(terminosTsquery("María Huam")).toBe("maria:* & huam:*");
    expect(terminosTsquery("a' | b & !c:*")).toBe("a:* & b:* & c:*");
    expect(terminosTsquery("  ' & | ")).toBeNull();
  });
  it("limita el número de términos", () => {
    expect(terminosTsquery("a b c d e f g h i j")?.split(" & ")).toHaveLength(8);
  });
});
