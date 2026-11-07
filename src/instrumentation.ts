/** Valida la configuración al arrancar el servidor: falla pronto si falta algo. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { env } = await import("./lib/env");
    env();
  }
}
