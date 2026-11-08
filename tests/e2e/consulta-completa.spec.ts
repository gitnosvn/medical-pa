import { expect, test, type Page } from "@playwright/test";
import { hoyISO } from "@/lib/formato";
import { datos, estado } from "./datos";
import { abrir } from "./utils";

/** Cada perfil usa su propio paciente y su propia hora para no interferir en paralelo. */
const PERFIL: Record<
  string,
  { busqueda: string; nombre: RegExp; hora: string; horaAsistente: string }
> = {
  iphone: {
    busqueda: "ana lucia perez",
    nombre: /Ana Lucía Pérez/,
    hora: "07:00",
    horaAsistente: "13:00",
  },
  "ipad-vertical": {
    busqueda: "jose luis nanez",
    nombre: /José Luis Ñañez/,
    hora: "07:30",
    horaAsistente: "13:30",
  },
  "ipad-horizontal": {
    busqueda: "valeria quispe",
    nombre: /Valeria Quispe/,
    hora: "08:00",
    horaAsistente: "14:00",
  },
  computadora: {
    busqueda: "rosa elvira",
    nombre: /Rosa Elvira Gutiérrez/,
    hora: "08:30",
    horaAsistente: "14:30",
  },
};

async function buscarYAbrir(page: Page, texto: string, nombre: RegExp) {
  await page.getByTestId("abrir-busqueda").click();
  await page.getByRole("combobox").fill(texto);
  await page.getByRole("option", { name: nombre }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: nombre })).toBeVisible();
}

/** En la emulación de iPhone los clics en el borde inferior no llegan (ver flujo-clinico). */
async function pulsar(page: Page, nombre: string | RegExp, exacto = true) {
  const b = page.getByRole("button", { name: nombre, exact: exacto }).first();
  await b.evaluate((x) => x.scrollIntoView({ block: "center" }));
  await b.click();
}

async function esPdf(page: Page, ruta: string) {
  const r = await page.request.get(ruta);
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toBe("application/pdf");
  expect((await r.body()).subarray(0, 5).toString()).toBe("%PDF-");
}

test.describe("profesional", () => {
  test.use({ storageState: estado("profesional") });

  test("ciclo completo: cita → llegó → atender → receta → firma → cita atendida; PDF", async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const p = PERFIL[info.project.name]!;
    await abrir(page, "/hoy");

    // 1. Buscar al paciente y darle una cita para hoy.
    await buscarYAbrir(page, p.busqueda, p.nombre);
    await page.getByRole("link", { name: "Nueva cita" }).first().click();
    await expect(page.getByTestId("paciente-elegido")).toContainText(p.nombre);
    await page.getByLabel(/^Fecha/).fill(hoyISO());
    await page.getByLabel(/^Hora/).fill(p.hora);
    await page.getByLabel("Motivo (no se envía en recordatorios)").fill("Control e2e");
    await pulsar(page, "Guardar cita");
    await expect(page.getByText("Cita creada.")).toBeVisible();
    const citaUrl = page.url().split("?")[0]!;

    // 2. Llega el paciente y se le atiende.
    await pulsar(page, "Llegó");
    await expect(page.locator("header").getByText("Llegó", { exact: true })).toBeVisible();
    await pulsar(page, "Atender");
    await expect(page.getByLabel("Motivo de consulta")).toBeVisible();
    const atencionUrl = page.url();

    // 3. Registro clínico y diagnóstico.
    await page.getByLabel("Motivo de consulta").fill("Odinofagia de 2 días");
    await page.getByLabel("Buscar diagnóstico CIE-10").fill("faringitis");
    await page.getByRole("button", { name: /J02\.9/ }).click();
    await expect(page.getByRole("list", { name: "Diagnósticos" })).toContainText("J02.9");
    await expect(page.getByTestId("estado-guardado")).toContainText("Guardado en el servidor", {
      timeout: 10_000,
    });

    // 4. Sin conexión: el borrador queda cifrado en el dispositivo y se envía al reconectar.
    await page.context().setOffline(true);
    await page.getByLabel("Examen físico").fill("Faringe eritematosa (sin conexión)");
    await pulsar(page, "Guardar");
    await expect(page.getByTestId("estado-guardado")).toContainText("Sin conexión");
    await page.context().setOffline(false);
    await expect(page.getByTestId("estado-guardado")).toContainText("Guardado en el servidor", {
      timeout: 15_000,
    });
    await page.reload();
    await expect(page.getByLabel("Examen físico")).toHaveValue(
      "Faringe eritematosa (sin conexión)",
    );

    // 5. Receta desde la atención: buscar medicamento, completar y emitir.
    await pulsar(page, "Nueva receta");
    await expect(page.getByRole("heading", { level: 1, name: "Receta" })).toBeVisible();
    await page.getByLabel("Agregar medicamento").fill("paracetamol");
    await page.getByRole("button", { name: "Paracetamol 500 mg · Tableta", exact: true }).click();
    const linea = page.getByTestId("linea-receta");
    await linea.getByLabel(/^Dosis/).fill("1 tableta");
    await linea.getByLabel(/^Frecuencia/).fill("cada 8 horas");
    await linea.getByLabel(/^Duración/).fill("3 días");
    await page.getByTestId("emitir-receta").evaluate((x) => x.scrollIntoView({ block: "center" }));
    await page.getByTestId("emitir-receta").click();
    const dlg = page.getByRole("dialog", { name: "Emitir receta" });
    await dlg.getByRole("button", { name: "Emitir", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Receta N\.° \d{6}/ })).toBeVisible();
    await expect(page.locator("header").getByText("Emitida", { exact: true })).toBeVisible();
    const recetaId = page.url().split("/recetas/")[1]!.split("?")[0]!;
    await esPdf(page, `/api/imprimir/receta/${recetaId}`);

    // 6. Volver a la atención, firmar e imprimir.
    await page.goto(atencionUrl);
    await expect(page.getByRole("region", { name: /Recetas, estudios/ })).toContainText(
      /N\.° \d{6}/,
    );
    await expect(page.getByTestId("dar-proxima-cita")).toBeVisible();
    await pulsar(page, "Firmar");
    await page.getByRole("button", { name: "Firmar ahora" }).click();
    await expect(page.locator("header").getByText("Firmada", { exact: true })).toBeVisible();
    await esPdf(page, `/api/imprimir/atencion/${atencionUrl.split("/atenciones/")[1]}`);

    // 7. La cita quedó atendida.
    await page.goto(citaUrl);
    await expect(page.locator("header").getByText("Atendida", { exact: true })).toBeVisible();
  });

  test("receta con alergia: aviso y emisión solo con confirmación justificada", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await abrir(page, `/pacientes/${datos().pacientes.adulto}?tab=recetas`);
    await pulsar(page, "Nueva receta");
    await page.getByLabel("Agregar medicamento").fill("amoxicilina 500");
    await page.getByRole("button", { name: "Amoxicilina 500 mg · Cápsula", exact: true }).click();
    const linea = page.getByTestId("linea-receta");
    await linea.getByLabel(/^Dosis/).fill("1 cápsula");
    await linea.getByLabel(/^Frecuencia/).fill("cada 8 horas");
    await linea.getByLabel(/^Duración/).fill("7 días");
    await page.getByTestId("emitir-receta").evaluate((x) => x.scrollIntoView({ block: "center" }));
    await page.getByTestId("emitir-receta").click();
    const dlg = page.getByRole("dialog", { name: "Emitir receta" });
    await dlg.getByRole("button", { name: "Emitir", exact: true }).click();
    await expect(dlg.getByRole("alert")).toContainText("Penicilina");
    await dlg.getByLabel("Confirmo que quiero emitirla igualmente").check();
    await dlg.getByLabel(/^Justificación/).fill("Prueba e2e con datos ficticios");
    await dlg.getByRole("button", { name: "Emitir pese al aviso" }).click();
    await expect(page.locator("header").getByText("Emitida", { exact: true })).toBeVisible();
    await expect(page.getByText("Prueba e2e con datos ficticios")).toBeVisible();
  });

  test("documento: generar desde plantilla, revisar, emitir sellado e imprimir", async ({
    page,
  }) => {
    await abrir(page, `/documentos/nuevo?paciente=${datos().pacientes.adulto}`);
    await page.getByLabel("Documento").selectOption({ label: "Descanso médico (v1)" });
    await page.getByLabel("Días de descanso").fill("3");
    await page.getByLabel("Desde").fill("2026-11-09");
    await page.getByLabel("Hasta").fill("2026-11-11");
    await pulsar(page, "Generar texto");
    const texto = page.getByLabel(/^Texto del documento/);
    await expect(texto).toHaveValue(
      /descanso médico por 3 día\(s\), del 09\/11\/2026 al 11\/11\/2026/,
    );
    await pulsar(page, "Emitir documento");
    await expect(
      page.getByRole("heading", { level: 1, name: "Certificado de descanso médico" }),
    ).toBeVisible();
    await expect(page.getByTestId("cuerpo-documento")).toContainText("descanso médico por 3");
    const id = page.url().split("/documentos/")[1]!.split("?")[0]!;
    await esPdf(page, `/api/imprimir/documento/${id}`);
  });

  test("exportación de la historia en PDF", async ({ page }) => {
    await esPdf(page, `/api/imprimir/paciente/${datos().pacientes.adulto}`);
  });
});

test.describe("asistente", () => {
  test.use({ storageState: estado("asistente") });

  test("agenda una cita y la marca como llegada; no ve recetas ni puede atender", async ({
    page,
  }, info) => {
    const p = PERFIL[info.project.name]!;
    await abrir(page, "/agenda/nueva");
    await page.getByRole("searchbox", { name: "Paciente" }).fill(p.busqueda);
    await page.getByRole("button", { name: p.nombre }).first().click();
    await page.getByLabel(/^Hora/).fill(p.horaAsistente);
    await pulsar(page, "Guardar cita");
    await expect(page.getByText("Cita creada.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Atender" })).toHaveCount(0);
    await pulsar(page, "Llegó");
    await expect(page.locator("header").getByText("Llegó", { exact: true })).toBeVisible();

    await abrir(page, `/pacientes/${datos().pacientes.adulto}`);
    const pestanas = page.getByRole("navigation", { name: "Secciones de la ficha" });
    await expect(pestanas.getByRole("link", { name: "Citas" })).toBeVisible();
    await expect(pestanas.getByRole("link", { name: "Recetas" })).toHaveCount(0);
    const r = await page.request.get(`/api/imprimir/receta/${datos().fase2.recetaEmitida}`);
    expect(r.status()).toBe(403);
  });

  test("emite un justificante (solo plantillas administrativas)", async ({ page }) => {
    await abrir(page, `/documentos/nuevo?paciente=${datos().pacientes.adulto}`);
    const opciones = await page.getByLabel("Documento").locator("option").allTextContents();
    expect(opciones).toEqual(["Justificante de asistencia (v1)"]);
    await page.getByLabel("Hora de llegada").fill("09:00");
    await page.getByLabel("Hora de salida").fill("09:40");
    await pulsar(page, "Generar texto");
    await pulsar(page, "Emitir documento");
    await expect(page.getByTestId("cuerpo-documento")).toContainText(
      "desde las 09:00 hasta las 09:40",
    );
  });

  test("lista de espera: agregar y dar cita", async ({ page }, info) => {
    const p = PERFIL[info.project.name]!;
    await abrir(page, "/agenda/espera");
    await page.getByRole("searchbox", { name: "Paciente" }).fill(p.busqueda);
    await page.getByRole("button", { name: p.nombre }).first().click();
    await page
      .getByRole("textbox", { name: "Motivo", exact: true })
      .fill(`Espera ${info.project.name}`);
    await pulsar(page, "Agregar a la lista");
    await expect(page.getByText("Agregado a la lista de espera.")).toBeVisible();
    const fila = page
      .getByTestId("lista-espera")
      .getByRole("listitem")
      .filter({ hasText: `Espera ${info.project.name}` });
    await fila.getByRole("link", { name: "Dar cita" }).click();
    await expect(page.getByTestId("paciente-elegido")).toContainText(p.nombre);
    await expect(page.getByLabel("Motivo (no se envía en recordatorios)")).toHaveValue(
      `Espera ${info.project.name}`,
    );
  });
});
