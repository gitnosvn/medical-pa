import { expect, test, type Page } from "@playwright/test";
import { datos, estado } from "./datos";
import { abrir } from "./utils";

/** Paciente y número de comprobante propios de cada perfil (pruebas en paralelo). */
const PERFIL: Record<string, { busqueda: string; nombre: RegExp; comprobante: string }> = {
  iphone: { busqueda: "lucia chavez", nombre: /Lucía Chávez/, comprobante: "101" },
  "ipad-vertical": { busqueda: "mateo fernandez", nombre: /Mateo Fernández/, comprobante: "102" },
  "ipad-horizontal": { busqueda: "oscar mamani", nombre: /Óscar Mamani/, comprobante: "103" },
  computadora: { busqueda: "carmen rodriguez", nombre: /Carmen Rodríguez/, comprobante: "104" },
};

async function pulsar(page: Page, nombre: string | RegExp) {
  const b = page.getByRole("button", { name: nombre, exact: true }).first();
  await b.evaluate((x) => x.scrollIntoView({ block: "center" }));
  await b.click();
}

async function elegirPaciente(page: Page, busqueda: string, nombre: RegExp) {
  await page.getByRole("searchbox", { name: "Paciente" }).fill(busqueda);
  await page.getByRole("button", { name: nombre }).first().click();
  await expect(page.getByTestId("paciente-elegido")).toContainText(nombre);
}

test.describe("profesional", () => {
  test.use({ storageState: estado("profesional") });

  test("cobro con varias líneas, pago parcial, segundo pago, comprobante y saldo cero", async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    const p = PERFIL[info.project.name]!;
    await abrir(page, "/caja/cobros/nuevo");
    await elegirPaciente(page, p.busqueda, p.nombre);

    // Línea 1: Consulta (precio de la tarifa particular).
    const lineas = page.getByTestId("linea-cuenta");
    await expect(lineas.nth(0).getByLabel("Precio (S/)")).toHaveValue("80.00");
    await expect(lineas.nth(0).getByLabel("Precio (S/)")).toHaveAttribute("inputmode", "decimal");
    // Línea 2: Curación × 2 con descuento.
    await pulsar(page, "Agregar línea");
    await lineas.nth(1).getByLabel("Acto").selectOption({ label: "Curación" });
    await lineas.nth(1).getByLabel("Cant.").fill("2");
    await lineas.nth(1).getByLabel("Descuento").fill("10");
    await expect(page.getByTestId("total-cuenta")).toContainText("150.00");

    // Paga una parte con Yape/Plin.
    await page.getByLabel("Importe pagado (S/)").fill("100");
    await page.getByLabel("Medio de pago").selectOption("YAPE_PLIN");
    await pulsar(page, "Guardar cobro");
    await expect(page.getByText("Cobro registrado.")).toBeVisible();
    await expect(page.getByTestId("saldo-cobro")).toContainText("50.00");

    // Segundo pago: completa el saldo.
    await pulsar(page, "Registrar pago");
    await expect(page.getByTestId("saldo-cobro")).toContainText("0.00");
    await expect(page.locator("header").getByText("Pagado", { exact: true })).toBeVisible();

    // Comprobante emitido en SUNAT, vinculado al cobro.
    await page.getByLabel("Serie").fill("E001");
    await page.getByLabel("Número").fill(p.comprobante);
    await pulsar(page, "Vincular comprobante");
    await expect(page.getByRole("list", { name: "Comprobantes" })).toContainText(
      `E001-${p.comprobante}`,
    );

    // Constancia en PDF (no es comprobante).
    const id = page.url().split("/caja/cobros/")[1]!.split("?")[0]!;
    const r = await page.request.get(`/api/imprimir/cobro/${id}`);
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toBe("application/pdf");
  });

  test("pagar de más se rechaza con un mensaje claro", async ({ page }) => {
    await abrir(page, `/caja/cobros/${datos().fase3.cobro}`);
    const importe = page.getByLabel("Importe (S/)").first();
    await importe.fill("999");
    await pulsar(page, "Registrar pago");
    await expect(page.getByTestId("aviso-error")).toContainText("supera el saldo");
  });

  test("presupuesto: crear y aceptar genera un cobro con las mismas líneas", async ({
    page,
  }, info) => {
    const p = PERFIL[info.project.name]!;
    await abrir(page, "/caja/presupuestos/nuevo");
    await elegirPaciente(page, p.busqueda, p.nombre);
    await page
      .getByTestId("linea-cuenta")
      .nth(0)
      .getByLabel("Acto")
      .selectOption({ label: "Procedimiento menor" });
    await expect(page.getByTestId("total-cuenta")).toContainText("150.00");
    await pulsar(page, "Guardar presupuesto");
    await expect(page.getByText("Presupuesto registrado.")).toBeVisible();
    await pulsar(page, "Aceptar y generar cobro");
    await page
      .getByRole("dialog", { name: "Aceptar presupuesto" })
      .getByRole("button", { name: "Generar cobro" })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: /Cobro N\.°/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "Líneas del cobro" })).toContainText(
      "Procedimiento menor",
    );
    await expect(page.getByTestId("saldo-cobro")).toContainText("150.00");
  });

  test("reportes y exportación CSV", async ({ page }) => {
    await abrir(page, "/caja/reportes");
    await expect(page.getByTestId("resumen-periodo")).toContainText("Facturado");
    const r = await page.request.get("/api/reportes/ingresos");
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain("text/csv");
    expect(await r.text()).toContain("fecha;efectivo;tarjeta;yape_plin");
  });

  test("la cuenta del paciente muestra su saldo", async ({ page }) => {
    await abrir(page, `/pacientes/${datos().pacientes.adulto}?tab=cuenta`);
    await expect(page.getByTestId("saldo-paciente")).toContainText("Debe el paciente");
  });
});

test.describe("asistente", () => {
  test.use({ storageState: estado("asistente") });

  test("cobra pero no anula pagos ni ve reportes", async ({ page }) => {
    await abrir(page, "/caja");
    await expect(page.getByTestId("nuevo-cobro")).toBeVisible();
    await expect(page.getByRole("link", { name: "Reportes" })).toHaveCount(0);
    await abrir(page, `/caja/cobros/${datos().fase3.cobro}`);
    await expect(page.getByRole("button", { name: "Registrar pago" })).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Pagos" }).getByRole("button", { name: "Anular" }),
    ).toHaveCount(0);
    const r = await page.request.get("/api/reportes/ingresos");
    expect(r.status()).toBe(403);
  });
});
