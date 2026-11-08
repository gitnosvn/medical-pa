import { conContexto } from "@/server/auth/api";
import { exportarPaciente } from "@/server/datos/exportar";

export const dynamic = "force-dynamic";

/** Exportación estructurada (JSON) de la historia del paciente. Auditada. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return conContexto(req, async (ctx) => {
    const datos = await exportarPaciente(ctx, id);
    const nombre = `historia-${datos.paciente.nhc}-${new Date().toISOString().slice(0, 10)}.json`;
    return new Response(JSON.stringify(datos, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${nombre}"`,
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  });
}
