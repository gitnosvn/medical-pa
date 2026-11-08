"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ResultadoGlobal } from "@/server/datos/busqueda-global";

interface Item {
  clave: string;
  href: string;
  titulo: string;
  subtitulo: string;
}

const ORIGEN = { diagnostico: "Diagnóstico", atencion: "Atención", antecedente: "Antecedente" };

/** Búsqueda global con resultados filtrados por permisos en el servidor. */
export function BusquedaGlobal({ alNavegar }: { alNavegar: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [ultimo, setUltimo] = useState<ResultadoGlobal | null>(null);
  const [cargando, setCargando] = useState(false);
  const [activo, setActivo] = useState(0);
  const control = useRef<AbortController | null>(null);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) return;
    const temporizador = setTimeout(async () => {
      control.current?.abort();
      control.current = new AbortController();
      setCargando(true);
      try {
        const r = await fetch(`/api/busqueda?q=${encodeURIComponent(t)}`, {
          signal: control.current.signal,
          cache: "no-store",
        });
        if (r.ok) {
          setUltimo((await r.json()) as ResultadoGlobal);
          setActivo(0);
        }
      } catch {
        /* petición cancelada */
      } finally {
        setCargando(false);
      }
    }, 180);
    return () => clearTimeout(temporizador);
  }, [q]);

  // Resultados derivados de la consulta actual (sin setState síncrono en efectos).
  const res = q.trim().length >= 2 ? ultimo : null;

  const items: Item[] = [
    ...(res?.pacientes ?? []).map((p) => ({
      clave: `p-${p.id}`,
      href: `/pacientes/${p.id}`,
      titulo: p.nombre,
      subtitulo: `${p.nhc} · ${p.documento}`,
    })),
    ...(res?.clinicos ?? []).map((c, i) => ({
      clave: `c-${i}-${c.atencionId ?? c.pacienteId}`,
      href: c.atencionId
        ? `/atenciones/${c.atencionId}`
        : `/pacientes/${c.pacienteId}?tab=antecedentes`,
      titulo: `${c.nombre} · ${ORIGEN[c.origen]}${c.fecha ? ` ${c.fecha}` : ""}`,
      subtitulo: c.fragmento,
    })),
  ];

  const ir = (href: string) => {
    alNavegar();
    setQ("");
    router.push(href as "/hoy");
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="area-segura-x flex items-center gap-2 border-b border-borde py-2">
        <label htmlFor="busqueda-global" className="sr-only">
          Buscar por nombre, documento, historia, teléfono, diagnóstico, medicamento o texto clínico
        </label>
        <input
          id="busqueda-global"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActivo((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActivo((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && items[activo]) {
              e.preventDefault();
              ir(items[activo].href);
            }
          }}
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls="resultados-busqueda"
          aria-activedescendant={items[activo] ? `res-${items[activo].clave}` : undefined}
          placeholder="Nombre, DNI, N.º historia, teléfono, diagnóstico…"
          className="min-h-tactil w-full min-w-0 bg-transparent outline-none"
        />
      </div>
      <div className="min-h-0 overflow-y-auto">
        <p className="sr-only" aria-live="polite">
          {cargando ? "Buscando" : res ? `${items.length} resultados` : ""}
        </p>
        {items.length > 0 ? (
          <ul id="resultados-busqueda" role="listbox" aria-label="Resultados" className="py-1">
            {items.map((it, i) => (
              <li
                key={it.clave}
                id={`res-${it.clave}`}
                role="option"
                aria-selected={i === activo}
                className={`area-segura-x flex min-h-tactil cursor-pointer flex-col justify-center py-2 ${i === activo ? "bg-primario-suave" : "hover:bg-fondo"}`}
                onMouseEnter={() => setActivo(i)}
                onClick={() => ir(it.href)}
              >
                <span className="font-medium">{it.titulo}</span>
                <span className="truncate text-sm text-texto-suave">{it.subtitulo}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="area-segura-x py-6 text-center text-texto-suave">
            {q.trim().length < 2
              ? "Escribe al menos 2 caracteres. Ignora tildes y tolera errores."
              : cargando
                ? "Buscando…"
                : "Sin resultados."}
          </p>
        )}
        {res?.clinicoRestringido && q.trim().length >= 2 ? (
          <p className="area-segura-x pb-3 text-sm text-texto-suave">
            Tu rol no incluye búsqueda en texto clínico.
          </p>
        ) : null}
      </div>
    </div>
  );
}
