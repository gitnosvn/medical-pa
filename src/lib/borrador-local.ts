/**
 * Borrador de atención guardado en el dispositivo cuando no hay conexión
 * (DEC-013). Se cifra con AES-GCM usando una clave derivada de la sesión
 * (el servidor la entrega solo a la sesión activa): con otra sesión ya no se
 * puede leer y se descarta. Se elimina al sincronizar y al cerrar sesión.
 * Solo se usa en el navegador.
 */

const BD = "sistema-clinico";
const ALMACEN = "borradores";

interface Registro {
  iv: Uint8Array<ArrayBuffer>;
  datos: ArrayBuffer;
  guardadoEn: string;
}

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolver, rechazar) => {
    const r = indexedDB.open(BD, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ALMACEN);
    r.onsuccess = () => resolver(r.result);
    r.onerror = () => rechazar(r.error);
  });
}

async function operar<T>(
  modo: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const bd = await abrir();
  try {
    return await new Promise<T>((resolver, rechazar) => {
      const tx = bd.transaction(ALMACEN, modo);
      const req = fn(tx.objectStore(ALMACEN));
      req.onsuccess = () => resolver(req.result);
      req.onerror = () => rechazar(req.error);
    });
  } finally {
    bd.close();
  }
}

/** La clave entregada por el servidor se convierte en una CryptoKey no extraíble. */
async function clave(material: string): Promise<CryptoKey> {
  const bruto = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return crypto.subtle.importKey("raw", bruto, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function guardarBorradorLocal(
  material: string,
  atencionId: string,
  contenido: Record<string, unknown>,
): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const datos = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(atencionId) },
    await clave(material),
    new TextEncoder().encode(JSON.stringify(contenido)),
  );
  const registro: Registro = { iv, datos, guardadoEn: new Date().toISOString() };
  await operar("readwrite", (s) => s.put(registro, atencionId));
}

/** Devuelve el borrador local descifrado, o null si no hay o no se puede descifrar. */
export async function leerBorradorLocal(
  material: string,
  atencionId: string,
): Promise<{ contenido: Record<string, unknown>; guardadoEn: string } | null> {
  const r = await operar<Registro | undefined>("readonly", (s) => s.get(atencionId));
  if (!r) return null;
  try {
    const plano = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: r.iv, additionalData: new TextEncoder().encode(atencionId) },
      await clave(material),
      r.datos,
    );
    return { contenido: JSON.parse(new TextDecoder().decode(plano)), guardadoEn: r.guardadoEn };
  } catch {
    // Otra sesión (otra clave) o datos dañados: no se puede usar.
    await borrarBorradorLocal(atencionId);
    return null;
  }
}

export async function borrarBorradorLocal(atencionId: string): Promise<void> {
  await operar("readwrite", (s) => s.delete(atencionId));
}

/** Al cerrar sesión: elimina todos los borradores locales. */
export async function borrarTodosLosBorradores(): Promise<void> {
  try {
    await operar("readwrite", (s) => s.clear());
  } catch {
    /* sin IndexedDB disponible */
  }
}
