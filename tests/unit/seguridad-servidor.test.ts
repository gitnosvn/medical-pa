import { generate } from "otplib";
import { beforeAll, describe, expect, it } from "vitest";
import {
  generarPasswordTemporal,
  hashPassword,
  validarPolitica,
  verificarPassword,
} from "@/server/auth/password";
import {
  cifrarSecretoTotp,
  descifrarSecretoTotp,
  generarSecretoTotp,
  uriTotp,
  verificarTotp,
} from "@/server/auth/totp";
import {
  cifrarBuffer,
  cifrarTexto,
  descifrarBuffer,
  descifrarTexto,
  firmar,
  sha256,
  verificarFirma,
} from "@/server/cripto";
import { permisosDe, PERMISOS } from "@/server/permisos";

beforeAll(() => {
  process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  process.env.SESSION_SECRET = "s".repeat(40);
});

describe("cifrado AES-256-GCM", () => {
  it("cifra y descifra; cada cifrado usa un IV distinto", () => {
    const datos = Buffer.from("Alergia a penicilina");
    const a = cifrarBuffer(datos, "adjunto:1");
    const b = cifrarBuffer(datos, "adjunto:1");
    expect(a.equals(b)).toBe(false);
    expect(descifrarBuffer(a, "adjunto:1").equals(datos)).toBe(true);
  });

  it("detecta alteraciones y no descifra con otro contexto (clave derivada)", () => {
    const c = cifrarBuffer(Buffer.from("dato"), "adjunto:1");
    const alterado = Buffer.from(c);
    alterado[alterado.length - 1]! ^= 1;
    expect(() => descifrarBuffer(alterado, "adjunto:1")).toThrow();
    expect(() => descifrarBuffer(c, "adjunto:2")).toThrow();
  });

  it("no descifra con otra clave maestra", () => {
    const t = cifrarTexto("secreto", "totp:x");
    const original = process.env.DATA_ENCRYPTION_KEY;
    process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
    expect(() => descifrarTexto(t, "totp:x")).toThrow();
    process.env.DATA_ENCRYPTION_KEY = original;
    expect(descifrarTexto(t, "totp:x")).toBe("secreto");
  });

  it("rechaza claves maestras que no son de 32 bytes", () => {
    const original = process.env.DATA_ENCRYPTION_KEY;
    process.env.DATA_ENCRYPTION_KEY = "YWJj";
    expect(() => cifrarTexto("x", "c")).toThrow(/32 bytes/);
    process.env.DATA_ENCRYPTION_KEY = original;
  });

  it("firma HMAC verificable y resistente a cambios", () => {
    const f = firmar("id|usuario|123");
    expect(verificarFirma("id|usuario|123", f)).toBe(true);
    expect(verificarFirma("id|usuario|124", f)).toBe(false);
    expect(verificarFirma("id|usuario|123", f.slice(0, -1))).toBe(false);
  });

  it("sha256 en hexadecimal", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("contraseñas", () => {
  it("usa Argon2id y verifica correctamente", async () => {
    const h = await hashPassword("Una frase de prueba larga");
    expect(h).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
    expect(await verificarPassword(h, "Una frase de prueba larga")).toBe(true);
    expect(await verificarPassword(h, "otra")).toBe(false);
    expect(await verificarPassword("hash-corrupto", "x")).toBe(false);
  });

  it.each([
    ["corta1A!", /al menos 12/],
    ["solominusculas", /3 tipos/],
    ["contraseña123", /común/],
    ["aaaaaaaaaaaaaaaa", /repetir/],
  ])("rechaza %s", (pwd, motivo) => {
    expect(validarPolitica(pwd).join(" ")).toMatch(motivo);
  });

  it("no admite el usuario ni el nombre dentro de la contraseña", () => {
    expect(validarPolitica("Mariela-2026-xyz", { usuario: "mariela" })).not.toEqual([]);
    expect(validarPolitica("Zapata#Segura2026", { nombre: "Dra. Lucía Zapata" })).not.toEqual([]);
  });

  it.each(["Tres-Tipos-123", "una frase larga sin simbolos"])("acepta %s", (pwd) => {
    expect(validarPolitica(pwd)).toEqual([]);
  });

  it("genera contraseñas temporales que cumplen la política", () => {
    for (let i = 0; i < 20; i++) expect(validarPolitica(generarPasswordTemporal())).toEqual([]);
  });
});

describe("TOTP", () => {
  it("genera un URI otpauth y guarda el secreto cifrado", () => {
    const s = generarSecretoTotp();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(uriTotp("dra.demo", s)).toMatch(/^otpauth:\/\/totp\/Consultorio:dra\.demo\?.*secret=/);
    const c = cifrarSecretoTotp("u1", s);
    expect(c).not.toContain(s);
    expect(descifrarSecretoTotp("u1", c)).toBe(s);
    expect(() => descifrarSecretoTotp("u2", c)).toThrow();
  });

  it("acepta el código vigente, rechaza la reutilización y los códigos falsos", async () => {
    const s = generarSecretoTotp();
    const codigo = await generate({ secret: s });
    const r = await verificarTotp(s, codigo, null);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await verificarTotp(s, codigo, r.epoch)).toEqual({ ok: false, motivo: "reutilizado" });
    expect(await verificarTotp(s, codigo === "000000" ? "111111" : "000000", null)).toMatchObject({
      ok: false,
    });
    expect(await verificarTotp(s, "abc", null)).toEqual({ ok: false, motivo: "invalido" });
  });

  it("tolera ±30 s de desfase y rechaza códigos más antiguos", async () => {
    const s = generarSecretoTotp();
    const ahora = Math.floor(Date.now() / 1000);
    expect(
      (await verificarTotp(s, await generate({ secret: s, epoch: ahora - 30 }), null)).ok,
    ).toBe(true);
    expect(
      (await verificarTotp(s, await generate({ secret: s, epoch: ahora - 120 }), null)).ok,
    ).toBe(false);
  });
});

describe("matriz de permisos", () => {
  it("el Asistente no lee texto clínico por defecto", () => {
    const p = permisosDe(["ASISTENTE"]);
    expect(p.has("clinico.leer")).toBe(false);
    expect(p.has("alertas.leer")).toBe(true);
    expect(p.has("paciente.editar")).toBe(true);
    expect(permisosDe(["ASISTENTE"], { asistenteVeClinico: true }).has("clinico.leer")).toBe(true);
    expect(permisosDe(["ASISTENTE"], { asistenteVeClinico: true }).has("clinico.escribir")).toBe(
      false,
    );
  });

  it("el Administrador no tiene acceso clínico y el Profesional no administra", () => {
    const a = permisosDe(["ADMIN"]);
    expect([...a].some((x) => x.startsWith("clinico") || x.startsWith("paciente"))).toBe(false);
    const p = permisosDe(["PROFESIONAL"]);
    expect(p.has("usuarios.gestionar") || p.has("auditoria.leer")).toBe(false);
  });

  it("los roles combinados suman permisos", () => {
    expect(permisosDe(["PROFESIONAL", "ADMIN"]).size).toBe(PERMISOS.length - 0);
  });
});
