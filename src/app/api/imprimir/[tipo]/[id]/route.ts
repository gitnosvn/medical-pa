import { conContexto, json } from "@/server/auth/api";
import { auditarCtx } from "@/server/contexto";
import {
  pdfAtencion,
  pdfCobro,
  pdfDocumento,
  pdfEstudio,
  pdfPaciente,
  pdfPresupuesto,
  pdfReceta,
  type ArchivoPdf,
} from "@/server/pdf/documentos";

export const dynamic = "force-dynamic";

const GENERADORES = {
  receta: pdfReceta,
  atencion: pdfAtencion,
  documento: pdfDocumento,
  estudio: pdfEstudio,
  paciente: pdfPaciente,
  cobro: pdfCobro,
  presupuesto: pdfPresupuesto,
} as const satisfies Record<string, (ctx: never, id: string) => Promise<ArchivoPdf>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * PDF para imprimir o guardar. Los permisos los exige cada generador; cada
 * impresión queda en la auditoría (IMPRESION). `?descargar=1` fuerza la descarga.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ tipo: string; id: string }> },
) {
  const { tipo, id } = await params;
  return conContexto(req, async (ctx) => {
    if (!(tipo in GENERADORES) || !UUID.test(id)) return json({ error: "No encontrado" }, 404);
    const archivo = await GENERADORES[tipo as keyof typeof GENERADORES](ctx, id);
    await auditarCtx(ctx, {
      accion: "IMPRESION",
      entidad: tipo,
      entidadId: id,
      pacienteId: archivo.pacienteId,
      detalle: { formato: "pdf", bytes: archivo.datos.length },
    });
    const descargar = new URL(req.url).searchParams.get("descargar") === "1";
    return new Response(new Uint8Array(archivo.datos), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${descargar ? "attachment" : "inline"}; filename="${archivo.nombre}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      },
    });
  });
}
