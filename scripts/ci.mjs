#!/usr/bin/env node
// CI local: tipos, lint, formato, pruebas unitarias, de integración (requiere
// el entorno Docker en marcha) y end-to-end en los cuatro perfiles responsive.
// Uso: npm run ci            (todo)
//      npm run ci -- --sin-bd (omite integración, p. ej. sin Docker)
import { spawnSync } from "node:child_process";

const sinBd = process.argv.includes("--sin-bd");
const npx = "npx";

const pasos = [
  ["Tipos", [npx, "tsc", "--noEmit"]],
  ["Lint", [npx, "eslint", ".", "--max-warnings=0"]],
  ["Formato", [npx, "prettier", "--check", "."]],
  ["Unitarias", [npx, "vitest", "run", "--project", "unit"]],
  ...(sinBd ? [] : [["Integración (BD)", [npx, "vitest", "run", "--project", "integration"]]]),
  ["Compilación", [npx, "next", "build"]],
  ["End-to-end", [npx, "playwright", "test"], { E2E_SKIP_BUILD: "1" }],
];

const resultados = [];
for (const [nombre, [cmd, ...args], env = {}] of pasos) {
  console.log(`\n▶ ${nombre}`);
  const inicio = Date.now();
  // Comandos fijos (sin entrada externa): se pasan como una cadena al shell,
  // necesario en Windows para resolver npx.cmd.
  const r = spawnSync([cmd, ...args].join(" "), {
    stdio: "inherit",
    shell: true,
    env: { ...process.env, ...env },
  });
  const ok = r.status === 0;
  resultados.push(`${ok ? "✔" : "✘"} ${nombre} (${((Date.now() - inicio) / 1000).toFixed(1)} s)`);
  if (!ok) {
    console.log(`\n${resultados.join("\n")}\n\nCI falló en: ${nombre}`);
    process.exit(1);
  }
}
console.log(`\n${resultados.join("\n")}\n\nCI completo: todo en verde.`);
if (sinBd) console.log("Aviso: se omitieron las pruebas de integración (--sin-bd).");
