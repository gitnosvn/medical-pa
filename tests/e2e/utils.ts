import { expect, type Page } from "@playwright/test";
import { datos } from "./datos";

/** Pantallas que se validan con la sesión de la profesional. */
export function rutasProfesional(): string[] {
  const d = datos();
  return [
    "/hoy",
    "/agenda",
    "/pacientes",
    "/pacientes?q=huaman",
    "/pacientes/nuevo",
    `/pacientes/${d.pacientes.adulto}`,
    `/pacientes/${d.pacientes.adulto}?tab=antecedentes`,
    `/pacientes/${d.pacientes.adulto}?tab=adjuntos`,
    `/pacientes/${d.pacientes.adulto}?tab=datos`,
    `/pacientes/${d.pacientes.menor}?tab=datos`,
    `/atenciones/${d.atenciones.firmada}`,
    `/atenciones/${d.atenciones.borrador}`,
    // Fase 2
    "/agenda?vista=semana",
    "/agenda?vista=proximas",
    "/agenda/nueva",
    "/agenda/admision",
    "/pacientes/nuevo?admitir=1",
    "/agenda/espera",
    `/agenda/${d.fase2.citaHoy}`,
    `/agenda/${d.fase2.citaManana}`,
    `/pacientes/${d.pacientes.adulto}?tab=citas`,
    `/pacientes/${d.pacientes.adulto}?tab=recetas`,
    `/pacientes/${d.pacientes.adulto}?tab=estudios`,
    `/pacientes/${d.pacientes.adulto}?tab=documentos`,
    `/pacientes/${d.pacientes.menor}?tab=documentos`,
    `/recetas/${d.fase2.recetaEmitida}`,
    `/recetas/${d.fase2.recetaBorrador}`,
    `/estudios/${d.fase2.estudio}`,
    `/documentos/${d.fase2.documento}`,
    `/documentos/${d.fase2.documentoConsentimiento}`,
    `/documentos/nuevo?paciente=${d.pacientes.adulto}`,
    `/consentimientos/nuevo?paciente=${d.pacientes.menor}`,
    "/ajustes/medicamentos",
    "/ajustes/plantillas",
    // Fase 3
    "/caja",
    "/caja?tab=pendientes",
    "/caja?tab=cobros",
    "/caja?tab=presupuestos",
    "/caja/cobros/nuevo",
    `/caja/cobros/${d.fase3.cobro}`,
    "/caja/presupuestos/nuevo",
    `/caja/presupuestos/${d.fase3.presupuesto}`,
    "/caja/reportes",
    `/pacientes/${d.pacientes.adulto}?tab=cuenta`,
    "/ajustes/tarifas",
    "/caja",
    "/ajustes",
    "/ajustes/sistema-diseno",
  ];
}

/** Pantallas de administración (sesión del administrador). */
export const RUTAS_ADMIN = [
  "/ajustes",
  "/ajustes/usuarios",
  "/ajustes/auditoria",
  "/ajustes/incidentes",
  "/ajustes/consultorio",
  "/ajustes/medicamentos",
  "/ajustes/tarifas",
];

/** Para compatibilidad con pruebas de la Fase 0. */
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
      "input:not([type='hidden']):not(.sr-only):not([type='checkbox']):not([type='radio']), " +
      // Casillas y archivos: el objetivo táctil es la etiqueta que los envuelve.
      "label:has(> input.sr-only), label:has(input[type='checkbox']), label:has(input[type='radio'])";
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
