import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { abrir, RUTAS } from "./utils";

for (const ruta of RUTAS) {
  test(`WCAG 2.2 AA sin infracciones en ${ruta}`, async ({ page }) => {
    await abrir(page, ruta);
    await expect(page.locator("main h1")).toBeVisible();
    const r = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    const resumen = r.violations.map(
      (v) => `${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
    expect(resumen).toEqual([]);
  });
}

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
