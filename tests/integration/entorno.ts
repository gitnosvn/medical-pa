import { existsSync } from "node:fs";
import postgres from "postgres";
import { createDb, type Db } from "@/db/client";
import { fijarPasswordApp, runMigrations } from "@/db/migrar";
import { sembrar } from "@/db/semilla";
import type { Contexto } from "@/server/contexto";
import { crearUsuarioBase, type CredencialesIniciales } from "@/server/datos/administracion";
import { permisosDe, type Rol } from "@/server/permisos";

if (!process.env.DATABASE_URL_TEST_ADMIN && existsSync(".env")) process.loadEnvFile(".env");

export const URL_ADMIN = process.env.DATABASE_URL_TEST_ADMIN ?? "";
export const URL_APP = process.env.DATABASE_URL_TEST ?? "";
if (!URL_ADMIN || !URL_APP) {
  throw new Error("Faltan DATABASE_URL_TEST(_ADMIN): arranca el entorno con `npm run dev:up`.");
}
for (const u of [URL_ADMIN, URL_APP]) {
  if (!new URL(u).pathname.endsWith("_test")) {
    throw new Error(
      "Por seguridad, las pruebas solo corren sobre una base cuyo nombre termina en _test.",
    );
  }
}
// Adjuntos de prueba en su propio bucket.
process.env.S3_BUCKET = process.env.S3_BUCKET_TEST ?? "adjuntos-test";

export interface Entorno {
  admin: Db;
  app: Db;
  usuarios: Record<
    "profesional" | "asistente" | "admin",
    CredencialesIniciales & { roles: Rol[]; colegiatura: string | null; nombre: string }
  >;
  ctx: (
    quien: "profesional" | "asistente" | "admin",
    opciones?: { asistenteVeClinico?: boolean },
  ) => Contexto;
  cerrar: () => Promise<void>;
}

/** Recrea la base de pruebas, migra, siembra datos ficticios y crea tres usuarios. */
export async function prepararEntorno(): Promise<Entorno> {
  const u = new URL(URL_ADMIN);
  const nombre = u.pathname.slice(1);
  u.pathname = "/postgres";
  const raiz = postgres(u.toString(), { max: 1, onnotice: () => {} });
  await raiz.unsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`);
  await raiz.unsafe(`CREATE DATABASE "${nombre}"`);
  await raiz.end();
  await runMigrations(URL_ADMIN);
  await fijarPasswordApp(URL_ADMIN, process.env.APP_DB_PASSWORD ?? "");

  const admin = createDb(URL_ADMIN, { max: 2 });
  const app = createDb(URL_APP, { max: 4 });
  await sembrar(admin);

  const definiciones = {
    profesional: {
      usuario: "dra.prueba",
      nombre: "Dra. Prueba Ficticia",
      roles: ["PROFESIONAL"] as Rol[],
      colegiatura: "000001",
    },
    asistente: {
      usuario: "asis.prueba",
      nombre: "Asistente Ficticio",
      roles: ["ASISTENTE"] as Rol[],
      colegiatura: null,
    },
    admin: {
      usuario: "admin.prueba",
      nombre: "Admin Ficticio",
      roles: ["ADMIN"] as Rol[],
      colegiatura: null,
    },
  };
  const usuarios = {} as Entorno["usuarios"];
  for (const [clave, d] of Object.entries(definiciones) as [
    keyof typeof definiciones,
    (typeof definiciones)["profesional"],
  ][]) {
    const c = await crearUsuarioBase(
      admin,
      { ...d, colegiatura: d.colegiatura ?? "", especialidad: "", email: "" },
      { ficticio: true },
    );
    usuarios[clave] = { ...c, roles: d.roles, colegiatura: d.colegiatura, nombre: d.nombre };
  }

  const ctx: Entorno["ctx"] = (quien, opciones = {}) => {
    const x = usuarios[quien];
    return {
      db: app,
      usuario: {
        id: x.usuarioId,
        nombre: x.nombre,
        usuario: x.usuario,
        roles: x.roles,
        colegiatura: x.colegiatura,
      },
      permisos: permisosDe(x.roles, opciones),
      origen: "127.0.0.1",
    };
  };

  return {
    admin,
    app,
    usuarios,
    ctx,
    cerrar: async () => {
      await admin.$client.end();
      await app.$client.end();
    },
  };
}

/** Identificador del paciente ficticio por NHC. */
export async function idPaciente(db: Db, nhc: string): Promise<string> {
  const [r] = await db.$client<{ id: string }[]>`SELECT id FROM paciente WHERE nhc = ${nhc}`;
  if (!r) throw new Error(`Paciente ${nhc} no encontrado`);
  return r.id;
}

/** Últimos eventos de auditoría (para comprobar que se registran). */
export async function ultimosEventos(db: Db, n = 5) {
  return db.$client<
    {
      accion: string;
      resultado: string;
      usuario_id: string | null;
      paciente_id: string | null;
      detalle: unknown;
    }[]
  >`
    SELECT accion, resultado, usuario_id, paciente_id, detalle FROM auditoria ORDER BY secuencia DESC LIMIT ${n}`;
}

/** Mensaje completo de un error de base de datos (Drizzle lo envuelve en `cause`). */
export async function errorBd(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "SIN ERROR";
  } catch (e) {
    const causa = (e as { cause?: { message?: string } }).cause?.message ?? "";
    return `${(e as Error).message} | ${causa}`;
  }
}
