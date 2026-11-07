import { describe, expect, it } from "vitest";
import { construirCsp } from "@/proxy";

describe("Content-Security-Policy", () => {
  const csp = construirCsp("abc123", false);
  it("usa nonce y prohíbe eval en producción", () => {
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain("unsafe-eval");
  });
  it("impide incrustar la app y objetos", () => {
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'self'");
  });
  it("no permite orígenes externos", () => {
    expect(csp).not.toMatch(/https?:\/\//);
  });
});
