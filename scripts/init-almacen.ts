/**
 * Inicializa Garage (almacén S3) de forma idempotente con su API de
 * administración v2: asigna la distribución del nodo, importa la clave de la
 * aplicación, crea el bucket y otorga permisos de lectura y escritura.
 */
const ADMIN = process.env.GARAGE_ADMIN_URL ?? "http://almacen:3903";
const TOKEN = process.env.GARAGE_ADMIN_TOKEN;
const BUCKET = process.env.S3_BUCKET ?? "adjuntos";
const KEY_ID = process.env.S3_ACCESS_KEY;
const KEY_SECRET = process.env.S3_SECRET_KEY;
/** Capacidad declarada del nodo (no es un límite de disco; orienta la distribución). */
const CAPACIDAD = 100 * 1024 ** 3;

if (!TOKEN || !KEY_ID || !KEY_SECRET) {
  throw new Error("Faltan GARAGE_ADMIN_TOKEN, S3_ACCESS_KEY o S3_SECRET_KEY");
}
if (!/^GK[0-9a-f]{24}$/.test(KEY_ID) || !/^[0-9a-f]{64}$/.test(KEY_SECRET)) {
  throw new Error(
    "Formato de clave S3 no válido para Garage. Regenera .env con `npm run env:init`.",
  );
}

async function api<T>(metodo: "GET" | "POST", ruta: string, cuerpo?: unknown): Promise<T | null> {
  const r = await fetch(`${ADMIN}${ruta}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  if (r.status === 404 || (r.status === 400 && metodo === "GET")) return null;
  if (!r.ok) throw new Error(`${metodo} ${ruta} → ${r.status}: ${await r.text()}`);
  const texto = await r.text();
  return (texto ? JSON.parse(texto) : {}) as T;
}

/** Espera hasta que `listo(respuesta)` sea verdadero (máximo ~60 s). */
async function esperar(ruta: string, listo: (r: Response) => boolean, descripcion: string) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${ADMIN}${ruta}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
      if (listo(r)) return;
    } catch {
      /* aún no responde */
    }
    await new Promise((res) => setTimeout(res, 1000));
  }
  throw new Error(`Garage: tiempo agotado esperando ${descripcion}`);
}

interface Estado {
  nodes: { id: string; role?: unknown }[];
}
interface Distribucion {
  version: number;
  roles: { id: string }[];
}

// La API de administración responde aunque el clúster aún no tenga distribución
// (en ese estado /health devuelve 503, por eso no se usa para esta espera).
await esperar("/v2/GetClusterStatus", (r) => r.ok, "la API de administración");

// 1. Distribución del nodo único.
const estado = await api<Estado>("GET", "/v2/GetClusterStatus");
const nodo = estado?.nodes[0]?.id;
if (!nodo) throw new Error("Garage no informa ningún nodo");
const dist = await api<Distribucion>("GET", "/v2/GetClusterLayout");
if (!dist?.roles.some((r) => r.id === nodo)) {
  await api("POST", "/v2/UpdateClusterLayout", {
    roles: [{ id: nodo, zone: "consultorio", capacity: CAPACIDAD, tags: [] }],
  });
  await api("POST", "/v2/ApplyClusterLayout", { version: (dist?.version ?? 0) + 1 });
  console.info("Garage: distribución aplicada.");
}
// Con la distribución aplicada, /health pasa a 200 (quórum disponible).
await esperar("/health", (r) => r.ok, "quórum del clúster");

// 2. Clave de la aplicación.
if (!(await api("GET", `/v2/GetKeyInfo?id=${KEY_ID}`))) {
  await api("POST", "/v2/ImportKey", {
    accessKeyId: KEY_ID,
    secretAccessKey: KEY_SECRET,
    name: "sistema-clinico",
  });
  console.info("Garage: clave importada.");
}

// 3. Buckets privados (aplicación y, fuera de producción, pruebas) y permisos.
const buckets = [BUCKET, process.env.S3_BUCKET_TEST].filter((b): b is string => !!b);
for (const nombre of buckets) {
  let bucket = await api<{ id: string }>("GET", `/v2/GetBucketInfo?globalAlias=${nombre}`);
  if (!bucket) {
    bucket = await api<{ id: string }>("POST", "/v2/CreateBucket", { globalAlias: nombre });
    console.info(`Garage: bucket "${nombre}" creado.`);
  }
  await api("POST", "/v2/AllowBucketKey", {
    bucketId: bucket!.id,
    accessKeyId: KEY_ID,
    permissions: { read: true, write: true, owner: false },
  });
}
console.info("Almacén listo.");

export {};
