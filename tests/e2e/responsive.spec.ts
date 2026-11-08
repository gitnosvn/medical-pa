import { expect, test } from "@playwright/test";
import { estado } from "./datos";
import {
  abrir,
  controlesTactiles,
  esMovil,
  RUTAS_ADMIN,
  rutasProfesional,
  sinDesplazamientoHorizontal,
} from "./utils";

test.describe("pantallas de la profesional", () => {
  test.use({ storageState: estado("profesional") });

  test("sin desplazamiento horizontal y controles ≥ 44 px en todas las pantallas", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    for (const ruta of rutasProfesional()) {
      await test.step(ruta, async () => {
        await abrir(page, ruta);
        await expect(page.locator("main h1")).toBeVisible();
        await sinDesplazamientoHorizontal(page);
        await controlesTactiles(page);
      });
    }
  });

  test("navegación adecuada al ancho", async ({ page }) => {
    await abrir(page, "/hoy");
    const inferior = page.getByTestId("nav-inferior");
    const lateral = page.locator("aside nav[aria-label='Principal']");
    if (esMovil(page)) {
      await expect(inferior).toBeVisible();
      await expect(lateral).toBeHidden();
      const caja = await inferior.boundingBox();
      expect(Math.round(caja!.y + caja!.height)).toBe(page.viewportSize()!.height);
    } else {
      await expect(lateral).toBeVisible();
      await expect(inferior).toBeHidden();
    }
  });

  test("las tablas se muestran como tarjetas en iPhone", async ({ page }) => {
    await abrir(page, "/pacientes");
    const tarjetas = page.getByRole("list", { name: "Lista de pacientes" });
    const tabla = page.getByRole("table", { name: "Lista de pacientes" });
    if ((page.viewportSize()?.width ?? 0) < 768) {
      await expect(tarjetas).toBeVisible();
      await expect(tabla).toBeHidden();
    } else {
      await expect(tabla).toBeVisible();
      await expect(tarjetas).toBeHidden();
    }
  });

  test("las alergias siguen visibles al desplazarse por la ficha y la atención", async ({
    page,
  }) => {
    const { datos } = await import("./datos");
    const d = datos();
    for (const ruta of [
      `/pacientes/${d.pacientes.adulto}`,
      `/atenciones/${d.atenciones.firmada}`,
    ]) {
      await abrir(page, ruta);
      const alertas = page.getByTestId("alertas-paciente");
      await expect(alertas).toContainText("Penicilina");
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(alertas).toBeInViewport();
    }
  });

  test("antecedentes visibles junto a la atención en tableta horizontal y computadora", async ({
    page,
  }) => {
    const { datos } = await import("./datos");
    await abrir(page, `/atenciones/${datos().atenciones.firmada}`);
    const panel = page.getByRole("complementary", { name: "Antecedentes del paciente" });
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      await expect(panel).toBeVisible();
      await expect(panel).toContainText("Asma bronquial");
    } else {
      await expect(panel).toBeHidden();
      await page.getByText(/^Antecedentes \(\d+\)$/).click();
      await expect(
        page.locator("details").getByText(/Asma bronquial en la infancia/),
      ).toBeVisible();
    }
  });

  test("teclados virtuales adecuados en el registro de pacientes", async ({ page }) => {
    await abrir(page, "/pacientes/nuevo");
    await expect(page.getByLabel("Número de documento")).toHaveAttribute("inputmode", "numeric");
    await expect(page.getByLabel("Teléfono", { exact: true })).toHaveAttribute("type", "tel");
    await expect(page.getByLabel("Correo")).toHaveAttribute("type", "email");
  });

  test("teclado decimal en signos vitales y carga desde cámara", async ({ page }) => {
    const { datos } = await import("./datos");
    await abrir(page, `/atenciones/${datos().atenciones.borrador}`);
    await expect(page.getByLabel("Peso (kg)")).toHaveAttribute("inputmode", "decimal");
    const camara = page.locator("input[data-carga='camara']");
    await expect(camara).toHaveAttribute("capture", "environment");
    await expect(camara).toHaveAttribute("accept", "image/*");
  });

  test("la navegación inferior se oculta con el teclado virtual", async ({ page }) => {
    test.skip(!esMovil(page), "solo en anchos con navegación inferior");
    await abrir(page, "/pacientes/nuevo");
    await page.getByLabel("Nombres").focus();
    await expect(page.getByTestId("nav-inferior")).toBeHidden();
    await page.getByLabel("Nombres").blur();
    await expect(page.getByTestId("nav-inferior")).toBeVisible();
  });
});

test.describe("pantallas de administración", () => {
  test.use({ storageState: estado("admin") });

  test("sin desplazamiento horizontal y controles ≥ 44 px", async ({ page }) => {
    for (const ruta of RUTAS_ADMIN) {
      await test.step(ruta, async () => {
        await abrir(page, ruta);
        await expect(page.locator("main h1")).toBeVisible();
        await sinDesplazamientoHorizontal(page);
        await controlesTactiles(page);
      });
    }
  });
});

test.describe("pantallas de acceso", () => {
  test("inicio de sesión sin desplazamiento horizontal y con controles ≥ 44 px", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.locator("main h1")).toHaveText("Iniciar sesión");
    await sinDesplazamientoHorizontal(page);
    await controlesTactiles(page);
  });
});
