import { conContexto, json } from "@/server/auth/api";
import { buscarGlobal } from "@/server/datos/busqueda-global";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return conContexto(req, async (ctx) => {
    const q = new URL(req.url).searchParams.get("q") ?? "";
    return json(await buscarGlobal(ctx, q));
  });
}
