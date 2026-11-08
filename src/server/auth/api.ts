import { db } from "@/db/client";
import { ErrorNoEncontrado, ErrorPermiso, ErrorValidacion, type Contexto } from "../contexto";
import { origenValido } from "../acciones";
import { obtenerSesion, origenPeticion } from "./sesion-next";

const SIN_CACHE = { "Cache-Control": "private, no-store, max-age=0" };

export function json(datos: unknown, status = 200): Response {
  return Response.json(datos, { status, headers: SIN_CACHE });
}

/**
 * Envoltorio para rutas API: exige sesión completa, verifica el origen en
 * métodos que modifican y traduce errores a códigos HTTP.
 */
export async function conContexto(
  req: Request,
  fn: (ctx: Contexto) => Promise<Response>,
): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD" && !origenValido(req)) {
    return json({ error: "Origen no permitido" }, 403);
  }
  const s = await obtenerSesion();
  if (!s) return json({ error: "Sesión no válida" }, 401);
  if (s.debeCambiarPassword) return json({ error: "Debes cambiar tu contraseña" }, 403);
  const ctx: Contexto = {
    db: db(),
    usuario: {
      id: s.id,
      nombre: s.nombre,
      usuario: s.usuario,
      roles: s.roles,
      colegiatura: s.colegiatura,
    },
    permisos: s.permisos,
    origen: await origenPeticion(),
  };
  try {
    return await fn(ctx);
  } catch (e) {
    if (e instanceof ErrorPermiso) return json({ error: e.message }, 403);
    if (e instanceof ErrorNoEncontrado) return json({ error: e.message }, 404);
    if (e instanceof ErrorValidacion) return json({ error: e.message, campos: e.campos }, 422);
    console.error("Error en API:", e);
    return json({ error: "Error inesperado" }, 500);
  }
}
