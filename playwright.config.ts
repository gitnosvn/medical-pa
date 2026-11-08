import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env")) process.loadEnvFile(".env");

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${PORT}`;

/**
 * Perfiles responsive obligatorios (criterio de terminación de cada función):
 *   iPhone 375 px (WebKit) · iPad vertical 768 px (WebKit)
 *   iPad horizontal 1024 px (WebKit) · Computadora 1280 px (Chromium)
 * El proyecto "preparacion" recrea la base de pruebas, crea usuarios ficticios
 * e inicia sesión una vez por rol (estado guardado en tests/e2e/.auth/).
 */
const perfiles = [
  { name: "iphone", use: { ...devices["iPhone 13 Mini"], viewport: { width: 375, height: 812 } } },
  {
    name: "ipad-vertical",
    use: { ...devices["iPad Mini"], viewport: { width: 768, height: 1024 } },
  },
  {
    name: "ipad-horizontal",
    use: { ...devices["iPad Mini landscape"], viewport: { width: 1024, height: 768 } },
  },
  {
    name: "computadora",
    use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
  },
];

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    locale: "es-PE",
    timezoneId: "America/Lima",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "preparacion", testMatch: /preparacion\.setup\.ts/, use: devices["Desktop Chrome"] },
    ...perfiles.map((p) => ({ ...p, dependencies: ["preparacion"], testIgnore: /\.setup\.ts/ })),
  ],
  webServer: {
    // Se prueba la compilación de producción, no el servidor de desarrollo.
    command: process.env.E2E_SKIP_BUILD
      ? `npx next start -p ${PORT} -H 127.0.0.1`
      : `npm run build && npx next start -p ${PORT} -H 127.0.0.1`,
    url: `${baseURL}/login`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    env: {
      APP_URL: baseURL,
      APP_DEMO_MODE: "true",
      // Base de pruebas con el rol de la aplicación (privilegios mínimos).
      DATABASE_URL: process.env.DATABASE_URL_TEST ?? "",
      S3_BUCKET: process.env.S3_BUCKET_TEST ?? "adjuntos-test",
      SESSION_IDLE_MINUTES: "30",
    },
  },
});
