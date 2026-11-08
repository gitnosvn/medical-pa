import { conContexto, json } from "@/server/auth/api";
import { buscarMedicamentos } from "@/server/datos/medicamentos";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return conContexto(req, async (ctx) => {
    const q = new URL(req.url).searchParams.get("q") ?? "";
    return json(await buscarMedicamentos(ctx, q.slice(0, 80)));
  });
}
