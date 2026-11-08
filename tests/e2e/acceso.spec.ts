import { expect, test } from "@playwright/test";
import { codigoTotp, datos, iniciarSesion } from "./datos";

test("sin sesión, las pantallas redirigen al inicio de sesión y la API responde 401", async ({
  page,
  request,
}) => {
  for (const ruta of [
    "/hoy",
    "/pacientes",
    `/pacientes/${datos().pacientes.adulto}`,
    "/ajustes/auditoria",
  ]) {
    await page.goto(ruta);
    await expect(page).toHaveURL(/\/login$/);
  }
  expect((await request.get("/api/busqueda?q=maria")).status()).toBe(401);
  expect((await request.get(`/api/pacientes/${datos().pacientes.adulto}/exportar`)).status()).toBe(
    401,
  );
});

test("inicio de sesión con contraseña y TOTP; el código se pide una vez por dispositivo", async ({
  page,
}, info) => {
  const c = datos().usuarios[`acceso-${info.project.name}`]!;
  // Se lee la cabecera Set-Cookie que envía el servidor (WebKit en Windows no
  // informa SameSite correctamente en context.cookies()).
  const cabeceras: string[] = [];
  page.on("response", async (r) => {
    const v = await r.headerValue("set-cookie").catch(() => null);
    if (v) cabeceras.push(v);
  });
  await iniciarSesion(page, c);
  await expect(page).toHaveURL(/\/hoy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
  const cookieSesion = cabeceras
    .join("\n")
    .split("\n")
    .find((l) => /^sesion=[^;]+/.test(l));
  expect(cookieSesion).toMatch(/HttpOnly/i);
  expect(cookieSesion).toMatch(/SameSite=strict/i);
  // La sesión dura SESSION_MAX_HOURS (por defecto 1 semana) aunque se cierre el navegador.
  expect(cookieSesion).toMatch(/Max-Age=604800/i);
  const cookieDispositivo = cabeceras
    .join("\n")
    .split("\n")
    .find((l) => /^dispositivo=[^;]+/.test(l));
  expect(cookieDispositivo).toMatch(/HttpOnly/i);
  expect(cookieDispositivo).toMatch(/SameSite=strict/i);
  expect(cookieDispositivo).toMatch(/Max-Age=31536000/i);

  await page.getByRole("button", { name: "Más opciones" }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/hoy");
  await expect(page).toHaveURL(/\/login$/);

  // Mismo dispositivo: solo la contraseña, sin código de 6 dígitos.
  await page.getByLabel("Usuario").fill(c.usuario);
  await page.getByLabel("Contraseña").fill(c.password);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/\/hoy$/);

  // Otro dispositivo (contexto de navegador nuevo): vuelve a pedir el código.
  const otro = await page.context().browser()!.newContext();
  const p2 = await otro.newPage();
  await p2.goto(new URL("/login", page.url()).href);
  await p2.getByLabel("Usuario").fill(c.usuario);
  await p2.getByLabel("Contraseña").fill(c.password);
  await p2.getByRole("button", { name: "Continuar" }).click();
  await expect(p2).toHaveURL(/\/login\/codigo$/);
  await otro.close();
});

test("contraseña incorrecta: mensaje genérico; varios fallos bloquean la cuenta", async ({
  page,
}, info) => {
  const c = datos().usuarios[`bloqueo-${info.project.name}`]!;
  for (let i = 0; i < 4; i++) {
    await page.goto("/login");
    await page.getByLabel("Usuario").fill(c.usuario);
    await page.getByLabel("Contraseña").fill("incorrecta-12345");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByTestId("aviso-error")).toHaveText("Usuario o contraseña incorrectos.");
  }
  await page.getByLabel("Contraseña").fill("incorrecta-12345");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByTestId("aviso-error")).toContainText(/bloqueada/);
  // Con la cuenta bloqueada, ni la contraseña correcta permite entrar.
  await page.getByLabel("Contraseña").fill(c.password);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByTestId("aviso-error")).toContainText(/bloqueada/);
});

test("código TOTP incorrecto no da acceso", async ({ page }, info) => {
  // Usuario cuya contraseña no cambia en otras pruebas (un código erróneo no consume periodos TOTP).
  const v = datos().usuarios[`acceso-${info.project.name}`]!;
  await page.goto("/login");
  await page.getByLabel("Usuario").fill(v.usuario);
  await page.getByLabel("Contraseña").fill(v.password);
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForURL("**/login/codigo");
  const correcto = await codigoTotp(v.secreto);
  await page.getByLabel("Código de 6 dígitos").fill(correcto === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByTestId("aviso-error")).toHaveText("Código incorrecto.");
  await expect(page).toHaveURL(/\/login\/codigo$/);
});

test("un usuario nuevo debe reemplazar la contraseña temporal antes de continuar", async ({
  page,
}, info) => {
  const c = datos().usuarios[`nuevo-${info.project.name}`]!;
  await iniciarSesion(page, c);
  await expect(page).toHaveURL(/\/cuenta\/contrasena$/);
  await page.goto("/hoy");
  await expect(page).toHaveURL(/\/cuenta\/contrasena$/);
  await page.getByLabel("Contraseña actual").fill(c.password);
  await page.getByLabel(/^Nueva contraseña/).fill("solominusc12");
  await page.getByLabel("Repite la nueva contraseña").fill("solominusc12");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByTestId("aviso-error")).toContainText("3 tipos");
  await page.getByLabel("Contraseña actual").fill(c.password);
  await page.getByLabel(/^Nueva contraseña/).fill("Nueva frase de acceso 2026");
  await page.getByLabel("Repite la nueva contraseña").fill("Nueva frase de acceso 2026");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page).toHaveURL(/\/hoy$/);
});
