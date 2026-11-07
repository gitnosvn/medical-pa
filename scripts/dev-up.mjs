#!/usr/bin/env node
// Arranque desde cero con un comando: crea .env si falta, construye y levanta
// los servicios, y espera a que la aplicación esté sana detrás de Caddy.
import { execFileSync, spawnSync } from "node:child_process";

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: false });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

run(process.execPath, ["scripts/generar-env.mjs"]);
run("docker", ["compose", "up", "-d", "--build", "--remove-orphans"]);

const salud = (servicio) => {
  try {
    const id = execFileSync("docker", ["compose", "ps", "-a", "-q", servicio]).toString().trim();
    if (!id) return "ausente";
    const fmt =
      "{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}|{{.State.ExitCode}}";
    return execFileSync("docker", ["inspect", "-f", fmt, id]).toString().trim();
  } catch {
    return "desconocido";
  }
};

const limite = Date.now() + 5 * 60_000;
for (;;) {
  const init = salud("init");
  if (init.startsWith("exited") && !init.endsWith("|0")) {
    console.error("La tarea de inicialización falló. Revisa: docker compose logs init");
    process.exit(1);
  }
  const app = salud("app");
  const caddy = salud("caddy");
  if (app.startsWith("running|healthy") && caddy.startsWith("running")) break;
  if (Date.now() > limite) {
    console.error(`Tiempo agotado. init=${init} app=${app} caddy=${caddy}`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 2000));
}

const env = Object.fromEntries(
  (await import("node:fs"))
    .readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
console.log(
  `\nListo: ${env.APP_URL ?? "https://localhost:8443"} (certificado de la CA interna de Caddy)`,
);
