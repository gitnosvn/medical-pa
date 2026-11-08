"use client";

import { useEffect, useId, useState } from "react";
import { clasesBoton } from "@/components/ui/boton";

interface Opcion {
  id: string;
  nhc: string;
  nombre: string;
  documento: string;
}

/**
 * Busca y elige un paciente (por nombre, documento o historia). Envía el id en
 * un campo oculto `name`. Usa /api/busqueda (requiere paciente.leer).
 */
export function SelectorPaciente({
  name = "pacienteId",
  inicial,
  error,
  required,
}: {
  name?: string;
  inicial?: Opcion | null;
  error?: string;
  required?: boolean;
}) {
  const id = useId();
  const [elegido, setElegido] = useState<Opcion | null>(inicial ?? null);
  const [q, setQ] = useState("");
  const [opciones, setOpciones] = useState<Opcion[]>([]);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    if (elegido || q.trim().length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setCargando(true);
      try {
        const r = await fetch(`/api/busqueda?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        const j = (await r.json()) as { pacientes?: Opcion[] };
        setOpciones(j.pacientes ?? []);
      } catch {
        /* búsqueda cancelada */
      } finally {
        setCargando(false);
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, elegido]);

  const visibles = q.trim().length >= 2 ? opciones : [];

  if (elegido) {
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-sm font-medium">Paciente</span>
        <div className="flex min-h-tactil flex-wrap items-center justify-between gap-2 rounded-lg border border-borde-control bg-fondo px-3 py-1">
          <span className="min-w-0 break-words" data-testid="paciente-elegido">
            <span className="font-semibold">{elegido.nombre}</span>{" "}
            <span className="text-sm text-texto-suave">
              {elegido.nhc} · {elegido.documento}
            </span>
          </span>
          <button
            type="button"
            className={clasesBoton("fantasma", "text-sm")}
            onClick={() => {
              setElegido(null);
              setQ("");
            }}
          >
            Cambiar
          </button>
        </div>
        <input type="hidden" name={name} value={elegido.id} />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        Paciente
        {required ? (
          <span className="text-peligro" aria-hidden="true">
            {" *"}
          </span>
        ) : null}
      </label>
      <input
        id={id}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Nombre, documento o historia"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        aria-controls={`${id}-lista`}
        className="min-h-tactil w-full min-w-0 rounded-lg border border-borde-control bg-superficie px-3 text-texto aria-invalid:border-peligro"
      />
      <input type="hidden" name={name} value="" />
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-peligro">
          {error}
        </p>
      ) : null}
      <ul id={`${id}-lista`} aria-label="Pacientes encontrados" className="flex flex-col gap-1">
        {visibles.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              className="flex min-h-tactil w-full flex-col items-start rounded-lg border border-borde px-3 py-1 text-left hover:bg-fondo"
              onClick={() => setElegido(o)}
            >
              <span className="font-medium">{o.nombre}</span>
              <span className="text-sm text-texto-suave">
                {o.nhc} · {o.documento}
              </span>
            </button>
          </li>
        ))}
        {cargando ? <li className="text-sm text-texto-suave">Buscando…</li> : null}
        {!cargando && q.trim().length >= 2 && !visibles.length ? (
          <li className="text-sm text-texto-suave">Sin resultados.</li>
        ) : null}
      </ul>
    </div>
  );
}
