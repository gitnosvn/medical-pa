/**
 * Aviso de alergias al recetar. Es una AYUDA, no un sistema de interacciones:
 * compara las alergias activas del paciente (texto libre) con el principio
 * activo y los grupos del medicamento. Ante la duda, avisa.
 */
import { normalizar as normalizarTexto } from "@/lib/texto";

/** Raíces de texto que identifican cada grupo en la descripción de una alergia. */
export const SINONIMOS_GRUPO: Record<string, string[]> = {
  penicilina: ["penicil", "amoxic", "ampicil", "dicloxac", "oxacil", "betalact", "beta lact"],
  cefalosporina: ["cefal", "cefa", "ceftri", "cefur", "cefix", "betalact", "beta lact"],
  sulfonamida: ["sulfa", "sulfon", "cotrimox", "trimetoprim"],
  aine: [
    "aine",
    "antiinflamatorio no esteroide",
    "antiinflamatorios no esteroide",
    "ibupro",
    "diclofen",
    "naprox",
    "ketorol",
    "aspirin",
    "acetilsalic",
  ],
  salicilato: ["aspirin", "acetilsalic", "salicil"],
  macrolido: ["macrol", "azitro", "claritro", "eritro"],
  quinolona: ["quinol", "ciproflox", "levoflox", "moxiflox"],
  pirazolona: ["metamizol", "dipiron", "pirazol"],
  yodo: ["yodo", "iodo", "contraste"],
};

export interface AlergiaPaciente {
  id: string;
  descripcion: string;
}

export interface MedicamentoReceta {
  orden: number;
  texto: string;
  dci?: string | null;
  grupos?: string[];
}

export interface AvisoAlergia {
  orden: number;
  medicamento: string;
  alergiaId: string;
  alergia: string;
  motivo: string;
}

const palabras = (s: string) =>
  normalizarTexto(s)
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 4);

export function detectarAlergias(
  alergias: AlergiaPaciente[],
  medicamentos: MedicamentoReceta[],
): AvisoAlergia[] {
  const avisos: AvisoAlergia[] = [];
  for (const a of alergias) {
    const textoAlergia = normalizarTexto(a.descripcion);
    const palabrasAlergia = palabras(a.descripcion);
    for (const m of medicamentos) {
      let motivo: string | null = null;
      // 1. El principio activo (o el texto libre) aparece en la alergia, o al revés.
      const palabrasMed = palabras(m.dci || m.texto);
      const coincide = palabrasMed.find(
        (p) =>
          textoAlergia.includes(p.slice(0, 6)) ||
          palabrasAlergia.some((pa) => p.startsWith(pa.slice(0, 6))),
      );
      if (coincide) motivo = `coincide con «${coincide}»`;
      // 2. Un grupo del medicamento aparece en la alergia.
      if (!motivo) {
        for (const g of m.grupos ?? []) {
          const raices = SINONIMOS_GRUPO[g] ?? [normalizarTexto(g)];
          if (raices.some((r) => textoAlergia.includes(r))) {
            motivo = `grupo ${g}`;
            break;
          }
        }
      }
      if (motivo) {
        avisos.push({
          orden: m.orden,
          medicamento: m.texto,
          alergiaId: a.id,
          alergia: a.descripcion,
          motivo,
        });
      }
    }
  }
  return avisos;
}
