import { expect, test } from "@playwright/test";
import { datos, estado } from "./datos";
import { abrir } from "./utils";

test.describe("Asistente", () => {
  test.use({ storageState: estado("asistente") });

  test("ve identidad y alergias, pero no el contenido clínico", async ({ page }) => {
    const d = datos();
    await abrir(page, `/pacientes/${d.pacientes.adulto}`);
    await expect(page.getByTestId("alertas-paciente")).toContainText("Penicilina");
    await expect(
      page.getByText("Contenido clínico restringido para tu rol.").first(),
    ).toBeVisible();
    await expect(page.getByText("Dolor de garganta")).toHaveCount(0);
    await expect(page.getByTestId("nueva-atencion")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Exportar" })).toHaveCount(0);
  });

  test("abrir una atención por URL muestra el aviso de permiso", async ({ page }) => {
    await abrir(page, `/atenciones/${datos().atenciones.firmada}`);
    await expect(
      page.getByRole("heading", { name: "No se pudo mostrar esta pantalla" }),
    ).toBeVisible();
    await expect(page.getByText("Dolor de garganta")).toHaveCount(0);
  });

  test("la búsqueda global no muestra coincidencias clínicas", async ({ page }) => {
    await abrir(page, "/hoy");
    await page.getByTestId("abrir-busqueda").click();
    await page.getByRole("combobox").fill("faringitis");
    await expect(page.getByText("Tu rol no incluye búsqueda en texto clínico.")).toBeVisible();
    await expect(page.getByRole("option")).toHaveCount(0);
  });

  test("la API niega la exportación y la búsqueda CIE-10", async ({ page }) => {
    await abrir(page, "/hoy");
    const r1 = await page.request.get(`/api/pacientes/${datos().pacientes.adulto}/exportar`);
    expect(r1.status()).toBe(403);
    const r2 = await page.request.get("/api/cie10?q=J06");
    expect(r2.status()).toBe(403);
  });

  test("la subida de adjuntos rechaza peticiones de otro origen (CSRF)", async ({ page }) => {
    await abrir(page, "/hoy");
    const r = await page.request.post("/api/adjuntos", {
      headers: { Origin: "https://atacante.example" },
      multipart: {
        pacienteId: datos().pacientes.adulto,
        archivo: { name: "x.png", mimeType: "image/png", buffer: Buffer.from("x") },
      },
    });
    expect(r.status()).toBe(403);
  });

  test("registra un menor de edad exigiendo responsable", async ({ page }, info) => {
    await abrir(page, "/pacientes/nuevo");
    const sufijo =
      { iphone: "41", "ipad-vertical": "42", "ipad-horizontal": "43", computadora: "44" }[
        info.project.name
      ] ?? "49";
    await page.getByLabel("Número de documento").fill(`990004${sufijo}`);
    await page.getByLabel("Nombres").fill(`Menor ${info.project.name}`);
    await page.getByLabel("Primer apellido").fill("Ficticio");
    await page.getByLabel("Sexo").selectOption("F");
    await page.getByLabel("Fecha de nacimiento").fill("2019-05-10");
    await expect(page.getByText("Menor de edad: se requiere un responsable.")).toBeVisible();
    const responsable = page.getByRole("group", { name: "Responsable (obligatorio para menores)" });
    await responsable.getByLabel("Nombre completo").fill("Tutora Ficticia");
    await responsable.getByLabel("Parentesco").fill("Tía");
    await responsable.getByLabel("Número de documento").fill(`990005${sufijo}`);
    await page.getByRole("button", { name: "Registrar paciente" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: new RegExp(`Menor ${info.project.name}`) }),
    ).toBeVisible();
    await expect(page.getByText("Menor de edad").first()).toBeVisible();
  });

  test("no ve las opciones de administración", async ({ page }) => {
    await abrir(page, "/ajustes");
    await expect(page.getByRole("link", { name: /Abrir usuarios|Abrir auditoría/ })).toHaveCount(0);
    await abrir(page, "/ajustes/auditoria");
    await expect(
      page.getByRole("heading", { name: "No se pudo mostrar esta pantalla" }),
    ).toBeVisible();
  });
});

test.describe("Administrador", () => {
  test.use({ storageState: estado("admin") });

  test("consulta la auditoría (lecturas de historias incluidas) y verifica la cadena", async ({
    page,
  }) => {
    await abrir(page, "/ajustes/auditoria?accion=HISTORIA_LEER");
    await expect(page.getByRole("list", { name: "Registros de auditoría" })).toContainText(
      "HISTORIA_LEER",
    );
    await page.getByRole("button", { name: "Verificar integridad de la auditoría" }).click();
    await expect(page.getByTestId("aviso-ok")).toContainText(
      /Cadena íntegra: \d+ registros verificados/,
    );
  });

  test("no accede a historias clínicas", async ({ page }) => {
    await abrir(page, `/pacientes/${datos().pacientes.adulto}`);
    await expect(
      page.getByRole("heading", { name: "No se pudo mostrar esta pantalla" }),
    ).toBeVisible();
  });

  test("registra un incidente de seguridad", async ({ page }, info) => {
    await abrir(page, "/ajustes/incidentes");
    await page.getByLabel("Título").fill(`Prueba de incidente ${info.project.name}`);
    await page.getByLabel("Fecha y hora de detección").fill("2026-11-07T10:30");
    await page
      .getByLabel("Descripción")
      .fill("Simulacro: pérdida de un dispositivo sin datos reales.");
    await page.getByLabel("Medidas adoptadas").fill("Se revocaron las sesiones abiertas.");
    await page.getByRole("button", { name: "Guardar incidente" }).click();
    await expect(page.getByText("Incidente guardado.")).toBeVisible();
  });

  test("crea un usuario y ve sus credenciales iniciales una sola vez", async ({ page }, info) => {
    await abrir(page, "/ajustes/usuarios");
    const alta = page.getByRole("form", { name: "Nuevo usuario" });
    await alta.getByRole("textbox", { name: "Usuario" }).fill(`asis.${info.project.name}`);
    await alta.getByLabel("Nombre completo").fill(`Asistente ${info.project.name}`);
    await alta.getByLabel("Asistente", { exact: true }).check();
    await alta.getByRole("button", { name: "Crear usuario" }).click();
    await expect(page.getByTestId("credenciales")).toBeVisible();
    await expect(page.getByTestId("password-temporal")).toHaveText(
      /^[A-Za-z0-9]{5}(-[A-Za-z0-9]{5}){3}$/,
    );
    await expect(
      page.getByRole("img", { name: "Código QR para la app de autenticación" }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("credenciales")).toHaveCount(0);
  });
});

test.describe("Administrador · datos profesionales", () => {
  test.use({ storageState: estado("admin") });

  test("edita el RNE de un usuario y se muestra el registro completo", async ({ page }, info) => {
    test.skip(
      info.project.name !== "computadora",
      "Un perfil basta: modifica un usuario compartido",
    );
    await abrir(page, "/ajustes/usuarios");
    const fila = page.getByRole("listitem").filter({ hasText: "e2e.acceso-computadora" });
    await fila.getByText("Editar datos").click();
    const form = fila.getByRole("form", { name: /^Editar / });
    await form.getByLabel(/^RNE/).fill("28290");
    await form.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(form.getByTestId("aviso-ok")).toHaveText("Usuario actualizado.");
    await page.reload();
    await expect(
      page.getByRole("listitem").filter({ hasText: "e2e.acceso-computadora" }),
    ).toContainText("CMP000888-RNE28290");
  });
});
