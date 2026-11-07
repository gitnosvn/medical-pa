import { expect, test } from "@playwright/test";
import { abrir, controlesTactiles, esMovil, RUTAS, sinDesplazamientoHorizontal } from "./utils";

for (const ruta of RUTAS) {
  test.describe(`responsive ${ruta}`, () => {
    test("sin desplazamiento horizontal y controles ≥ 44 px", async ({ page }) => {
      await abrir(page, ruta);
      await expect(page.locator("main h1")).toBeVisible();
      await sinDesplazamientoHorizontal(page);
      await controlesTactiles(page);
    });

    test("navegación adecuada al ancho", async ({ page }) => {
      await abrir(page, ruta);
      const inferior = page.getByTestId("nav-inferior");
      const lateral = page.locator("aside nav[aria-label='Principal']");
      if (esMovil(page)) {
        await expect(inferior).toBeVisible();
        await expect(lateral).toBeHidden();
        // La navegación inferior queda pegada al borde inferior (alcance del pulgar).
        const caja = await inferior.boundingBox();
        const alto = page.viewportSize()!.height;
        expect(Math.round(caja!.y + caja!.height)).toBe(alto);
      } else {
        await expect(lateral).toBeVisible();
        await expect(inferior).toBeHidden();
      }
    });
  });
}

test("el contenido no queda tapado por la navegación inferior", async ({ page }) => {
  test.skip(!esMovil(page), "solo en anchos con navegación inferior");
  await abrir(page, "/ajustes/sistema-diseno");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const ultimo = page.locator("main section").last();
  const nav = await page.getByTestId("nav-inferior").boundingBox();
  const caja = await ultimo.boundingBox();
  expect(caja!.y + caja!.height).toBeLessThanOrEqual(nav!.y + 1);
});

test("las tablas se muestran como tarjetas en iPhone", async ({ page }) => {
  await abrir(page, "/ajustes/sistema-diseno");
  const tarjetas = page.getByRole("list", { name: "Pacientes de ejemplo" });
  const tabla = page.getByRole("table", { name: "Pacientes de ejemplo" });
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await expect(tarjetas).toBeVisible();
    await expect(tabla).toBeHidden();
  } else {
    await expect(tabla).toBeVisible();
    await expect(tarjetas).toBeHidden();
  }
});

test("teclados virtuales adecuados y carga desde cámara", async ({ page }) => {
  await abrir(page, "/ajustes/sistema-diseno");
  const form = page.getByRole("form", { name: "Formulario de ejemplo" });
  await expect(form.getByLabel("N.º de documento (DNI)")).toHaveAttribute("inputmode", "numeric");
  await expect(form.getByLabel("Teléfono")).toHaveAttribute("type", "tel");
  await expect(form.getByLabel("Correo")).toHaveAttribute("type", "email");
  await expect(form.getByLabel("Importe (S/)")).toHaveAttribute("inputmode", "decimal");
  const camara = page.locator("input[data-carga='camara']");
  await expect(camara).toHaveAttribute("capture", "environment");
  await expect(camara).toHaveAttribute("accept", "image/*");
  await expect(page.locator("input[data-carga='archivo']")).toHaveAttribute("multiple", "");
});

test("la navegación inferior se oculta con el teclado virtual", async ({ page }) => {
  test.skip(!esMovil(page), "solo en anchos con navegación inferior");
  await abrir(page, "/ajustes/sistema-diseno");
  await page.getByLabel("Nombres").focus();
  await expect(page.getByTestId("nav-inferior")).toBeHidden();
  await page.getByLabel("Nombres").blur();
  await expect(page.getByTestId("nav-inferior")).toBeVisible();
});

test("los avisos clínicos de alergia siempre son visibles", async ({ page }) => {
  await abrir(page, "/ajustes/sistema-diseno");
  await expect(page.getByRole("note", { name: "Alergias" })).toBeVisible();
});
