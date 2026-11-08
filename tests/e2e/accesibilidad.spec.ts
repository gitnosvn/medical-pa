import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { estado } from "./datos";
import { abrir, RUTAS_ADMIN, rutasProfesional } from "./utils";

async function sinInfracciones(page: Page) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return r.violations.map(
    (v) => `${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
}

test.describe("WCAG 2.2 AA: profesional", () => {
  test.use({ storageState: estado("profesional") });

  test("todas las pantallas sin infracciones", async ({ page }) => {
    test.setTimeout(120_000);
    for (const ruta of rutasProfesional()) {
      await test.step(ruta, async () => {
        await abrir(page, ruta);
        await expect(page.locator("main h1")).toBeVisible();
        expect(await sinInfracciones(page), ruta).toEqual([]);
      });
    }
  });

  test("búsqueda global abierta sin infracciones", async ({ page }) => {
    await abrir(page, "/hoy");
    await page.getByTestId("abrir-busqueda").click();
    await page.getByRole("combobox").fill("huaman");
    await expect(page.getByRole("listbox", { name: "Resultados" })).toBeVisible();
    expect(await sinInfracciones(page)).toEqual([]);
  });

  test("el idioma de la página es es-PE", async ({ page }) => {
    await abrir(page, "/hoy");
    await expect(page.locator("html")).toHaveAttribute("lang", "es-PE");
  });

  test("enlace para saltar al contenido", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "WebKit no enfoca enlaces con Tab por defecto");
    await abrir(page, "/hoy");
    await page.keyboard.press("Tab");
    const salto = page.getByRole("link", { name: "Saltar al contenido" });
    await expect(salto).toBeFocused();
    await expect(salto).toBeVisible();
  });
});

test.describe("WCAG 2.2 AA: administración y acceso", () => {
  test.use({ storageState: estado("admin") });

  test("pantallas de administración sin infracciones", async ({ page }) => {
    for (const ruta of RUTAS_ADMIN) {
      await test.step(ruta, async () => {
        await abrir(page, ruta);
        await expect(page.locator("main h1")).toBeVisible();
        expect(await sinInfracciones(page), ruta).toEqual([]);
      });
    }
  });
});

test("inicio de sesión sin infracciones", async ({ page }) => {
  await page.goto("/login");
  expect(await sinInfracciones(page)).toEqual([]);
});
