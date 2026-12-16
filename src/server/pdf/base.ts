/**
 * Generación de PDF en el servidor (pdfmake con las fuentes estándar de PDF:
 * no se descarga nada ni se lee ningún archivo salvo las métricas internas).
 */
import pdfmake from "pdfmake";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { fechaHora } from "@/lib/formato";
import { mostrarRegistro } from "@/lib/registro";

const FUENTES = {
  Helvetica: {
    normal: "Helvetica",
    bold: "Helvetica-Bold",
    italics: "Helvetica-Oblique",
    bolditalics: "Helvetica-BoldOblique",
  },
};
const PERMITIDAS = new Set(Object.values(FUENTES.Helvetica));
let configurado = false;

function configurar() {
  if (configurado) return;
  pdfmake.setFonts(FUENTES);
  pdfmake.setUrlAccessPolicy(() => false);
  pdfmake.setLocalAccessPolicy((ruta: string) => PERMITIDAS.has(ruta));
  configurado = true;
}

/** Las fuentes estándar usan WinAnsi: se sustituyen caracteres que no tienen. */
export function textoPdf(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/₂/g, "2")
    .replace(/[≤]/g, "<=")
    .replace(/[≥]/g, ">=")
    .replace(/[^\t\n\r\x20-\x7E -ÿ€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g, "?");
}

export interface Encabezado {
  consultorio: string;
  direccion?: string | null;
  telefono?: string | null;
  ruc?: string | null;
}

export interface Pie {
  /** Sello SHA-256 u otro identificador de integridad. */
  sello?: string | null;
  generadoPor: string;
}

export async function generarPdf(opciones: {
  titulo: string;
  encabezado: Encabezado;
  contenido: Content[];
  pie: Pie;
  tamano?: "A4" | "A5";
  marcaAgua?: string;
}): Promise<Buffer> {
  configurar();
  const { encabezado: e, pie } = opciones;
  const generado = `Generado el ${textoPdf(fechaHora(new Date()))} por ${textoPdf(pie.generadoPor)}`;
  const doc: TDocumentDefinitions = {
    pageSize: opciones.tamano ?? "A4",
    pageMargins: [40, 90, 40, 60],
    info: {
      title: textoPdf(opciones.titulo),
      creator: "Sistema clínico",
      producer: "Sistema clínico",
    },
    defaultStyle: { font: "Helvetica", fontSize: 10, lineHeight: 1.25 },
    watermark: opciones.marcaAgua
      ? { text: textoPdf(opciones.marcaAgua), opacity: 0.15, bold: true }
      : undefined,
    header: {
      margin: [40, 28, 40, 0],
      stack: [
        { text: textoPdf(e.consultorio), bold: true, fontSize: 13 },
        {
          text: textoPdf(
            [e.direccion, e.telefono ? `Tel. ${e.telefono}` : null, e.ruc ? `RUC ${e.ruc}` : null]
              .filter(Boolean)
              .join(" · "),
          ),
          fontSize: 8,
          color: "#444444",
        },
        {
          canvas: [
            {
              type: "line",
              x1: 0,
              y1: 6,
              x2: opciones.tamano === "A5" ? 340 : 515,
              y2: 6,
              lineWidth: 0.5,
              lineColor: "#999999",
            },
          ],
        },
      ],
    },
    footer: (pagina: number, total: number) => ({
      margin: [40, 10, 40, 0],
      fontSize: 7,
      color: "#555555",
      columns: [
        {
          width: "*",
          stack: [
            pie.sello ? { text: `Sello de integridad (SHA-256): ${pie.sello}` } : "",
            { text: generado },
          ],
        },
        { width: 60, text: `Pág. ${pagina}/${total}`, alignment: "right" },
      ],
    }),
    content: [{ text: textoPdf(opciones.titulo), style: "titulo" }, ...opciones.contenido],
    styles: {
      titulo: { fontSize: 15, bold: true, margin: [0, 0, 0, 10] },
      subtitulo: { fontSize: 11, bold: true, margin: [0, 10, 0, 4] },
      etiqueta: { fontSize: 8, color: "#555555" },
      pequeno: { fontSize: 8 },
    },
  };
  return pdfmake.createPdf(doc).getBuffer();
}

/** Bloque «etiqueta: valor» en columnas. */
export function datos(pares: [string, string | null | undefined][], columnas = 2): Content {
  const celdas = pares
    .filter(([, v]) => v)
    .map(([k, v]) => ({
      stack: [
        { text: textoPdf(k), style: "etiqueta" },
        { text: textoPdf(v), margin: [0, 0, 0, 4] as [number, number, number, number] },
      ],
    }));
  const filas: Content[][] = [];
  for (let i = 0; i < celdas.length; i += columnas) {
    const fila: Content[] = celdas.slice(i, i + columnas);
    while (fila.length < columnas) fila.push({ text: "" });
    filas.push(fila);
  }
  if (!filas.length) return { text: "" };
  return {
    table: { widths: Array(columnas).fill("*"), body: filas },
    layout: "noBorders",
    margin: [0, 0, 0, 6],
  };
}

export function seccion(titulo: string, texto: string | null | undefined): Content[] {
  if (!texto) return [];
  return [{ text: textoPdf(titulo), style: "subtitulo" }, { text: textoPdf(texto) }];
}

export function firma(
  nombre: string,
  colegiatura: string | null | undefined,
  fecha?: Date | null,
): Content {
  return {
    margin: [0, 40, 0, 0],
    columns: [
      { width: "*", text: "" },
      {
        width: 220,
        stack: [
          { canvas: [{ type: "line", x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 0.5 }] },
          { text: textoPdf(nombre), alignment: "center", bold: true, margin: [0, 4, 0, 0] },
          colegiatura
            ? {
                text: textoPdf(mostrarRegistro(colegiatura)),
                alignment: "center",
                style: "pequeno",
              }
            : "",
          fecha ? { text: textoPdf(fechaHora(fecha)), alignment: "center", style: "pequeno" } : "",
        ],
      },
    ],
  };
}
