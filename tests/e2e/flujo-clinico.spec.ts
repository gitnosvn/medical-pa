import { expect, test, type Page } from "@playwright/test";
import { estado } from "./datos";
import { abrir } from "./utils";

test.use({ storageState: estado("profesional") });

/** Cada perfil trabaja con un paciente distinto para no interferir en paralelo. */
const PACIENTE: Record<string, { busqueda: string; nombre: RegExp }> = {
  iphone: { busqueda: "carmen rodriguez", nombre: /Carmen Rodríguez Ayala/ },
  "ipad-vertical": { busqueda: "zuniga", nombre: /Iñaki Zúñiga Loayza/ },
  "ipad-horizontal": { busqueda: "raul sanchez", nombre: /Raúl Sánchez Tello/ },
  computadora: { busqueda: "julian vasquez", nombre: /Julián Andrés Vásquez/ },
};

async function buscarYAbrir(page: Page, texto: string, nombre: RegExp) {
  await page.getByTestId("abrir-busqueda").click();
  await page.getByRole("combobox").fill(texto);
  await page.getByRole("option", { name: nombre }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: nombre })).toBeVisible();
}

test("ciclo de atención: buscar, abrir en menos de 10 s, registrar, diagnosticar, firmar y corregir", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const p = PACIENTE[info.project.name]!;
  await abrir(page, "/hoy");

  // 1. Encontrar al paciente y abrir una atención en menos de 10 segundos.
  const inicio = Date.now();
  await buscarYAbrir(page, p.busqueda, p.nombre);
  await expect(page.getByTestId("alertas-paciente")).toBeVisible();
  await page.getByTestId("nueva-atencion").click();
  await expect(page.getByLabel("Motivo de consulta")).toBeVisible();
  const segundos = (Date.now() - inicio) / 1000;
  test.info().annotations.push({
    type: "tiempo-busqueda-a-atencion",
    description: `${segundos.toFixed(1)} s`,
  });
  expect(segundos).toBeLessThan(10);

  // 2. Registrar con autoguardado en el servidor.
  await page.getByLabel("Motivo de consulta").fill("Tos seca y malestar general desde hace 3 días");
  await page.getByLabel("Tiempo de enfermedad").fill("3 días");
  await page.getByLabel("Examen físico").fill("Murmullo vesicular conservado, sin estertores");
  await page.getByLabel("Temperatura (°C)").fill("37.8");
  await page.getByLabel("Peso (kg)").fill("70");
  await page.getByLabel("Talla (cm)").fill("175");
  await expect(page.getByText("IMC (calculado): 22.9")).toBeVisible();
  await expect(page.getByTestId("estado-guardado")).toContainText("Guardado en el servidor", {
    timeout: 10_000,
  });

  // 3. El borrador sobrevive a una recarga (guardado en el servidor, no en el navegador).
  await page.reload();
  await expect(page.getByLabel("Motivo de consulta")).toHaveValue(
    "Tos seca y malestar general desde hace 3 días",
  );

  // 4. Firmar sin diagnóstico no es posible.
  await page.getByRole("button", { name: "Firmar", exact: true }).click();
  await page.getByRole("button", { name: "Firmar ahora" }).click();
  await expect(page.getByText("Registra al menos un diagnóstico CIE-10")).toBeVisible();

  // 5. Diagnóstico CIE-10 buscando sin tildes.
  await page.getByLabel("Buscar diagnóstico CIE-10").fill("infeccion aguda");
  await page.getByRole("button", { name: /J06\.9/ }).click();
  await expect(page.getByRole("list", { name: "Diagnósticos" })).toContainText("J06.9");

  // 6. Firmar.
  await page.getByRole("button", { name: "Firmar", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Firmar atención" })).toContainText(
    "no se puede modificar",
  );
  await page.getByRole("button", { name: "Firmar ahora" }).click();
  await expect(page.locator("header").getByText("Firmada", { exact: true })).toBeVisible();
  await expect(page.getByTestId("sello")).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.getByLabel("Motivo de consulta")).toHaveCount(0);

  // 7. Corrección con motivo: queda como versión 2.
  await page.getByRole("button", { name: "Registrar corrección" }).click();
  const correccion = page.getByRole("form", { name: "Corrección de la atención" });
  await correccion
    .getByLabel("Indicaciones al paciente")
    .fill("Hidratación abundante y reposo relativo");
  await correccion.getByLabel("Motivo de la corrección").fill("Faltó registrar las indicaciones");
  await correccion.getByRole("button", { name: "Firmar corrección" }).click();
  await expect(page.getByText(/Firmada · versión 2/)).toBeVisible();
  await expect(page.getByText("Hidratación abundante y reposo relativo").first()).toBeVisible();
  await page.getByText("Versión 1", { exact: true }).click();
  await expect(page.getByText("Firma original")).toBeVisible();

  // 8. La línea de tiempo del paciente muestra la atención corregida.
  await page.getByRole("link", { name: p.nombre }).click();
  await expect(page.getByRole("list", { name: "Línea de tiempo" })).toContainText("corregida ×1");
});

test("adjuntos: subir desde el selector, ver con enlace temporal y retirar con motivo", async ({
  page,
}, info) => {
  const { datos } = await import("./datos");
  await abrir(page, `/pacientes/${datos().pacientes.adulto}?tab=adjuntos`);
  const nombre = `Hemograma ${info.project.name}`;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  await page
    .locator("input[data-carga='archivo']")
    .setInputFiles({ name: "hemograma.png", mimeType: "image/png", buffer: png });
  await expect(page.getByText("Seleccionado: hemograma.png")).toBeVisible();
  await page.getByRole("textbox", { name: "Descripción" }).fill(nombre);
  // La emulación de WebKit para iPhone no entrega clics en los últimos ~44 px del
  // viewport (el elemento sí está bajo el punto). Se centra el botón; el caso real
  // se verifica en un iPhone físico (docs/prueba-manual-safari.md).
  const boton = page.getByRole("button", { name: "Subir", exact: true });
  await boton.evaluate((b) => b.scrollIntoView({ block: "center" }));
  await boton.click();
  await expect(page.getByText("Archivo subido.")).toBeVisible({ timeout: 15_000 });
  const fila = page.getByRole("listitem").filter({ hasText: nombre });
  await expect(fila).toBeVisible();

  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    fila.getByRole("button", { name: `Ver ${nombre}` }).click(),
  ]);
  const respuesta = await popup.waitForResponse((r) => r.url().includes("/api/adjuntos/"));
  expect(respuesta.status()).toBe(200);
  expect(respuesta.headers()["content-type"]).toBe("image/png");
  expect(respuesta.headers()["cache-control"]).toContain("no-store");
  await popup.close();

  await fila.getByRole("button", { name: "Retirar" }).click();
  const dlg = page.getByRole("dialog", { name: "Retirar adjunto" });
  await dlg.getByLabel(/Motivo/).fill("Subido por error en la prueba");
  await dlg.getByRole("button", { name: "Retirar adjunto" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: nombre })).toHaveCount(0);
});

test("un archivo que no es imagen ni PDF se rechaza aunque diga .pdf", async ({ page }) => {
  const { datos } = await import("./datos");
  await abrir(page, `/pacientes/${datos().pacientes.adulto}?tab=adjuntos`);
  await page.locator("input[data-carga='archivo']").setInputFiles({
    name: "falso.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("<script>alert(1)</script>"),
  });
  await page.getByRole("button", { name: "Subir", exact: true }).click();
  await expect(page.getByTestId("aviso-error")).toContainText("Tipo de archivo no admitido");
});

test("registro de antecedentes desde la ficha", async ({ page }, info) => {
  const { datos } = await import("./datos");
  await abrir(page, `/pacientes/${datos().pacientes.adulto}?tab=antecedentes`);
  const zona =
    (page.viewportSize()?.width ?? 0) >= 1024
      ? page.getByRole("complementary")
      : page.locator("main");
  if ((page.viewportSize()?.width ?? 0) >= 1024)
    await zona.getByText("Registrar antecedente").click();
  const descripcion = `Hipotiroidismo (${info.project.name})`;
  await zona.getByRole("combobox", { name: "Tipo" }).selectOption("PATOLOGICO");
  await zona.getByRole("textbox", { name: "Descripción" }).fill(descripcion);
  // Centrado: en la emulación de tableta los clics junto a la navegación inferior no llegan.
  const agregar = zona.getByRole("button", { name: "Agregar antecedente" });
  await agregar.evaluate((x) => x.scrollIntoView({ block: "center" }));
  await agregar.click();
  await expect(zona.getByText(descripcion).first()).toBeVisible();
});
