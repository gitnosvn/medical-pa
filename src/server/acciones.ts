import { unstable_rethrow } from "next/navigation";
import { ErrorNoEncontrado, ErrorPermiso, ErrorValidacion } from "./contexto";

export { formAObjeto } from "@/lib/formulario";

/** Estado que devuelven las acciones de servidor a los formularios. */
export interface EstadoAccion {
  ok?: boolean;
  error?: string;
  mensaje?: string;
  campos?: Record<string, string>;
  /** Valores enviados, para no perder lo escrito cuando hay errores. */
  valores?: Record<string, unknown>;
}

export const ESTADO_INICIAL: EstadoAccion = {};

/** Ejecuta una acción y traduce los errores conocidos a mensajes para el usuario. */
export async function ejecutar(
  fn: () => Promise<EstadoAccion | void>,
  valores?: Record<string, unknown>,
): Promise<EstadoAccion> {
  try {
    return (await fn()) ?? { ok: true };
  } catch (e) {
    unstable_rethrow(e); // redirect() y notFound() deben propagarse
    if (e instanceof ErrorValidacion) return { error: e.message, campos: e.campos, valores };
    if (e instanceof ErrorPermiso || e instanceof ErrorNoEncontrado)
      return { error: e.message, valores };
    console.error("Error en acción de servidor:", e);
    return { error: "Ocurrió un error inesperado. Inténtalo de nuevo.", valores };
  }
}

/**
 * Protección CSRF para rutas API que modifican datos: el origen de la petición
 * debe coincidir con el host (las acciones de servidor ya lo verifica Next.js).
 * Se suma a la cookie SameSite=Strict.
 */
export function origenValido(req: Request): boolean {
  const origen = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origen || !host) return false;
  try {
    return new URL(origen).host === host;
  } catch {
    return false;
  }
}
