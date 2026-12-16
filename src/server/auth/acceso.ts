import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { configuracion, sesion, usuario } from "@/db/schema";
import { auditar } from "../contexto";
import { sha256, tokenAleatorio } from "../cripto";
import { registroProfesional } from "@/lib/registro";
import { permisosDe, type Permiso, type Rol } from "../permisos";
import {
  hashPassword,
  validarPolitica,
  verificarPassword,
  verificarPasswordFicticio,
} from "./password";
import { dispositivoVigente, registrarDispositivo, revocarDispositivos } from "./dispositivo";
import { descifrarSecretoTotp, verificarTotp } from "./totp";

export interface OpcionesAcceso {
  maxIntentos: number;
  bloqueoMinutos: number;
  inactividadMinutos: number;
  maxHoras: number;
  /** Días que un dispositivo queda como de confianza tras el TOTP (0 = pedirlo siempre). */
  dispositivoDias: number;
}

export function opcionesDesdeEnv(): OpcionesAcceso {
  return {
    maxIntentos: Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5),
    bloqueoMinutos: Number(process.env.LOGIN_LOCK_MINUTES ?? 15),
    inactividadMinutos: Number(process.env.SESSION_IDLE_MINUTES ?? 15),
    maxHoras: Number(process.env.SESSION_MAX_HOURS ?? 168),
    dispositivoDias: Number(process.env.MFA_DISPOSITIVO_DIAS ?? 365),
  };
}

/** Tiempo máximo para introducir el segundo factor tras la contraseña. */
const MINUTOS_PENDIENTE_MFA = 5;

const MENSAJE_GENERICO = "Usuario o contraseña incorrectos.";

export type ResultadoLogin =
  | { ok: true; token: string; pendienteMfa: true }
  | { ok: true; token: string; pendienteMfa: false; debeCambiarPassword: boolean }
  | { ok: false; error: string; bloqueado?: boolean };

async function registrarFallo(
  db: Db,
  u: { id: string; intentosFallidos: number },
  op: OpcionesAcceso,
  origen: string | null,
  accion: string,
): Promise<boolean> {
  const intentos = u.intentosFallidos + 1;
  const bloquear = intentos >= op.maxIntentos;
  await db
    .update(usuario)
    .set({
      intentosFallidos: bloquear ? 0 : intentos,
      bloqueadoHasta: bloquear
        ? sql`now() + make_interval(mins => ${op.bloqueoMinutos})`
        : undefined,
    })
    .where(eq(usuario.id, u.id));
  await auditar(db, u.id, origen, {
    accion,
    entidad: "usuario",
    entidadId: u.id,
    resultado: "DENEGADO",
    detalle: { intentos, bloqueada: bloquear },
  });
  if (bloquear) {
    await auditar(db, u.id, origen, {
      accion: "CUENTA_BLOQUEADA",
      entidad: "usuario",
      entidadId: u.id,
      resultado: "DENEGADO",
      detalle: { minutos: op.bloqueoMinutos },
    });
  }
  return bloquear;
}

/**
 * Paso 1: usuario y contraseña. Si el navegador presenta un dispositivo de
 * confianza vigente de ese usuario, la sesión queda activa sin pedir TOTP;
 * si no, crea una sesión pendiente de segundo factor.
 */
export async function iniciarSesion(
  db: Db,
  datos: {
    usuario: string;
    password: string;
    origen: string | null;
    agente: string | null;
    dispositivos?: string[];
  },
  op: OpcionesAcceso = opcionesDesdeEnv(),
): Promise<ResultadoLogin> {
  const nombre = datos.usuario.trim().toLowerCase();
  const [u] = await db
    .select()
    .from(usuario)
    .where(sql`lower(${usuario.usuario}) = ${nombre}`)
    .limit(1);

  if (!u || !u.activo) {
    await verificarPasswordFicticio(datos.password);
    await auditar(db, null, datos.origen, {
      accion: "LOGIN_FALLIDO",
      resultado: "DENEGADO",
      detalle: { usuario: nombre.slice(0, 64), motivo: u ? "inactivo" : "desconocido" },
    });
    return { ok: false, error: MENSAJE_GENERICO };
  }

  if (u.bloqueadoHasta && u.bloqueadoHasta > new Date()) {
    await verificarPasswordFicticio(datos.password);
    await auditar(db, u.id, datos.origen, {
      accion: "LOGIN_BLOQUEADO",
      entidad: "usuario",
      entidadId: u.id,
      resultado: "DENEGADO",
    });
    return {
      ok: false,
      bloqueado: true,
      error: "La cuenta está bloqueada temporalmente por intentos fallidos. Inténtalo más tarde.",
    };
  }

  if (!(await verificarPassword(u.passwordHash, datos.password))) {
    const bloqueada = await registrarFallo(db, u, op, datos.origen, "LOGIN_FALLIDO");
    return bloqueada
      ? {
          ok: false,
          bloqueado: true,
          error: "Demasiados intentos fallidos. La cuenta quedó bloqueada temporalmente.",
        }
      : { ok: false, error: MENSAJE_GENERICO };
  }

  if (!u.totpSecretoCifrado) {
    await auditar(db, u.id, datos.origen, {
      accion: "LOGIN_SIN_2FA",
      entidad: "usuario",
      entidadId: u.id,
      resultado: "DENEGADO",
    });
    return {
      ok: false,
      error:
        "Tu cuenta no tiene segundo factor configurado. Pide al administrador que lo restablezca.",
    };
  }

  const token = tokenAleatorio();
  const dispositivo =
    op.dispositivoDias > 0 ? await dispositivoVigente(db, u.id, datos.dispositivos ?? []) : null;
  if (dispositivo) {
    await db
      .update(usuario)
      .set({ intentosFallidos: 0, bloqueadoHasta: null })
      .where(eq(usuario.id, u.id));
    await db.insert(sesion).values({
      id: sha256(token),
      usuarioId: u.id,
      mfaOk: true,
      expiraEn: sql`now() + make_interval(hours => ${op.maxHoras})`,
      ip: datos.origen,
      agente: datos.agente?.slice(0, 300) ?? null,
    });
    await auditar(db, u.id, datos.origen, {
      accion: "LOGIN_OK",
      entidad: "usuario",
      entidadId: u.id,
      detalle: { segundoFactor: "dispositivo_confiable", dispositivoId: dispositivo },
    });
    return {
      ok: true,
      token,
      pendienteMfa: false,
      debeCambiarPassword: u.debeCambiarPassword,
    };
  }
  await db.insert(sesion).values({
    id: sha256(token),
    usuarioId: u.id,
    mfaOk: false,
    expiraEn: sql`now() + make_interval(mins => ${MINUTOS_PENDIENTE_MFA})`,
    ip: datos.origen,
    agente: datos.agente?.slice(0, 300) ?? null,
  });
  await auditar(db, u.id, datos.origen, {
    accion: "LOGIN_PASSWORD_OK",
    entidad: "usuario",
    entidadId: u.id,
  });
  return { ok: true, token, pendienteMfa: true };
}

export type ResultadoSegundoFactor =
  | {
      ok: true;
      debeCambiarPassword: boolean;
      /** Token del dispositivo de confianza (null si está desactivado). */
      dispositivo: string | null;
    }
  | { ok: false; error: string; reiniciar?: boolean };

/** Paso 2: código TOTP. Activa la sesión con la duración máxima configurada. */
export async function verificarSegundoFactor(
  db: Db,
  token: string,
  codigo: string,
  origen: string | null,
  op: OpcionesAcceso = opcionesDesdeEnv(),
): Promise<ResultadoSegundoFactor> {
  const id = sha256(token);
  const [fila] = await db
    .select({ s: sesion, u: usuario })
    .from(sesion)
    .innerJoin(usuario, eq(usuario.id, sesion.usuarioId))
    .where(and(eq(sesion.id, id), eq(sesion.mfaOk, false), sql`${sesion.expiraEn} > now()`))
    .limit(1);
  if (!fila || !fila.u.activo || !fila.u.totpSecretoCifrado) {
    return {
      ok: false,
      reiniciar: true,
      error: "La verificación expiró. Vuelve a iniciar sesión.",
    };
  }
  const { u } = fila;
  const secreto = descifrarSecretoTotp(u.id, u.totpSecretoCifrado!);
  const r = await verificarTotp(secreto, codigo, u.totpUltimoEpoch);
  if (!r.ok) {
    const bloqueada = await registrarFallo(db, u, op, origen, "LOGIN_2FA_FALLIDO");
    if (bloqueada) {
      await db.delete(sesion).where(eq(sesion.id, id));
      return {
        ok: false,
        reiniciar: true,
        error: "Demasiados intentos fallidos. La cuenta quedó bloqueada temporalmente.",
      };
    }
    return {
      ok: false,
      error:
        r.motivo === "reutilizado"
          ? "Ese código ya se usó. Espera al siguiente código."
          : "Código incorrecto.",
    };
  }
  await db
    .update(usuario)
    .set({ intentosFallidos: 0, bloqueadoHasta: null, totpUltimoEpoch: r.epoch })
    .where(eq(usuario.id, u.id));
  await db
    .update(sesion)
    .set({
      mfaOk: true,
      ultimaActividad: sql`now()`,
      expiraEn: sql`now() + make_interval(hours => ${op.maxHoras})`,
    })
    .where(eq(sesion.id, id));
  await auditar(db, u.id, origen, {
    accion: "LOGIN_OK",
    entidad: "usuario",
    entidadId: u.id,
    detalle: { segundoFactor: "totp" },
  });
  const dispositivo =
    op.dispositivoDias > 0
      ? await registrarDispositivo(db, u.id, op.dispositivoDias, {
          ip: origen,
          agente: fila.s.agente,
        })
      : null;
  return { ok: true, debeCambiarPassword: u.debeCambiarPassword, dispositivo };
}

export interface UsuarioSesion {
  id: string;
  usuario: string;
  nombre: string;
  roles: Rol[];
  colegiatura: string | null;
  debeCambiarPassword: boolean;
  permisos: Set<Permiso>;
  inactividadMinutos: number;
}

/**
 * Valida una sesión completa (con segundo factor). Aplica el cierre por
 * inactividad y la duración máxima. Actualiza la última actividad cada minuto.
 */
export async function validarSesion(
  db: Db,
  token: string,
  origen: string | null,
  op: OpcionesAcceso = opcionesDesdeEnv(),
): Promise<UsuarioSesion | null> {
  const id = sha256(token);
  const [fila] = await db
    .select({
      s: sesion,
      u: usuario,
      inactiva: sql<boolean>`${sesion.ultimaActividad} < now() - make_interval(mins => ${op.inactividadMinutos})`,
      expirada: sql<boolean>`${sesion.expiraEn} <= now()`,
      tocar: sql<boolean>`${sesion.ultimaActividad} < now() - interval '60 seconds'`,
    })
    .from(sesion)
    .innerJoin(usuario, eq(usuario.id, sesion.usuarioId))
    .where(and(eq(sesion.id, id), eq(sesion.mfaOk, true)))
    .limit(1);
  if (!fila) return null;
  if (fila.inactiva || fila.expirada || !fila.u.activo) {
    await db.delete(sesion).where(eq(sesion.id, id));
    await auditar(db, fila.u.id, origen, {
      accion: "SESION_CERRADA",
      entidad: "usuario",
      entidadId: fila.u.id,
      detalle: {
        motivo: fila.inactiva ? "inactividad" : fila.expirada ? "expiracion" : "inactivo",
      },
    });
    return null;
  }
  if (fila.tocar) {
    await db
      .update(sesion)
      .set({ ultimaActividad: sql`now()` })
      .where(eq(sesion.id, id));
  }
  const [conf] = await db
    .select({ asistenteVeClinico: configuracion.asistenteVeClinico })
    .from(configuracion)
    .limit(1);
  return {
    id: fila.u.id,
    usuario: fila.u.usuario,
    nombre: fila.u.nombre,
    roles: fila.u.roles,
    // Registro completo (CMP35132-RNE28290): es lo que queda sellado al firmar o emitir.
    colegiatura: registroProfesional(fila.u),
    debeCambiarPassword: fila.u.debeCambiarPassword,
    permisos: permisosDe(fila.u.roles, { asistenteVeClinico: conf?.asistenteVeClinico }),
    inactividadMinutos: op.inactividadMinutos,
  };
}

export async function cerrarSesion(
  db: Db,
  token: string,
  origen: string | null,
  motivo = "usuario",
): Promise<void> {
  const [s] = await db
    .delete(sesion)
    .where(eq(sesion.id, sha256(token)))
    .returning();
  if (s) {
    await auditar(db, s.usuarioId, origen, {
      accion: "LOGOUT",
      entidad: "usuario",
      entidadId: s.usuarioId,
      detalle: { motivo },
    });
  }
}

export async function cambiarPassword(
  db: Db,
  usuarioId: string,
  actual: string,
  nueva: string,
  origen: string | null,
  /** Tokens de dispositivo del navegador actual: este dispositivo sigue siendo de confianza. */
  dispositivosActuales: string[] = [],
): Promise<{ ok: true } | { ok: false; errores: string[] }> {
  const [u] = await db.select().from(usuario).where(eq(usuario.id, usuarioId)).limit(1);
  if (!u) return { ok: false, errores: ["Usuario no encontrado."] };
  if (!(await verificarPassword(u.passwordHash, actual))) {
    await auditar(db, u.id, origen, {
      accion: "PASSWORD_CAMBIO_FALLIDO",
      entidad: "usuario",
      entidadId: u.id,
      resultado: "DENEGADO",
    });
    return { ok: false, errores: ["La contraseña actual no es correcta."] };
  }
  const errores = validarPolitica(nueva, { usuario: u.usuario, nombre: u.nombre });
  if (nueva === actual) errores.push("La nueva contraseña debe ser distinta de la actual.");
  if (errores.length) return { ok: false, errores };
  await db
    .update(usuario)
    .set({
      passwordHash: await hashPassword(nueva),
      debeCambiarPassword: false,
      actualizadoEn: sql`now()`,
    })
    .where(eq(usuario.id, u.id));
  await auditar(db, u.id, origen, {
    accion: "PASSWORD_CAMBIADA",
    entidad: "usuario",
    entidadId: u.id,
  });
  // Los demás dispositivos de confianza vuelven a pedir el código TOTP.
  await revocarDispositivos(db, u.id, "cambio_password", origen, {
    tokens: dispositivosActuales,
  });
  return { ok: true };
}
