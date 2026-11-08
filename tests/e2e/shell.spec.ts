import { expect, test } from "@playwright/test";
import { estado } from "./datos";
import { abrir, esMovil } from "./utils";

test.use({ storageState: estado("profesional") });

test("la raíz redirige a Hoy", async ({ page }) => {
  await abrir(page, "/");
  await expect(page).toHaveURL(/\/hoy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
});

test("las cuatro áreas son navegables y marcan la activa", async ({ page }) => {
  await abrir(page, "/hoy");
  const nav = esMovil(page)
    ? page.getByTestId("nav-inferior")
    : page.locator("aside nav[aria-label='Principal']");
  for (const area of ["Agenda", "Pacientes", "Caja", "Hoy"]) {
    await nav.getByRole("link", { name: area }).click();
    await expect(page.getByRole("heading", { level: 1, name: area })).toBeVisible();
    await expect(nav.getByRole("link", { name: area })).toHaveAttribute("aria-current", "page");
  }
});

test("el menú secundario muestra el usuario y lleva a Ajustes", async ({ page }) => {
  await abrir(page, "/hoy");
  await page.getByRole("button", { name: "Más opciones" }).click();
  await expect(page.getByTestId("usuario-actual")).toHaveText("E2E profesional");
  await page.locator("#menu-secundario").getByRole("link", { name: "Ajustes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ajustes" })).toBeVisible();
});

test("la búsqueda global está en todas las pantallas y encuentra pacientes", async ({ page }) => {
  for (const ruta of ["/hoy", "/agenda", "/pacientes", "/caja", "/ajustes"]) {
    await abrir(page, ruta);
    await page.getByTestId("abrir-busqueda").click();
    const dlg = page.getByRole("dialog", { name: "Búsqueda global" });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole("combobox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dlg).toBeHidden();
  }
  await page.getByTestId("abrir-busqueda").click();
  await page.getByRole("combobox").fill("jose nanez");
  await expect(page.getByRole("option", { name: /José Luis Ñañez Ríos/ })).toBeVisible();
});

test("la búsqueda ocupa toda la pantalla en iPhone", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, "solo en iPhone");
  await abrir(page, "/hoy");
  await page.getByTestId("abrir-busqueda").click();
  const caja = await page.getByRole("dialog", { name: "Búsqueda global" }).boundingBox();
  expect(Math.round(caja!.width)).toBe(375);
});

test.describe("atajos de teclado (computadora)", () => {
  test.skip(({ isMobile }) => isMobile, "solo con teclado físico");

  test("Ctrl+K y / abren la búsqueda", async ({ page }) => {
    await abrir(page, "/hoy");
    await page.keyboard.press("Control+k");
    const dlg = page.getByRole("dialog", { name: "Búsqueda global" });
    await expect(dlg).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("main").click();
    await page.keyboard.press("/");
    await expect(dlg).toBeVisible();
  });

  test("g + letra navega entre áreas", async ({ page }) => {
    await abrir(page, "/hoy");
    await page.keyboard.press("g");
    await page.keyboard.press("p");
    await expect(page).toHaveURL(/\/pacientes$/);
    await expect(page.getByRole("heading", { level: 1, name: "Pacientes" })).toBeVisible();
    await page.keyboard.press("g");
    await page.keyboard.press("c");
    await expect(page).toHaveURL(/\/caja$/);
  });

  test("? muestra la ayuda de atajos", async ({ page }) => {
    await abrir(page, "/hoy");
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "Atajos de teclado" })).toBeVisible();
  });

  test("los atajos no interfieren al escribir", async ({ page }) => {
    await abrir(page, "/pacientes/nuevo");
    await page.getByLabel("Nombres").pressSequentially("gp");
    await expect(page).toHaveURL(/nuevo$/);
    await expect(page.getByLabel("Nombres")).toHaveValue("gp");
  });
});

test.describe("cabeceras de seguridad", () => {
  test("CSP con nonce, sin caché y protecciones básicas", async ({ request }) => {
    const r = await request.get("/hoy");
    expect(r.status()).toBe(200);
    const h = r.headers();
    expect(h["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+'/);
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["cache-control"]).toContain("no-store");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    // same-origin: nunca se envía la URL (con ids de pacientes) a otros sitios (DEC-039).
    expect(h["referrer-policy"]).toBe("same-origin");
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("las páginas indican no indexar", async ({ page }) => {
    await abrir(page, "/hoy");
    await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", /noindex/);
  });

  test("no hay errores de CSP en consola", async ({ page }) => {
    const errores: string[] = [];
    page.on("console", (m) => m.type() === "error" && errores.push(m.text()));
    await abrir(page, "/pacientes/nuevo");
    await expect(page.locator("main h1")).toBeVisible();
    expect(errores.filter((e) => /Content Security Policy|CSP/i.test(e))).toEqual([]);
  });
});
