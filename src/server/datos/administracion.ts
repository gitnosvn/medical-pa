import { and, desc, eq, gte, lte, ne, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { auditoria, configuracion, incidente, sesion, usuario } from "@/db/schema";
import { revocarDispositivos } from "../auth/dispositivo";
import { hashPassword, generarPasswordTemporal } from "../auth/password";
import { cifrarSecretoTotp, generarSecretoTotp, uriTotp } from "../auth/totp";
import {
  auditar,
  auditarCtx,
  ErrorNoEncontrado,
  ErrorValidacion,
  exigir,
  type Contexto,
} from "../contexto";
import type { Rol } from "../permisos";
import { validar } from "./pacientes";

// ---------------------------------------------------------------------------
// Usuarios
// ---------------------------------------------------------------------------

export const usuarioEsquema = z
  .object({
    usuario: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9._-]{3,40}$/, "3 a 40 caracteres: letras, números, punto, guion"),
    nombre: z.string().trim().min(3, "Nombre obligatorio").max(120),
    roles: z.array(z.enum(["PROFESIONAL", "ASISTENTE", "ADMIN"])).min(1, "Elige al menos un rol"),
    colegiatura: z
      .string()
      .trim()
      .max(20)
      .transform((v) => v || null)
      .nullish(),
    colegio: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2,6}$/, "Siglas del colegio: 2 a 6 letras (ej.: CMP)")
      .optional()
      .default("CMP"),
    rne: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[0-9A-Z]{0,20}$/, "RNE: solo letras y números")
      .transform((v) => v || null)
      .nullish(),
    especialidad: z
      .string()
      .trim()
      .max(80)
      .transform((v) => v || null)
      .nullish(),
    email: z
      .union([z.literal(""), z.email("Correo no válido")])
      .transform((v) => v || null)
      .nullish(),
  })
  .superRefine((u, c) => {
    if (u.roles.includes("PROFESIONAL") && !u.colegiatura) {
      c.addIssue({
        code: "custom",
        path: ["colegiatura"],
        message: "La colegiatura es obligatoria para un profesional",
      });
    }
  });

export interface CredencialesIniciales {
  usuarioId: string;
  usuario: string;
  passwordTemporal: string;
  /** otpauth:// para la app de autenticación. Se muestra una sola vez. */
  uriTotp: string;
  secretoTotp: string;
}

/** Crea un usuario con contraseña temporal y TOTP. Sin auditoría de contexto (uso por CLI). */
export async function crearUsuarioBase(
  db: Db,
  entrada: unknown,
  opciones: {
    creadorId?: string | null;
    origen?: string | null;
    ficticio?: boolean;
    password?: string;
  } = {},
): Promise<CredencialesIniciales> {
  const u = validar(usuarioEsquema, entrada);
  const [existe] = await db
    .select({ id: usuario.id })
    .from(usuario)
    .where(sql`lower(${usuario.usuario}) = ${u.usuario}`);
  if (existe) throw new ErrorValidacion("Ese usuario ya existe.", { usuario: "Ya existe" });
  const passwordTemporal = opciones.password ?? generarPasswordTemporal();
  const secretoTotp = generarSecretoTotp();
  const id = crypto.randomUUID();
  await db.insert(usuario).values({
    id,
    usuario: u.usuario,
    nombre: u.nombre,
    roles: u.roles,
    colegiatura: u.colegiatura ?? null,
    colegio: u.colegio,
    rne: u.rne ?? null,
    especialidad: u.especialidad ?? null,
    email: u.email ?? null,
    passwordHash: await hashPassword(passwordTemporal),
    debeCambiarPassword: !opciones.password,
    totpSecretoCifrado: cifrarSecretoTotp(id, secretoTotp),
    ficticio: opciones.ficticio ?? false,
  });
  await auditar(db, opciones.creadorId ?? null, opciones.origen ?? null, {
    accion: "USUARIO_CREAR",
    entidad: "usuario",
    entidadId: id,
    detalle: { usuario: u.usuario, roles: u.roles },
  });
  return {
    usuarioId: id,
    usuario: u.usuario,
    passwordTemporal,
    uriTotp: uriTotp(u.usuario, secretoTotp),
    secretoTotp,
  };
}

export async function crearUsuario(
  ctx: Contexto,
  entrada: unknown,
): Promise<CredencialesIniciales> {
  await exigir(ctx, "usuarios.gestionar", { accion: "USUARIO_CREAR" });
  return crearUsuarioBase(ctx.db, entrada, { creadorId: ctx.usuario.id, origen: ctx.origen });
}

export async function listarUsuarios(ctx: Contexto) {
  await exigir(ctx, "usuarios.gestionar");
  return ctx.db
    .select({
      id: usuario.id,
      usuario: usuario.usuario,
      nombre: usuario.nombre,
      roles: usuario.roles,
      colegiatura: usuario.colegiatura,
      colegio: usuario.colegio,
      rne: usuario.rne,
      especialidad: usuario.especialidad,
      email: usuario.email,
      activo: usuario.activo,
      bloqueadoHasta: usuario.bloqueadoHasta,
      debeCambiarPassword: usuario.debeCambiarPassword,
    })
    .from(usuario)
    .orderBy(usuario.nombre);
}

async function quedariaSinAdmin(db: Db, excluirId: string): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(usuario)
    .where(
      and(
        eq(usuario.activo, true),
        ne(usuario.id, excluirId),
        sql`'ADMIN' = ANY(${usuario.roles})`,
      ),
    );
  return (r?.n ?? 0) === 0;
}

/** Nueva contraseña temporal y nuevo TOTP; cierra las sesiones abiertas. */
export async function restablecerAcceso(ctx: Contexto, id: string): Promise<CredencialesIniciales> {
  await exigir(ctx, "usuarios.gestionar", {
    accion: "USUARIO_RESTABLECER",
    entidad: "usuario",
    entidadId: id,
  });
  const [u] = await ctx.db.select().from(usuario).where(eq(usuario.id, id)).limit(1);
  if (!u) throw new ErrorNoEncontrado("Usuario");
  const passwordTemporal = generarPasswordTemporal();
  const secretoTotp = generarSecretoTotp();
  await ctx.db
    .update(usuario)
    .set({
      passwordHash: await hashPassword(passwordTemporal),
      debeCambiarPassword: true,
      totpSecretoCifrado: cifrarSecretoTotp(id, secretoTotp),
      totpUltimoEpoch: null,
      intentosFallidos: 0,
      bloqueadoHasta: null,
      actualizadoEn: sql`now()`,
    })
    .where(eq(usuario.id, id));
  await ctx.db.delete(sesion).where(eq(sesion.usuarioId, id));
  await revocarDispositivos(ctx.db, id, "restablecer_acceso", ctx.origen);
  await auditarCtx(ctx, { accion: "USUARIO_RESTABLECER", entidad: "usuario", entidadId: id });
  return {
    usuarioId: id,
    usuario: u.usuario,
    passwordTemporal,
    uriTotp: uriTotp(u.usuario, secretoTotp),
    secretoTotp,
  };
}

export async function cambiarActivoUsuario(
  ctx: Contexto,
  id: string,
  activo: boolean,
  motivo: string,
) {
  await exigir(ctx, "usuarios.gestionar", {
    accion: "USUARIO_ACTIVO",
    entidad: "usuario",
    entidadId: id,
  });
  if (id === ctx.usuario.id && !activo)
    throw new ErrorValidacion("No puedes desactivar tu propio usuario.");
  if (!activo && (await quedariaSinAdmin(ctx.db, id))) {
    const [u] = await ctx.db
      .select({ roles: usuario.roles })
      .from(usuario)
      .where(eq(usuario.id, id));
    if (u?.roles.includes("ADMIN"))
      throw new ErrorValidacion("Debe quedar al menos un administrador activo.");
  }
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(usuario)
    .set({ activo, actualizadoEn: sql`now()` })
    .where(eq(usuario.id, id));
  if (!activo) {
    await ctx.db.delete(sesion).where(eq(sesion.usuarioId, id));
    await revocarDispositivos(ctx.db, id, "usuario_desactivado", ctx.origen);
  }
  await auditarCtx(ctx, {
    accion: activo ? "USUARIO_ACTIVAR" : "USUARIO_DESACTIVAR",
    entidad: "usuario",
    entidadId: id,
    detalle: { motivo: motivo.trim().slice(0, 300) },
  });
}

export async function actualizarUsuario(ctx: Contexto, id: string, entrada: unknown) {
  await exigir(ctx, "usuarios.gestionar", {
    accion: "USUARIO_EDITAR",
    entidad: "usuario",
    entidadId: id,
  });
  const [actual] = await ctx.db.select().from(usuario).where(eq(usuario.id, id)).limit(1);
  if (!actual) throw new ErrorNoEncontrado("Usuario");
  // El nombre de usuario no se cambia: se valida el resto con el actual.
  const u = validar(usuarioEsquema, { ...(entrada as object), usuario: actual.usuario });
  if (
    actual.roles.includes("ADMIN") &&
    !u.roles.includes("ADMIN") &&
    (await quedariaSinAdmin(ctx.db, id))
  ) {
    throw new ErrorValidacion("Debe quedar al menos un administrador activo.");
  }
  await ctx.db
    .update(usuario)
    .set({
      nombre: u.nombre,
      roles: u.roles as Rol[],
      colegiatura: u.colegiatura ?? null,
      colegio: u.colegio,
      rne: u.rne ?? null,
      especialidad: u.especialidad ?? null,
      email: u.email ?? null,
      actualizadoEn: sql`now()`,
    })
    .where(eq(usuario.id, id));
  await auditarCtx(ctx, {
    accion: "USUARIO_EDITAR",
    entidad: "usuario",
    entidadId: id,
    detalle: {
      roles: u.roles,
      campos: ["nombre", "roles", "colegiatura", "colegio", "rne", "especialidad", "email"],
    },
  });
}

// ---------------------------------------------------------------------------
// Auditoría
// ---------------------------------------------------------------------------

export interface FiltroAuditoria {
  pacienteId?: string;
  usuarioId?: string;
  accion?: string;
  desde?: string;
  hasta?: string;
  pagina?: number;
}

export async function consultarAuditoria(ctx: Contexto, f: FiltroAuditoria = {}) {
  await exigir(ctx, "auditoria.leer", { accion: "AUDITORIA_LEER" });
  const condiciones: SQL[] = [];
  if (f.pacienteId) condiciones.push(eq(auditoria.pacienteId, f.pacienteId));
  if (f.usuarioId) condiciones.push(eq(auditoria.usuarioId, f.usuarioId));
  if (f.accion) condiciones.push(eq(auditoria.accion, f.accion));
  if (f.desde) condiciones.push(gte(auditoria.fecha, new Date(`${f.desde}T00:00:00-05:00`)));
  if (f.hasta) condiciones.push(lte(auditoria.fecha, new Date(`${f.hasta}T23:59:59-05:00`)));
  const pagina = Math.max(1, f.pagina ?? 1);
  const filas = await ctx.db
    .select({ a: auditoria, usuario: usuario.nombre })
    .from(auditoria)
    .leftJoin(usuario, eq(usuario.id, auditoria.usuarioId))
    .where(condiciones.length ? and(...condiciones) : undefined)
    .orderBy(desc(auditoria.secuencia))
    .limit(50)
    .offset((pagina - 1) * 50);
  await auditarCtx(ctx, {
    accion: "AUDITORIA_LEER",
    detalle: { filtros: Object.keys(f).filter((k) => k !== "pagina") },
  });
  return filas;
}

export async function verificarAuditoria(ctx: Contexto) {
  await exigir(ctx, "auditoria.leer", { accion: "AUDITORIA_VERIFICAR" });
  const [r] = await ctx.db.execute<{ total: number; primera_alterada: number | null }>(
    sql`SELECT total::int, primera_alterada::int FROM auditoria_verificar()`,
  );
  await auditarCtx(ctx, {
    accion: "AUDITORIA_VERIFICAR",
    resultado: r?.primera_alterada ? "ERROR" : "OK",
    detalle: { total: r?.total, primeraAlterada: r?.primera_alterada },
  });
  return { total: r?.total ?? 0, primeraAlterada: r?.primera_alterada ?? null };
}

// ---------------------------------------------------------------------------
// Incidentes de seguridad
// ---------------------------------------------------------------------------

const fechaHora = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Fecha y hora no válidas")
  .transform((v) => new Date(`${v}:00-05:00`));
const textoLargo = z
  .string()
  .trim()
  .max(5000)
  .transform((v) => v || null)
  .nullish();

export const incidenteEsquema = z.object({
  titulo: z.string().trim().min(5, "Título obligatorio").max(200),
  descripcion: z.string().trim().min(10, "Describe el incidente").max(5000),
  fechaDeteccion: fechaHora,
  fechaIncidente: z
    .union([z.literal(""), fechaHora])
    .transform((v) => (v === "" ? null : v))
    .nullish(),
  datosAfectados: textoLargo,
  pacientesAfectados: z
    .union([z.literal(""), z.coerce.number().int().min(0)])
    .transform((v) => (v === "" ? null : v))
    .nullish(),
  medidas: textoLargo,
  notificaciones: textoLargo,
  estado: z.enum(["ABIERTO", "EN_CURSO", "CERRADO"]).default("ABIERTO"),
});

export async function listarIncidentes(ctx: Contexto) {
  await exigir(ctx, "incidentes.gestionar");
  return ctx.db.select().from(incidente).orderBy(desc(incidente.fechaDeteccion));
}

export async function obtenerIncidente(ctx: Contexto, id: string) {
  await exigir(ctx, "incidentes.gestionar");
  const [i] = await ctx.db.select().from(incidente).where(eq(incidente.id, id)).limit(1);
  if (!i) throw new ErrorNoEncontrado("Incidente");
  return i;
}

export async function guardarIncidente(
  ctx: Contexto,
  id: string | null,
  entrada: unknown,
): Promise<string> {
  await exigir(ctx, "incidentes.gestionar", { accion: "INCIDENTE_GUARDAR" });
  const i = validar(incidenteEsquema, entrada);
  const valores = {
    titulo: i.titulo,
    descripcion: i.descripcion,
    fechaDeteccion: i.fechaDeteccion,
    fechaIncidente: i.fechaIncidente ?? null,
    datosAfectados: i.datosAfectados ?? null,
    pacientesAfectados: i.pacientesAfectados ?? null,
    medidas: i.medidas ?? null,
    notificaciones: i.notificaciones ?? null,
    estado: i.estado,
  };
  let resultado = id;
  if (id) {
    await ctx.db
      .update(incidente)
      .set({ ...valores, actualizadoEn: sql`now()` })
      .where(eq(incidente.id, id));
  } else {
    const [f] = await ctx.db
      .insert(incidente)
      .values({ ...valores, registradoPor: ctx.usuario.id })
      .returning({ id: incidente.id });
    resultado = f!.id;
  }
  await auditarCtx(ctx, {
    accion: id ? "INCIDENTE_EDITAR" : "INCIDENTE_CREAR",
    entidad: "incidente",
    entidadId: resultado!,
    detalle: { estado: i.estado },
  });
  return resultado!;
}

// ---------------------------------------------------------------------------
// Configuración del consultorio
// ---------------------------------------------------------------------------

export const configuracionEsquema = z.object({
  nombreConsultorio: z.string().trim().min(3).max(200),
  direccion: z
    .string()
    .trim()
    .max(300)
    .transform((v) => v || null)
    .nullish(),
  telefono: z
    .string()
    .trim()
    .max(30)
    .transform((v) => v || null)
    .nullish(),
  email: z
    .union([z.literal(""), z.email()])
    .transform((v) => v || null)
    .nullish(),
  ruc: z
    .union([z.literal(""), z.string().regex(/^(10|15|17|20)\d{9}$/, "RUC de 11 dígitos")])
    .transform((v) => v || null)
    .nullish(),
  comprobanteTipoDefecto: z.enum([
    "RECIBO_HONORARIOS_ELECTRONICO",
    "BOLETA_ELECTRONICA",
    "FACTURA_ELECTRONICA",
    "NINGUNO",
  ]),
  prefijoNhc: z
    .string()
    .trim()
    .max(10)
    .regex(/^[A-Za-z0-9-]*$/, "Solo letras, números y guion"),
  retencionAnios: z.coerce.number().int().min(20, "Mínimo 20 años"),
  asistenteVeClinico: z.boolean(),
  duracionCitaMinutos: z.coerce.number().int().min(5, "Mínimo 5").max(240, "Máximo 240"),
  agendaHoraInicio: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora no válida"),
  agendaHoraFin: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora no válida"),
  recordatoriosActivos: z.boolean(),
  recordatorioHorasAntes: z.coerce.number().int().min(1, "Mínimo 1").max(168, "Máximo 168"),
});

export async function obtenerConfiguracion(db: Db) {
  const [c] = await db.select().from(configuracion).limit(1);
  return c ?? null;
}

export async function guardarConfiguracion(ctx: Contexto, entrada: unknown) {
  await exigir(ctx, "config.gestionar", { accion: "CONFIG_EDITAR" });
  const c = validar(configuracionEsquema, entrada);
  const actual = await obtenerConfiguracion(ctx.db);
  if (actual) {
    await ctx.db
      .update(configuracion)
      .set({ ...c, actualizadoEn: sql`now()` })
      .where(eq(configuracion.id, 1));
  } else {
    await ctx.db.insert(configuracion).values({ id: 1, ...c });
  }
  const cambios = actual
    ? Object.keys(c).filter(
        (k) => (actual as Record<string, unknown>)[k] !== (c as Record<string, unknown>)[k],
      )
    : Object.keys(c);
  await auditarCtx(ctx, {
    accion: "CONFIG_EDITAR",
    entidad: "configuracion",
    entidadId: "1",
    detalle: { campos: cambios },
  });
}
