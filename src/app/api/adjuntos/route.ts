import { conContexto, json } from "@/server/auth/api";
import { ErrorValidacion } from "@/server/contexto";
import { subirAdjunto } from "@/server/datos/adjuntos";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Subida de adjuntos (multipart). Requiere sesión, origen propio y permiso. */
export function POST(req: Request) {
  return conContexto(req, async (ctx) => {
    const max = Number(process.env.ADJUNTO_MAX_MB ?? 20) * 1024 * 1024;
    const largo = Number(req.headers.get("content-length") ?? 0);
    if (largo > max + 64 * 1024) throw new ErrorValidacion("El archivo supera el tamaño máximo.");
    const fd = await req.formData();
    const archivo = fd.get("archivo");
    const pacienteId = String(fd.get("pacienteId") ?? "");
    const atencionId = String(fd.get("atencionId") ?? "");
    const estudioId = String(fd.get("estudioId") ?? "");
    const consentimientoId = String(fd.get("consentimientoId") ?? "");
    const categoria = fd.get("categoria") === "ADMINISTRATIVO" ? "ADMINISTRATIVO" : "CLINICO";
    if (!(archivo instanceof File)) throw new ErrorValidacion("Falta el archivo.");
    if (
      !UUID.test(pacienteId) ||
      [atencionId, estudioId, consentimientoId].some((x) => x && !UUID.test(x))
    ) {
      throw new ErrorValidacion("Identificadores no válidos.");
    }
    const id = await subirAdjunto(ctx, {
      pacienteId,
      atencionId: atencionId || null,
      estudioId: estudioId || null,
      consentimientoId: consentimientoId || null,
      categoria,
      descripcion: String(fd.get("descripcion") ?? ""),
      nombre: archivo.name,
      datos: Buffer.from(await archivo.arrayBuffer()),
    });
    return json({ id }, 201);
  });
}
