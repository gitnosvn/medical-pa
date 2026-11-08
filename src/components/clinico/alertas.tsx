import { IconoAlerta } from "@/components/ui/iconos";

interface Alerta {
  id: string;
  tipo: string;
  descripcion: string;
  severidad: string | null;
}

/**
 * Alergias y riesgos activos. Siempre visibles: en iPhone y tableta quedan
 * fijos bajo la barra superior al desplazarse. Si no hay alergias registradas
 * se indica explícitamente (no es lo mismo que "no alérgico").
 */
export function AlertasPaciente({ alertas, fija = true }: { alertas: Alerta[]; fija?: boolean }) {
  const alergias = alertas.filter((a) => a.tipo === "ALERGIA");
  const riesgos = alertas.filter((a) => a.tipo === "RIESGO");
  const hay = alertas.length > 0;
  return (
    <section
      aria-label="Alertas clínicas"
      data-testid="alertas-paciente"
      className={`${fija ? "sticky top-14 z-10" : ""} -mx-4 mb-4 border-y-2 px-4 py-2 md:mx-0 md:rounded-lg md:border-2 ${
        hay ? "border-peligro bg-peligro-suave" : "border-borde bg-superficie"
      }`}
    >
      <div className="flex items-start gap-2">
        <IconoAlerta className={`mt-0.5 shrink-0 ${hay ? "text-peligro" : "text-texto-suave"}`} />
        <div className="min-w-0 text-sm">
          <p className={`font-semibold ${hay ? "text-peligro" : ""}`}>
            {alergias.length ? "Alergias: " : "Alergias: no registradas"}
            {alergias.map((a, i) => (
              <span key={a.id} className="font-semibold">
                {i > 0 ? "; " : ""}
                {a.descripcion}
                {a.severidad ? ` (${a.severidad.toLowerCase()})` : ""}
              </span>
            ))}
          </p>
          {riesgos.length ? (
            <p className="font-medium text-texto">
              Riesgos:{" "}
              {riesgos.map((r, i) => (
                <span key={r.id}>
                  {i > 0 ? "; " : ""}
                  {r.descripcion}
                </span>
              ))}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
