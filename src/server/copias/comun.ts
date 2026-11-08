import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import postgres from "postgres";

/** Manifiesto de cada copia: permite verificar una restauración sin la base original. */
export interface Manifiesto {
  formato: "sistema-clinico/copia/v1";
  creado: string;
  baseDatos: string;
  tablas: Record<string, { filas: number; md5: string }>;
  objetos: { clave: string; tamano: number; sha256: string }[];
  auditoria: { total: number; ultimoHash: string | null };
}

export function ejecutarComando(
  cmd: string,
  args: string[],
  opciones: SpawnSyncOptions = {},
): string {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opciones });
  if (r.status !== 0) {
    throw new Error(
      `${cmd} ${args[0] ?? ""} falló (código ${r.status}): ${String(r.stderr ?? "").slice(0, 2000)}`,
    );
  }
  return String(r.stdout ?? "");
}

/** Conteo y huella MD5 de cada tabla (orden determinista de las filas). */
export async function huellasTablas(url: string): Promise<Manifiesto["tablas"]> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const tablas = await sql<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;
    const resultado: Manifiesto["tablas"] = {};
    for (const { tablename } of tablas) {
      // Nombre tomado del catálogo del sistema y entrecomillado como identificador.
      const tabla = `"${tablename.replace(/"/g, '""')}"`;
      const [r] = await sql.unsafe<{ filas: number; md5: string }[]>(
        `SELECT count(*)::int AS filas, md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t::text), '')) AS md5
         FROM public.${tabla} t`,
      );
      resultado[tablename] = { filas: r!.filas, md5: r!.md5 };
    }
    return resultado;
  } finally {
    await sql.end();
  }
}

export async function estadoAuditoria(
  url: string,
): Promise<Manifiesto["auditoria"] & { primeraAlterada: number | null }> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [v] = await sql<{ total: number; primera_alterada: number | null }[]>`
      SELECT total::int, primera_alterada::int FROM auditoria_verificar()`;
    const [u] = await sql<
      { hash: string }[]
    >`SELECT hash FROM auditoria ORDER BY secuencia DESC LIMIT 1`;
    return { total: v!.total, ultimoHash: u?.hash ?? null, primeraAlterada: v!.primera_alterada };
  } finally {
    await sql.end();
  }
}

/** Compara el manifiesto con el estado restaurado. Devuelve la lista de diferencias. */
export function compararManifiesto(
  esperado: Pick<Manifiesto, "tablas" | "auditoria">,
  obtenido: {
    tablas: Manifiesto["tablas"];
    auditoria: Manifiesto["auditoria"] & { primeraAlterada?: number | null };
  },
  objetosVerificados: { clave: string; ok: boolean }[],
): string[] {
  const dif: string[] = [];
  for (const [tabla, e] of Object.entries(esperado.tablas)) {
    const o = obtenido.tablas[tabla];
    if (!o) dif.push(`Falta la tabla ${tabla}`);
    else if (o.filas !== e.filas) dif.push(`${tabla}: ${o.filas} filas (esperadas ${e.filas})`);
    else if (o.md5 !== e.md5) dif.push(`${tabla}: el contenido no coincide (MD5)`);
  }
  if (obtenido.auditoria.total !== esperado.auditoria.total) {
    dif.push(
      `auditoría: ${obtenido.auditoria.total} registros (esperados ${esperado.auditoria.total})`,
    );
  }
  if (obtenido.auditoria.ultimoHash !== esperado.auditoria.ultimoHash)
    dif.push("auditoría: el último hash no coincide");
  if (obtenido.auditoria.primeraAlterada) {
    dif.push(`auditoría: cadena alterada desde la secuencia ${obtenido.auditoria.primeraAlterada}`);
  }
  for (const o of objetosVerificados)
    if (!o.ok) dif.push(`objeto ${o.clave}: SHA-256 no coincide o falta`);
  return dif;
}

/** Milisegundos hasta la próxima HH:MM en Lima (UTC−5, sin horario de verano). */
export function msHastaProxima(h: number, min: number, ahora = new Date()): number {
  const limaAhora = new Date(ahora.getTime() - 5 * 3600_000);
  const objetivo = new Date(
    Date.UTC(limaAhora.getUTCFullYear(), limaAhora.getUTCMonth(), limaAhora.getUTCDate(), h, min),
  );
  if (objetivo.getTime() <= limaAhora.getTime()) objetivo.setUTCDate(objetivo.getUTCDate() + 1);
  return objetivo.getTime() - limaAhora.getTime();
}
