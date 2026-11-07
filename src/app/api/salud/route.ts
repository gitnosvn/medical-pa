import { sql } from "drizzle-orm";
import { db } from "@/db/client";

export const dynamic = "force-dynamic";

/** Comprobación de salud para Docker. No expone datos ni versiones. */
export async function GET() {
  try {
    await db().execute(sql`SELECT 1`);
    return Response.json({ estado: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json(
      { estado: "sin-bd" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
