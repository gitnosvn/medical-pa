import { conContexto, json } from "@/server/auth/api";
import { buscarCie10 } from "@/server/datos/atenciones";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return conContexto(req, async (ctx) => {
    const q = new URL(req.url).searchParams.get("q") ?? "";
    return json(await buscarCie10(ctx, q.slice(0, 80)));
  });
}
