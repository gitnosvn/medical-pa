/**
 * Registro profesional que se imprime en documentos, recetas y firmas:
 * siglas del colegio + N.° de colegiatura y, si lo tiene, el Registro Nacional
 * de Especialista. Ej.: «CMP35132-RNE28290».
 */
export function registroProfesional(u: {
  colegio?: string | null;
  colegiatura: string | null;
  rne?: string | null;
}): string | null {
  if (!u.colegiatura) return null;
  const colegio = (u.colegio ?? "CMP").trim().toUpperCase();
  const rne = u.rne?.trim();
  return `${colegio}${u.colegiatura.trim()}${rne ? `-RNE${rne}` : ""}`;
}

/**
 * Para mostrar un registro ya guardado. Los registros antiguos solo tienen el
 * número (p. ej. «35132»): se muestran con las siglas por defecto («CMP35132»).
 */
export function mostrarRegistro(guardado: string | null | undefined, colegio = "CMP"): string {
  if (!guardado) return "—";
  return /^\d+$/.test(guardado.trim()) ? `${colegio}${guardado.trim()}` : guardado.trim();
}
