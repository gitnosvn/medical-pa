/**
 * Convierte FormData en objeto: "responsable.nombre" → { responsable: { nombre } };
 * los campos "x[]" se agrupan en listas; los valores "on" de casillas → true.
 */
export function formAObjeto(fd: FormData): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (const [claveCruda, valor] of fd.entries()) {
    if (typeof valor !== "string" || claveCruda.startsWith("$ACTION")) continue;
    const lista = claveCruda.endsWith("[]");
    const clave = lista ? claveCruda.slice(0, -2) : claveCruda;
    const partes = clave.split(".");
    let nodo = obj;
    partes.slice(0, -1).forEach((p) => {
      nodo[p] ??= {};
      nodo = nodo[p] as Record<string, unknown>;
    });
    const hoja = partes[partes.length - 1]!;
    const v = valor === "on" ? true : valor;
    if (lista) ((nodo[hoja] ??= []) as unknown[]).push(v);
    else nodo[hoja] = v;
  }
  return obj;
}
