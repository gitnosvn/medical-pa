/**
 * Proceso de recordatorios: cada RECORDATORIOS_INTERVALO_MIN minutos envía los
 * recordatorios vencidos. Los canales sin credenciales quedan desactivados y
 * sus recordatorios se registran como OMITIDO. Con --una-vez procesa y sale.
 */
import { createDb } from "../../src/db/client";
import { adaptadoresDesdeEnv } from "../../src/server/recordatorios/adaptadores";
import { procesarRecordatorios } from "../../src/server/recordatorios/recordatorios";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL no definida");
const minutos = Math.max(1, Number(process.env.RECORDATORIOS_INTERVALO_MIN ?? 5));
const unaVez = process.argv.includes("--una-vez");
const db = createDb(url, { max: 2 });
const adaptadores = adaptadoresDesdeEnv();
for (const a of Object.values(adaptadores)) {
  console.log(
    `[recordatorios] ${a.canal}: ${a.habilitado ? "activo" : `desactivado (${a.motivo})`}`,
  );
}

async function ciclo() {
  try {
    const r = await procesarRecordatorios(db, adaptadores);
    if (r.enviados + r.omitidos + r.errores + r.cancelados > 0) {
      console.log(`[recordatorios] ${new Date().toISOString()} ${JSON.stringify(r)}`);
    }
  } catch (e) {
    console.error("[recordatorios] Error en el ciclo:", e instanceof Error ? e.message : e);
  }
}

await ciclo();
if (unaVez) {
  await db.$client.end();
} else {
  setInterval(ciclo, minutos * 60_000);
  for (const s of ["SIGINT", "SIGTERM"] as const) {
    process.on(s, () => void db.$client.end().finally(() => process.exit(0)));
  }
}
