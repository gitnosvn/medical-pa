import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${PORT}`;

/**
 * Perfiles responsive obligatorios (criterio de terminación de cada función):
 *   iPhone 375 px (WebKit) · iPad vertical 768 px (WebKit)
 *   iPad horizontal 1024 px (WebKit) · Computadora 1280 px (Chromium)
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    locale: "es-PE",
    timezoneId: "America/Lima",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "iphone",
      use: { ...devices["iPhone 13 Mini"], viewport: { width: 375, height: 812 } },
    },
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
  ],
  webServer: {
    // Se prueba la compilación de producción, no el servidor de desarrollo.
    command: process.env.E2E_SKIP_BUILD
      ? `npx next start -p ${PORT} -H 127.0.0.1`
      : `npm run build && npx next start -p ${PORT} -H 127.0.0.1`,
    url: `${baseURL}/hoy`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    // Valores de prueba no secretos: las vistas de Fase 0 no tocan la base de datos.
    env: {
      APP_URL: baseURL,
      APP_DEMO_MODE: "true",
      DATABASE_URL: "postgres://e2e:e2e@127.0.0.1:1/e2e",
      S3_ENDPOINT: "http://127.0.0.1:9000",
      S3_REGION: "us-east-1",
      S3_BUCKET: "adjuntos",
      S3_ACCESS_KEY: "e2e-acceso",
      S3_SECRET_KEY: "e2e-secreto-no-real",
      SESSION_SECRET: "e2e-secreto-de-sesion-solo-para-pruebas-0000",
      DATA_ENCRYPTION_KEY: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    },
  },
});
