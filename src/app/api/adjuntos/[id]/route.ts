import { conContexto } from "@/server/auth/api";
import { descargarAdjunto } from "@/server/datos/adjuntos";

export const dynamic = "force-dynamic";

/**
 * Descarga con enlace temporal firmado + sesión. Se entrega con cabeceras que
 * impiden cachearlo o ejecutarlo como contenido activo.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return conContexto(req, async (ctx) => {
    const url = new URL(req.url);
    const a = await descargarAdjunto(
      ctx,
      id,
      Number(url.searchParams.get("exp")),
      url.searchParams.get("f") ?? "",
    );
    const enLinea = url.searchParams.get("ver") === "1";
    return new Response(new Uint8Array(a.datos), {
      headers: {
        "Content-Type": a.mime,
        "Content-Length": String(a.datos.length),
        "Content-Disposition": `${enLinea ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.nombre)}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; object-src 'self'",
      },
    });
  });
}
