import { expect, type Page } from "@playwright/test";

export const RUTAS = [
  "/hoy",
  "/agenda",
  "/pacientes",
  "/caja",
  "/ajustes",
  "/ajustes/sistema-diseno",
];

export const TACTIL_MIN = 44;

/** Falla si la página tiene desplazamiento horizontal. */
export async function sinDesplazamientoHorizontal(page: Page) {
  const m = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    ancho: window.innerWidth,
  }));
  expect(m.scroll, `scrollWidth ${m.scroll} > ancho ${m.ancho}`).toBeLessThanOrEqual(m.ancho);
  expect(m.body, `body.scrollWidth ${m.body} > ancho ${m.ancho}`).toBeLessThanOrEqual(m.ancho);
}

/**
 * Comprueba que los controles visibles miden al menos 44 × 44 px.
 * Los input de archivo ocultos (sr-only) se miden por su etiqueta.
 */
export async function controlesTactiles(page: Page) {
  const pequenos = await page.evaluate((min) => {
    const sel =
      "a[href], button, select, textarea, summary, [role='button'], " +
      "input:not([type='hidden']):not(.sr-only), label:has(> input.sr-only)";
    const fallos: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      if (el.classList.contains("sr-only") && !el.matches(":focus")) continue;
      if (el.closest("dialog:not([open])")) continue;
      const r = el.getBoundingClientRect();
      const estilo = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || estilo.visibility === "hidden") continue;
      if (r.width < min - 0.5 || r.height < min - 0.5) {
        const texto = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40);
        fallos.push(
          `${el.tagName.toLowerCase()} "${texto}" ${Math.round(r.width)}×${Math.round(r.height)}`,
        );
      }
    }
    return fallos;
  }, TACTIL_MIN);
  expect(pequenos, `Controles menores de ${TACTIL_MIN} px`).toEqual([]);
}

export function esMovil(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) < 1024;
}

/** Navega y espera a que la interfaz esté hidratada (listeners conectados). */
export async function abrir(page: Page, ruta: string) {
  await page.goto(ruta);
  await page.locator("html[data-listo]").waitFor({ state: "attached" });
}
