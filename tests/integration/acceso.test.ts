import { generate } from "otplib";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cambiarPassword,
  cerrarSesion,
  iniciarSesion,
  validarSesion,
  verificarSegundoFactor,
  type OpcionesAcceso,
} from "@/server/auth/acceso";
import { registrarDispositivo } from "@/server/auth/dispositivo";
import { sha256 } from "@/server/cripto";
import { crearUsuarioBase, restablecerAcceso } from "@/server/datos/administracion";
import { prepararEntorno, ultimosEventos, type Entorno } from "./entorno";

const OP: OpcionesAcceso = {
  maxIntentos: 3,
  bloqueoMinutos: 15,
  inactividadMinutos: 15,
  maxHoras: 12,
  dispositivoDias: 0,
};

let e: Entorno;
beforeAll(async () => {
  e = await prepararEntorno();
});
afterAll(async () => {
  await e?.cerrar();
});

const login = (usuario: string, password: string) =>
  iniciarSesion(e.app, { usuario, password, origen: "10.0.0.1", agente: "vitest" }, OP);

/** Código TOTP para un instante concreto (evita reutilizar el mismo periodo). */
const codigo = (secreto: string, desplazamientoPeriodos = 0) =>
  generate({ secret: secreto, epoch: Math.floor(Date.now() / 1000) + desplazamientoPeriodos * 30 });

describe("inicio de sesión con segundo factor", () => {
  it("rechaza contraseña incorrecta con mensaje genérico y lo audita", async () => {
    const u = e.usuarios.profesional;
    const r = await login(u.usuario, "incorrecta-123456");
    expect(r).toEqual({ ok: false, error: "Usuario o contraseña incorrectos." });
    const [ev] = await ultimosEventos(e.admin, 1);
    expect(ev).toMatchObject({
      accion: "LOGIN_FALLIDO",
      resultado: "DENEGADO",
      usuario_id: u.usuarioId,
    });
  });

  it("no revela si el usuario existe", async () => {
    const r = await login("no.existe", "lo-que-sea-123");
    expect(r).toEqual({ ok: false, error: "Usuario o contraseña incorrectos." });
  });

  it("la contraseña correcta crea una sesión pendiente que aún no da acceso", async () => {
    const u = e.usuarios.profesional;
    const r = await login(u.usuario, u.passwordTemporal);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await validarSesion(e.app, r.token, null, OP)).toBeNull();
    // El token no se guarda en claro.
    const [s] = await e.admin.$client<
      { id: string }[]
    >`SELECT id FROM sesion WHERE id = ${sha256(r.token)}`;
    expect(s?.id).toBe(sha256(r.token));
  });

  it("el código TOTP correcto activa la sesión y uno reutilizado se rechaza", async () => {
    const u = e.usuarios.profesional;
    const r1 = await login(u.usuario, u.passwordTemporal);
    if (!r1.ok) throw new Error("login");
    const c = await codigo(u.secretoTotp);
    const v1 = await verificarSegundoFactor(e.app, r1.token, c, null, OP);
    expect(v1).toEqual({ ok: true, debeCambiarPassword: true, dispositivo: null });
    const sesion = await validarSesion(e.app, r1.token, null, OP);
    expect(sesion?.usuario).toBe(u.usuario);
    expect(sesion?.permisos.has("clinico.leer")).toBe(true);

    // Mismo código en otra sesión: reutilización.
    const r2 = await login(u.usuario, u.passwordTemporal);
    if (!r2.ok) throw new Error("login");
    const v2 = await verificarSegundoFactor(e.app, r2.token, c, null, OP);
    expect(v2).toMatchObject({ ok: false, error: expect.stringMatching(/ya se usó/) });
  });

  it("rechaza códigos con formato inválido", async () => {
    const u = e.usuarios.asistente;
    const r = await login(u.usuario, u.passwordTemporal);
    if (!r.ok) throw new Error("login");
    expect(await verificarSegundoFactor(e.app, r.token, "12ab56", null, OP)).toMatchObject({
      ok: false,
    });
  });
});

describe("bloqueo por intentos", () => {
  it("bloquea la cuenta tras el máximo de fallos y rechaza incluso la contraseña correcta", async () => {
    const u = e.usuarios.admin;
    for (let i = 0; i < OP.maxIntentos - 1; i++) {
      expect(await login(u.usuario, "mala-contraseña-1")).toMatchObject({ ok: false });
    }
    const ultimo = await login(u.usuario, "mala-contraseña-1");
    expect(ultimo).toMatchObject({ ok: false, bloqueado: true });
    expect(await login(u.usuario, u.passwordTemporal)).toMatchObject({
      ok: false,
      bloqueado: true,
    });
    const eventos = (await ultimosEventos(e.admin, 4)).map((x) => x.accion);
    expect(eventos).toContain("CUENTA_BLOQUEADA");
    expect(eventos[0]).toBe("LOGIN_BLOQUEADO");
  });

  it("se desbloquea cuando vence el plazo", async () => {
    const u = e.usuarios.admin;
    await e.admin.execute(
      sql`UPDATE usuario SET bloqueado_hasta = now() - interval '1 minute' WHERE id = ${u.usuarioId}`,
    );
    expect((await login(u.usuario, u.passwordTemporal)).ok).toBe(true);
  });
});

describe("expiración de la sesión", () => {
  async function sesionActiva(quien: "profesional" | "asistente", _n: number) {
    const u = e.usuarios[quien];
    // Permite reutilizar el periodo actual en esta prueba (la protección se prueba arriba).
    await e.admin.execute(
      sql`UPDATE usuario SET totp_ultimo_epoch = NULL WHERE id = ${u.usuarioId}`,
    );
    const r = await login(u.usuario, u.passwordTemporal);
    if (!r.ok) throw new Error("login");
    const v = await verificarSegundoFactor(e.app, r.token, await codigo(u.secretoTotp), null, OP);
    if (!v.ok) throw new Error(`2FA: ${v.error}`);
    return r.token;
  }

  it("se cierra por inactividad y lo audita", async () => {
    const token = await sesionActiva("asistente", 1);
    expect(await validarSesion(e.app, token, null, OP)).not.toBeNull();
    await e.admin.execute(
      sql`UPDATE sesion SET ultima_actividad = now() - interval '16 minutes' WHERE id = ${sha256(token)}`,
    );
    expect(await validarSesion(e.app, token, null, OP)).toBeNull();
    const [ev] = await ultimosEventos(e.admin, 1);
    expect(ev).toMatchObject({ accion: "SESION_CERRADA", detalle: { motivo: "inactividad" } });
  });

  it("se cierra al superar la duración máxima", async () => {
    const token = await sesionActiva("profesional", 2);
    await e.admin.execute(
      sql`UPDATE sesion SET expira_en = now() - interval '1 second' WHERE id = ${sha256(token)}`,
    );
    expect(await validarSesion(e.app, token, null, OP)).toBeNull();
  });

  it("cerrar sesión elimina la sesión y lo audita", async () => {
    const token = await sesionActiva("profesional", 3);
    await cerrarSesion(e.app, token, null);
    expect(await validarSesion(e.app, token, null, OP)).toBeNull();
    expect((await ultimosEventos(e.admin, 1))[0]?.accion).toBe("LOGOUT");
  });
});

describe("cambio de contraseña", () => {
  it("aplica la política de contraseña fuerte", async () => {
    const u = e.usuarios.asistente;
    const r = await cambiarPassword(e.app, u.usuarioId, u.passwordTemporal, "corta", null);
    expect(r.ok).toBe(false);
  });

  it("guarda un hash Argon2id y quita la marca de contraseña temporal", async () => {
    const u = e.usuarios.asistente;
    const nueva = "Frase-larga de prueba 2026";
    expect(await cambiarPassword(e.app, u.usuarioId, u.passwordTemporal, nueva, null)).toEqual({
      ok: true,
    });
    const [fila] = await e.admin.$client<
      { password_hash: string; debe_cambiar_password: boolean }[]
    >`
      SELECT password_hash, debe_cambiar_password FROM usuario WHERE id = ${u.usuarioId}`;
    expect(fila?.password_hash).toMatch(/^\$argon2id\$/);
    expect(fila?.debe_cambiar_password).toBe(false);
    expect((await login(u.usuario, nueva)).ok).toBe(true);
  });
});

describe("dispositivo de confianza (el código TOTP se pide una vez por dispositivo)", () => {
  const OPD: OpcionesAcceso = { ...OP, maxIntentos: 10, dispositivoDias: 30 };
  let cred: Awaited<ReturnType<typeof crearUsuarioBase>>;
  let dispositivo = "";
  const entrar = (password: string, dispositivos: string[], op = OPD) =>
    iniciarSesion(
      e.app,
      { usuario: cred.usuario, password, origen: "10.0.0.2", agente: "vitest", dispositivos },
      op,
    );

  beforeAll(async () => {
    cred = await crearUsuarioBase(e.admin, {
      usuario: "disp.prueba",
      nombre: "Dispositivo Prueba Ficticia",
      roles: ["PROFESIONAL"],
      colegiatura: "000777",
      especialidad: "",
      email: "",
    });
  });

  it("tras el primer TOTP registra el dispositivo y guarda solo su hash", async () => {
    const r = await entrar(cred.passwordTemporal, []);
    if (!r.ok || !r.pendienteMfa) throw new Error("debía pedir el segundo factor");
    const v = await verificarSegundoFactor(
      e.app,
      r.token,
      await codigo(cred.secretoTotp),
      null,
      OPD,
    );
    if (!v.ok || !v.dispositivo) throw new Error("debía registrar el dispositivo");
    dispositivo = v.dispositivo;
    const filas = await e.admin.$client<{ token_hash: string; expira: boolean }[]>`
      SELECT token_hash, expira_en BETWEEN now() + interval '29 days' AND now() + interval '31 days' AS expira
      FROM dispositivo_confiable WHERE usuario_id = ${cred.usuarioId}`;
    expect(filas).toEqual([{ token_hash: sha256(dispositivo), expira: true }]);
  });

  it("en ese dispositivo basta la contraseña: la sesión queda activa sin código", async () => {
    const r = await entrar(cred.passwordTemporal, [
      "otro-token-ajeno-que-no-existe-0123456789",
      dispositivo,
    ]);
    if (!r.ok || r.pendienteMfa) throw new Error("no debía pedir el código");
    expect(r.debeCambiarPassword).toBe(true);
    expect((await validarSesion(e.app, r.token, null, OPD))?.usuario).toBe(cred.usuario);
    const [ev] = await ultimosEventos(e.admin, 1);
    expect(ev).toMatchObject({ accion: "LOGIN_OK", usuario_id: cred.usuarioId });
    expect(ev?.detalle).toMatchObject({ segundoFactor: "dispositivo_confiable" });
  });

  it("la contraseña se sigue exigiendo aunque el dispositivo sea de confianza", async () => {
    const r = await entrar("incorrecta-123456", [dispositivo]);
    expect(r).toMatchObject({ ok: false, error: "Usuario o contraseña incorrectos." });
  });

  it("el token de un usuario no sirve para otro", async () => {
    const u = e.usuarios.profesional;
    const r = await iniciarSesion(
      e.app,
      {
        usuario: u.usuario,
        password: u.passwordTemporal,
        origen: null,
        agente: null,
        dispositivos: [dispositivo],
      },
      OPD,
    );
    expect(r).toMatchObject({ ok: true, pendienteMfa: true });
  });

  it("con MFA_DISPOSITIVO_DIAS=0 se pide siempre el código", async () => {
    const r = await entrar(cred.passwordTemporal, [dispositivo], { ...OPD, dispositivoDias: 0 });
    expect(r).toMatchObject({ ok: true, pendienteMfa: true });
  });

  it("un dispositivo vencido vuelve a pedir el código", async () => {
    const vencido = await registrarDispositivo(e.admin, cred.usuarioId, 1, {
      ip: null,
      agente: null,
    });
    await e.admin.$client`
      UPDATE dispositivo_confiable SET expira_en = now() - interval '1 minute'
      WHERE token_hash = ${sha256(vencido)}`;
    expect(await entrar(cred.passwordTemporal, [vencido])).toMatchObject({ pendienteMfa: true });
  });

  it("cambiar la contraseña revoca los demás dispositivos y conserva el actual", async () => {
    const otro = await registrarDispositivo(e.admin, cred.usuarioId, 30, {
      ip: null,
      agente: null,
    });
    const nueva = "Nueva frase larga segura 2026";
    expect(
      await cambiarPassword(e.app, cred.usuarioId, cred.passwordTemporal, nueva, null, [
        dispositivo,
      ]),
    ).toEqual({ ok: true });
    expect(await entrar(nueva, [otro])).toMatchObject({ ok: true, pendienteMfa: true });
    expect(await entrar(nueva, [dispositivo])).toMatchObject({ ok: true, pendienteMfa: false });
    expect((await ultimosEventos(e.admin, 5)).map((x) => x.accion)).toContain(
      "DISPOSITIVOS_REVOCADOS",
    );
  });

  it("restablecer el acceso revoca todos los dispositivos", async () => {
    const c = await restablecerAcceso(e.ctx("admin"), cred.usuarioId);
    expect(await entrar(c.passwordTemporal, [dispositivo])).toMatchObject({
      ok: true,
      pendienteMfa: true,
    });
  });
});
