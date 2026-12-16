/**
 * PDF de cada tipo de documento. Cada función obtiene los datos con las
 * funciones de la capa de datos (que exigen permisos) y devuelve el archivo.
 * La impresión queda auditada en la ruta /api/imprimir.
 */
import type { Content } from "pdfmake/interfaces";
import type { Db } from "@/db/client";
import { configuracion } from "@/db/schema";
import { fechaCorta, fechaHora, soles } from "@/lib/formato";
import type { Contexto } from "../contexto";
import { ETIQUETA_TIPO_DX, imc, obtenerAtencion, type ContenidoFirmado } from "../datos/atenciones";
import {
  ETIQUETA_COMPROBANTE,
  ETIQUETA_MEDIO,
  obtenerCobro,
  obtenerPresupuesto,
} from "../datos/caja";
import { obtenerDocumento } from "../datos/documentos";
import { ETIQUETA_TIPO_ESTUDIO, obtenerEstudio } from "../datos/estudios";
import { exportarPaciente } from "../datos/exportar";
import { obtenerReceta } from "../datos/recetas";
import { datos, firma, generarPdf, seccion, textoPdf, type Encabezado } from "./base";

export interface ArchivoPdf {
  nombre: string;
  datos: Buffer;
  pacienteId: string;
}

async function encabezado(db: Db): Promise<Encabezado> {
  const [c] = await db.select().from(configuracion).limit(1);
  return {
    consultorio: c?.nombreConsultorio ?? "Consultorio",
    direccion: c?.direccion,
    telefono: c?.telefono,
    ruc: c?.ruc,
  };
}

const archivoSeguro = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-zA-Z0-9-]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();

// ---------------------------------------------------------------------------

export async function pdfReceta(ctx: Contexto, id: string): Promise<ArchivoPdf> {
  const r = await obtenerReceta(ctx, id, false);
  const lineas: Content[] = r.lineas.map((l, i) => ({
    margin: [0, 0, 0, 8],
    stack: [
      { text: `${i + 1}. ${textoPdf(l.medicamentoTexto)}`, bold: true },
      {
        text: textoPdf(
          [
            l.dosis,
            l.frecuencia,
            l.via ? `vía ${l.via.toLowerCase()}` : null,
            `durante ${l.duracion}`,
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      },
      l.cantidad ? { text: textoPdf(`Cantidad: ${l.cantidad}`), style: "pequeno" } : "",
      l.indicaciones ? { text: textoPdf(l.indicaciones), italics: true, style: "pequeno" } : "",
    ],
  }));
  const titulo = r.numero
    ? `Receta médica N.° ${String(r.numero).padStart(6, "0")}`
    : "Receta (BORRADOR)";
  const marca =
    r.estado === "ANULADA"
      ? "ANULADA"
      : r.estado === "BORRADOR"
        ? "BORRADOR - SIN VALIDEZ"
        : undefined;
  const datosPdf = await generarPdf({
    titulo,
    encabezado: await encabezado(ctx.db),
    tamano: "A5",
    marcaAgua: marca,
    contenido: [
      datos([
        ["Paciente", r.paciente],
        ["Documento", r.documentoPaciente],
        ["Historia clínica", r.nhc],
        ["Fecha", r.emitidaEn ? fechaHora(r.emitidaEn) : null],
      ]),
      { text: "Rp.", style: "subtitulo" },
      ...lineas,
      ...seccion("Indicaciones", r.indicacionesGenerales),
      r.estado === "ANULADA"
        ? {
            text: textoPdf(`Anulada: ${r.motivoAnulacion ?? ""}`),
            color: "#b00020",
            margin: [0, 8, 0, 0],
          }
        : "",
      firma(r.profesional, r.colegiatura, r.emitidaEn),
    ],
    pie: { sello: r.selloHash, generadoPor: ctx.usuario.nombre },
  });
  return {
    nombre: `receta-${r.numero ?? "borrador"}.pdf`,
    datos: datosPdf,
    pacienteId: r.pacienteId,
  };
}

function contenidoClinico(c: ContenidoFirmado): Content[] {
  const sv = c.signosVitales ?? {};
  const valorImc = imc(sv.peso, sv.talla);
  const signos = [
    sv.paSistolica && sv.paDiastolica ? `PA ${sv.paSistolica}/${sv.paDiastolica} mmHg` : null,
    sv.fc ? `FC ${sv.fc} lpm` : null,
    sv.fr ? `FR ${sv.fr} rpm` : null,
    sv.temperatura ? `T ${sv.temperatura} °C` : null,
    sv.saturacion ? `SatO2 ${sv.saturacion} %` : null,
    sv.peso ? `Peso ${sv.peso} kg` : null,
    sv.talla ? `Talla ${sv.talla} cm` : null,
    valorImc ? `IMC ${valorImc}` : null,
  ].filter(Boolean);
  return [
    ...seccion("Motivo de consulta", c.motivo),
    ...seccion("Tiempo de enfermedad", c.tiempoEnfermedad),
    ...seccion("Relato / anamnesis", c.anamnesis),
    ...seccion("Funciones biológicas", c.funcionesBiologicas),
    ...seccion("Signos vitales", signos.join(" · ")),
    ...seccion("Examen físico", c.examenFisico),
    { text: "Diagnósticos", style: "subtitulo" },
    {
      ol: c.diagnosticos.map((d) =>
        textoPdf(`${d.cie10} ${d.descripcion ?? ""} (${ETIQUETA_TIPO_DX[d.tipo]})`),
      ),
    },
    ...seccion("Plan / tratamiento", c.plan),
    ...seccion("Indicaciones", c.indicaciones),
    ...seccion("Próxima cita", c.proximaCita ? fechaCorta(c.proximaCita) : null),
  ];
}

export async function pdfAtencion(ctx: Contexto, id: string): Promise<ArchivoPdf> {
  const a = await obtenerAtencion(ctx, id);
  const v = a.versiones[0];
  const datosPdf = await generarPdf({
    titulo: `${a.contenido.tipo === "CONTROL" ? "Control" : "Consulta"} · ${fechaHora(a.fechaHora)}`,
    encabezado: await encabezado(ctx.db),
    marcaAgua: a.estado === "BORRADOR" ? "BORRADOR - SIN FIRMA" : undefined,
    contenido: [
      datos([
        ["Paciente", a.pacienteNombre],
        ["Profesional", a.profesional],
        [
          "Estado",
          a.estado === "FIRMADA"
            ? `Firmada${v && v.version > 1 ? ` (versión ${v.version})` : ""}`
            : "Borrador",
        ],
        ["Firmada", a.firmadaEn ? fechaHora(a.firmadaEn) : null],
      ]),
      ...contenidoClinico(a.contenido),
      v && v.version > 1
        ? {
            text: textoPdf(
              `Corrección v${v.version} (${fechaHora(v.fecha)}, ${v.autor}): ${v.motivo}`,
            ),
            style: "pequeno",
            margin: [0, 10, 0, 0],
          }
        : "",
      a.estado === "FIRMADA" ? firma(a.profesional, a.colegiaturaFirma, a.firmadaEn) : "",
    ],
    pie: { sello: v?.sello ?? a.firmaHash, generadoPor: ctx.usuario.nombre },
  });
  return {
    nombre: `atencion-${fechaCorta(a.fechaHora.toISOString().slice(0, 10)).replace(/\//g, "-")}.pdf`,
    datos: datosPdf,
    pacienteId: a.pacienteId,
  };
}

export async function pdfDocumento(ctx: Contexto, id: string): Promise<ArchivoPdf> {
  const d = await obtenerDocumento(ctx, id, false);
  const datosPdf = await generarPdf({
    titulo: d.titulo,
    encabezado: await encabezado(ctx.db),
    marcaAgua: d.anuladoEn ? "ANULADO" : undefined,
    contenido: [
      { text: textoPdf(d.cuerpo), margin: [0, 6, 0, 0] },
      d.tipo === "CONSENTIMIENTO" ? "" : firma(d.nombreProfesional, d.colegiatura, d.emitidoEn),
    ],
    pie: { sello: d.selloHash, generadoPor: ctx.usuario.nombre },
  });
  return { nombre: `${archivoSeguro(d.titulo)}.pdf`, datos: datosPdf, pacienteId: d.pacienteId };
}

/** Orden de estudio (para entregar al paciente o al laboratorio). */
export async function pdfEstudio(ctx: Contexto, id: string): Promise<ArchivoPdf> {
  const e = await obtenerEstudio(ctx, id, false);
  const datosPdf = await generarPdf({
    titulo: `Orden de ${ETIQUETA_TIPO_ESTUDIO[e.tipo].toLowerCase()}`,
    encabezado: await encabezado(ctx.db),
    tamano: "A5",
    marcaAgua: e.estado === "ANULADO" ? "ANULADO" : undefined,
    contenido: [
      datos([
        ["Paciente", e.paciente],
        ["Documento", e.documentoPaciente],
        ["Historia clínica", e.nhc],
        ["Fecha", fechaHora(e.fechaSolicitud)],
      ]),
      ...seccion("Examen solicitado", e.descripcion),
      ...seccion("Datos clínicos / indicación", e.indicacion),
      ...seccion("Realizar en", e.responsable),
      firma(e.profesional, null, e.fechaSolicitud),
    ],
    pie: { generadoPor: ctx.usuario.nombre },
  });
  return {
    nombre: `orden-${archivoSeguro(e.descripcion).slice(0, 40)}.pdf`,
    datos: datosPdf,
    pacienteId: e.pacienteId,
  };
}

/** Historia completa del paciente en PDF (exportación ARCO). */
export async function pdfPaciente(ctx: Contexto, id: string): Promise<ArchivoPdf> {
  const x = await exportarPaciente(ctx, id, "pdf");
  const p = x.paciente;
  const contenido: Content[] = [
    { text: textoPdf(x.aviso), style: "pequeno", margin: [0, 0, 0, 8] },
    datos(
      [
        ["Nombre", p.nombreCompleto],
        ["Historia clínica", p.nhc],
        ["Documento", `${p.tipoDocumento} ${p.numeroDocumento}`],
        ["Fecha de nacimiento", fechaCorta(p.fechaNac)],
        ["Sexo", p.sexo],
        ["Teléfono", p.telefono],
        ["Correo", p.email],
        ["Domicilio", p.domicilio],
        ["Seguro", p.seguro],
        ["Grupo y factor", p.grupoSanguineo ? `${p.grupoSanguineo} ${p.factorRh ?? ""}` : null],
      ],
      3,
    ),
  ];
  if (x.responsables.length) {
    contenido.push({ text: "Responsables", style: "subtitulo" });
    contenido.push({
      ul: x.responsables.map((r) =>
        textoPdf(`${r.nombre} · ${r.parentesco} · ${r.tipoDocumento} ${r.numeroDocumento ?? ""}`),
      ),
    });
  }
  contenido.push({ text: "Antecedentes", style: "subtitulo" });
  contenido.push(
    x.antecedentes.length
      ? {
          ul: x.antecedentes.map((a) =>
            textoPdf(
              `[${a.tipo}] ${a.descripcion}${a.severidad ? ` (${a.severidad})` : ""} · ${a.estado}`,
            ),
          ),
        }
      : { text: "Sin antecedentes registrados." },
  );
  for (const a of x.atenciones) {
    const v = a.versiones.at(-1);
    contenido.push({
      text: textoPdf(
        `${a.tipo === "CONTROL" ? "Control" : "Consulta"} · ${fechaHora(a.fechaHora)} · ${a.profesional} · ${a.estado}${v && v.version > 1 ? ` (v${v.version})` : ""}`,
      ),
      style: "subtitulo",
      pageBreak: undefined,
    });
    if (v) contenido.push(...contenidoClinico(v.contenido as ContenidoFirmado));
    else
      contenido.push({
        text: "Borrador sin firmar (no forma parte de la historia firmada).",
        italics: true,
      });
    if (v) contenido.push({ text: `Sello: ${v.selloHash}`, style: "pequeno" });
  }
  if (x.recetas.length) {
    contenido.push({ text: "Recetas", style: "subtitulo" });
    contenido.push({
      ul: x.recetas
        .filter((r) => r.estado !== "BORRADOR")
        .map((r) =>
          textoPdf(
            `N.° ${r.numero} · ${r.emitidaEn ? fechaHora(r.emitidaEn) : ""} · ${r.estado}: ${r.lineas.map((l) => `${l.medicamentoTexto} (${l.dosis}, ${l.frecuencia}, ${l.duracion})`).join("; ")}`,
          ),
        ),
    });
  }
  if (x.estudios.length) {
    contenido.push({ text: "Estudios", style: "subtitulo" });
    contenido.push({
      ul: x.estudios.map((e) =>
        textoPdf(
          `${fechaHora(e.fechaSolicitud)} · ${e.descripcion} · ${e.estado}${e.informe ? `: ${e.informe}` : ""}`,
        ),
      ),
    });
  }
  if (x.documentos.length) {
    contenido.push({ text: "Documentos emitidos", style: "subtitulo" });
    contenido.push({
      ul: x.documentos.map((d) =>
        textoPdf(`${fechaHora(d.emitidoEn)} · ${d.titulo}${d.anuladoEn ? " (anulado)" : ""}`),
      ),
    });
  }
  if (x.consentimientos.length) {
    contenido.push({ text: "Consentimientos", style: "subtitulo" });
    contenido.push({
      ul: x.consentimientos.map((c) =>
        textoPdf(`${c.procedimiento} · firma: ${c.firmante} · ${c.estado}`),
      ),
    });
  }
  if (x.adjuntos.length) {
    contenido.push({ text: "Adjuntos (metadatos)", style: "subtitulo" });
    contenido.push({
      ul: x.adjuntos.map((a) => ({
        text: textoPdf(
          `${fechaHora(a.creadoEn)} · ${a.descripcion ?? a.nombreOriginal} · ${a.mime} · SHA-256 ${a.sha256}${a.retiradoEn ? " · retirado" : ""}`,
        ),
        style: "pequeno",
      })),
    });
  }
  const datosPdf = await generarPdf({
    titulo: "Historia clínica · exportación",
    encabezado: await encabezado(ctx.db),
    contenido,
    pie: { generadoPor: ctx.usuario.nombre },
  });
  return { nombre: `historia-${p.nhc}.pdf`, datos: datosPdf, pacienteId: id };
}

// ---------------------------------------------------------------------------
// Fase 3 · Caja
// ---------------------------------------------------------------------------

const AVISO_NO_COMPROBANTE =
  "Este documento NO es un comprobante de pago. El comprobante (recibo por honorarios, boleta o factura electrónica) se emite en SUNAT.";

function tablaLineas(
  lineas: {
    concepto: string;
    cantidad: number;
    precioUnitario: number;
    descuento: number;
    importe: number;
  }[],
): Content {
  return {
    table: {
      headerRows: 1,
      widths: ["*", 30, 60, 55, 65],
      body: [
        ["Concepto", "Cant.", "P. unit.", "Desc.", "Importe"].map((t) => ({
          text: t,
          bold: true,
          fontSize: 9,
        })),
        ...lineas.map((l) => [
          textoPdf(l.concepto),
          { text: String(l.cantidad), alignment: "right" as const },
          { text: soles(l.precioUnitario), alignment: "right" as const },
          { text: l.descuento ? soles(l.descuento) : "", alignment: "right" as const },
          { text: soles(l.importe), alignment: "right" as const },
        ]),
      ],
    },
    layout: "lightHorizontalLines",
    margin: [0, 6, 0, 6],
  };
}

export async function pdfCobro(ctx: Contexto, id: string): Promise<ArchivoPdf> {
  const c = await obtenerCobro(ctx, id);
  const pagos = c.pagos.filter((p) => !p.anuladoEn);
  const datosPdf = await generarPdf({
    titulo: `Constancia de cobro N.° ${String(c.numero).padStart(6, "0")}`,
    encabezado: await encabezado(ctx.db),
    tamano: "A5",
    marcaAgua: c.estado === "ANULADO" ? "ANULADO" : undefined,
    contenido: [
      { text: AVISO_NO_COMPROBANTE, style: "pequeno", bold: true, margin: [0, 0, 0, 6] },
      datos([
        ["Paciente", c.paciente],
        ["Documento", c.documento],
        ["Fecha", fechaCorta(c.fecha)],
        ["Paga", c.aseguradora ?? "Particular"],
      ]),
      tablaLineas(c.lineas),
      {
        columns: [
          { width: "*", text: "" },
          {
            width: 160,
            table: {
              widths: ["*", 70],
              body: [
                ["Total", { text: soles(c.total), alignment: "right", bold: true }],
                ["Pagado", { text: soles(c.pagado), alignment: "right" }],
                ["Saldo", { text: soles(c.saldo), alignment: "right", bold: true }],
              ],
            },
            layout: "noBorders",
          },
        ],
      },
      pagos.length
        ? {
            stack: [
              { text: "Pagos", style: "subtitulo" },
              {
                ul: pagos.map((p) =>
                  textoPdf(
                    `${fechaCorta(p.fecha)} · ${ETIQUETA_MEDIO[p.medio]} · ${soles(p.importe)}${p.referencia ? ` · ${p.referencia}` : ""}`,
                  ),
                ),
              },
            ],
          }
        : "",
      c.comprobantes.filter((k) => !k.anuladoEn).length
        ? {
            text: textoPdf(
              `Comprobante: ${c.comprobantes
                .filter((k) => !k.anuladoEn)
                .map((k) => `${ETIQUETA_COMPROBANTE[k.tipo]} ${k.serie}-${k.numero}`)
                .join("; ")}`,
            ),
            margin: [0, 6, 0, 0],
          }
        : "",
    ],
    pie: { generadoPor: ctx.usuario.nombre },
  });
  return { nombre: `cobro-${c.numero}.pdf`, datos: datosPdf, pacienteId: c.pacienteId };
}

export async function pdfPresupuesto(ctx: Contexto, id: string): Promise<ArchivoPdf> {
  const p = await obtenerPresupuesto(ctx, id);
  const datosPdf = await generarPdf({
    titulo: `Presupuesto N.° ${String(p.numero).padStart(6, "0")}`,
    encabezado: await encabezado(ctx.db),
    marcaAgua: p.estado === "ANULADO" ? "ANULADO" : p.vencido ? "VENCIDO" : undefined,
    contenido: [
      datos([
        ["Paciente", p.paciente],
        ["Documento", p.documento],
        ["Fecha", fechaCorta(p.fecha)],
        ["Válido hasta", fechaCorta(p.vigenteHasta)],
        ["Paga", p.aseguradora ?? "Particular"],
      ]),
      tablaLineas(p.lineas),
      {
        text: `Total: ${soles(p.total)}`,
        alignment: "right",
        bold: true,
        fontSize: 12,
        margin: [0, 4, 0, 8],
      },
      ...seccion("Notas", p.notas),
      {
        text: "Precios en soles. Presupuesto referencial sujeto a la evaluación clínica.",
        style: "pequeno",
        margin: [0, 10, 0, 0],
      },
    ],
    pie: { generadoPor: ctx.usuario.nombre },
  });
  return { nombre: `presupuesto-${p.numero}.pdf`, datos: datosPdf, pacienteId: p.pacienteId };
}
