/** Normaliza texto para comparar: sin tildes, en minúsculas y con espacios simples. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Convierte la entrada del usuario en términos seguros para `to_tsquery`,
 * con coincidencia por prefijo (`termino:*`). Elimina operadores y símbolos.
 */
export function terminosTsquery(texto: string): string | null {
  const terms = normalizar(texto)
    .split(" ")
    .map((t) => t.replace(/[^a-z0-9]/g, ""))
    .filter((t) => t.length > 0)
    .slice(0, 8);
  if (terms.length === 0) return null;
  return terms.map((t) => `${t}:*`).join(" & ");
}
