"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { Boton, clasesBoton } from "@/components/ui/boton";
import { Campo } from "@/components/ui/campo";
import { AreaTexto, AvisoFormulario, BotonEnviar, Casilla } from "@/components/ui/formulario";
import type { LineaReceta } from "@/server/datos/recetas";
import {
  accionAplicarPlantilla,
  accionEmitirReceta,
  accionGuardarPlantillaReceta,
  accionGuardarReceta,
} from "../acciones";

interface Med {
  id: string;
  dci: string;
  nombreComercial: string | null;
  concentracion: string;
  forma: string;
  viaDefecto: string | null;
}

const textoMed = (m: Med) =>
  `${m.dci}${m.nombreComercial ? ` (${m.nombreComercial})` : ""} ${m.concentracion} · ${m.forma}`;

const lineaVacia = (texto: string, med?: Med): LineaReceta => ({
  medicamentoId: med?.id ?? null,
  medicamentoTexto: texto,
  dosis: "",
  frecuencia: "",
  via: med?.viaDefecto ?? "",
  duracion: "",
  cantidad: "",
  indicaciones: "",
});

function BuscadorMedicamento({ onElegir }: { onElegir: (l: LineaReceta) => void }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Med[]>([]);
  const visibles = q.trim().length >= 2 ? res : [];
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) return;
    const h = setTimeout(async () => {
      const r = await fetch(`/api/medicamentos?q=${encodeURIComponent(t)}`, { cache: "no-store" });
      if (r.ok) setRes(await r.json());
    }, 150);
    return () => clearTimeout(h);
  }, [q]);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        Agregar medicamento
      </label>
      <input
        id={id}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Principio activo o nombre (ej.: paracetamol)"
        className="min-h-tactil w-full min-w-0 rounded-lg border border-borde-control bg-superficie px-3"
      />
      {visibles.length || q.trim().length >= 2 ? (
        <ul
          className="max-h-72 overflow-y-auto rounded-lg border border-borde"
          aria-label="Medicamentos"
        >
          {visibles.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="flex min-h-tactil w-full items-center px-3 py-2 text-left hover:bg-primario-suave"
                onClick={() => {
                  onElegir(lineaVacia(textoMed(m), m));
                  setQ("");
                }}
              >
                {textoMed(m)}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className="flex min-h-tactil w-full items-center px-3 py-2 text-left text-primario hover:bg-primario-suave"
              onClick={() => {
                onElegir(lineaVacia(q.trim()));
                setQ("");
              }}
            >
              Usar «{q.trim()}» como texto libre
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}

export function EditorReceta({
  id,
  lineasIniciales,
  indicacionesIniciales,
  plantillas,
  puedeEmitir,
}: {
  id: string;
  lineasIniciales: LineaReceta[];
  indicacionesIniciales: string;
  plantillas: { id: string; nombre: string }[];
  puedeEmitir: boolean;
}) {
  const router = useRouter();
  const [lineas, setLineas] = useState<LineaReceta[]>(lineasIniciales);
  const [indicaciones, setIndicaciones] = useState(indicacionesIniciales);
  const [aviso, setAviso] = useState<{
    error?: string;
    mensaje?: string;
    campos?: Record<string, string>;
  }>({});
  const [guardando, iniciar] = useTransition();
  const sucio = useRef(false);

  // Autoguardado 1,5 s después del último cambio.
  useEffect(() => {
    if (!sucio.current) return;
    const t = setTimeout(() => guardar(false), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineas, indicaciones]);

  function cambiar(nuevas: LineaReceta[]) {
    sucio.current = true;
    setLineas(nuevas);
  }

  function guardar(refrescar = true) {
    return new Promise<boolean>((resolver) =>
      iniciar(async () => {
        const r = await accionGuardarReceta(id, {
          indicacionesGenerales: indicaciones,
          lineas: lineas.map((l) => ({
            ...l,
            medicamentoId: l.medicamentoId ?? "",
          })) as LineaReceta[],
        });
        if (r.error) {
          setAviso({ error: r.error, campos: r.campos });
          resolver(false);
        } else {
          sucio.current = false;
          setAviso({ mensaje: "Guardado." });
          if (refrescar) router.refresh();
          resolver(true);
        }
      }),
    );
  }

  const actualizar = (i: number, campo: keyof LineaReceta, valor: string) =>
    cambiar(lineas.map((l, j) => (j === i ? { ...l, [campo]: valor } : l)));
  const mover = (i: number, d: -1 | 1) => {
    const n = [...lineas];
    const [x] = n.splice(i, 1);
    n.splice(i + d, 0, x!);
    cambiar(n);
  };

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-3" aria-label="Medicamentos de la receta">
        {lineas.map((l, i) => {
          const err = (c: string) => aviso.campos?.[`lineas.${i}.${c}`];
          return (
            <li
              key={i}
              className="rounded-xl border border-borde bg-superficie p-3"
              data-testid="linea-receta"
            >
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 font-semibold break-words">
                  {i + 1}. {l.medicamentoTexto}
                </p>
                <div className="flex gap-1">
                  <Boton
                    variante="fantasma"
                    aria-label="Subir"
                    disabled={i === 0}
                    onClick={() => mover(i, -1)}
                  >
                    ↑
                  </Boton>
                  <Boton
                    variante="fantasma"
                    aria-label="Bajar"
                    disabled={i === lineas.length - 1}
                    onClick={() => mover(i, 1)}
                  >
                    ↓
                  </Boton>
                  <Boton
                    variante="fantasma"
                    aria-label={`Quitar ${l.medicamentoTexto}`}
                    onClick={() => cambiar(lineas.filter((_, j) => j !== i))}
                  >
                    Quitar
                  </Boton>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <Campo
                  etiqueta="Dosis"
                  value={l.dosis}
                  required
                  error={err("dosis")}
                  placeholder="1 tableta"
                  onChange={(e) => actualizar(i, "dosis", e.target.value)}
                />
                <Campo
                  etiqueta="Frecuencia"
                  value={l.frecuencia}
                  required
                  error={err("frecuencia")}
                  placeholder="cada 8 horas"
                  onChange={(e) => actualizar(i, "frecuencia", e.target.value)}
                />
                <Campo
                  etiqueta="Duración"
                  value={l.duracion}
                  required
                  error={err("duracion")}
                  placeholder="5 días"
                  onChange={(e) => actualizar(i, "duracion", e.target.value)}
                />
                <Campo
                  etiqueta="Vía"
                  value={l.via ?? ""}
                  onChange={(e) => actualizar(i, "via", e.target.value)}
                />
                <Campo
                  etiqueta="Cantidad"
                  value={l.cantidad ?? ""}
                  onChange={(e) => actualizar(i, "cantidad", e.target.value)}
                />
                <Campo
                  etiqueta="Indicaciones"
                  value={l.indicaciones ?? ""}
                  placeholder="Después de los alimentos"
                  onChange={(e) => actualizar(i, "indicaciones", e.target.value)}
                />
              </div>
            </li>
          );
        })}
      </ol>
      {!lineas.length ? <p className="text-texto-suave">Aún no hay medicamentos.</p> : null}

      <BuscadorMedicamento onElegir={(l) => cambiar([...lineas, l])} />

      {plantillas.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Plantillas:</span>
          {plantillas.map((p) => (
            <Boton
              key={p.id}
              variante="secundario"
              className="text-sm"
              onClick={async () => {
                if (sucio.current && !(await guardar(false))) return;
                const r = await accionAplicarPlantilla(id, p.id);
                if (r.error) setAviso({ error: r.error });
                else window.location.reload();
              }}
            >
              {p.nombre}
            </Boton>
          ))}
        </div>
      ) : null}

      <AreaTexto
        etiqueta="Indicaciones generales"
        value={indicaciones}
        onChange={(e) => {
          sucio.current = true;
          setIndicaciones(e.target.value);
        }}
        rows={3}
      />

      <div aria-live="polite">
        <AvisoFormulario error={aviso.error} />
        {!aviso.error ? (
          <p className="text-sm text-texto-suave">
            {guardando ? "Guardando…" : (aviso.mensaje ?? "")}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Boton variante="secundario" onClick={() => guardar()} disabled={guardando}>
          Guardar borrador
        </Boton>
        <GuardarPlantilla id={id} antes={() => guardar(false)} />
        {puedeEmitir ? (
          <Emitir id={id} antes={() => guardar(false)} hayLineas={lineas.length > 0} />
        ) : null}
      </div>
    </div>
  );
}

function GuardarPlantilla({ id, antes }: { id: string; antes: () => Promise<boolean> }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [estado, enviar] = useActionState(accionGuardarPlantillaReceta.bind(null, id), {});
  return (
    <>
      <button
        type="button"
        className={clasesBoton("secundario")}
        onClick={async () => {
          if (await antes()) dlg.current?.showModal();
        }}
      >
        Guardar como plantilla
      </button>
      <dialog
        ref={dlg}
        className="m-auto w-[min(100%-2rem,28rem)] rounded-xl bg-superficie p-4 backdrop:bg-black/40"
      >
        <form action={enviar} className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Guardar como plantilla</h2>
          <Campo
            etiqueta="Nombre de la plantilla"
            name="nombre"
            required
            error={estado.campos?.nombre}
          />
          <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={clasesBoton("secundario")}
              onClick={() => dlg.current?.close()}
            >
              Cerrar
            </button>
            <BotonEnviar>Guardar</BotonEnviar>
          </div>
        </form>
      </dialog>
    </>
  );
}

function Emitir({
  id,
  antes,
  hayLineas,
}: {
  id: string;
  antes: () => Promise<boolean>;
  hayLineas: boolean;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [estado, enviar] = useActionState(accionEmitirReceta.bind(null, id), {});
  useEffect(() => {
    if (estado.ok) {
      dlg.current?.close();
      router.refresh();
    }
  }, [estado, router]);
  const alergias = estado.campos?.alergias;
  return (
    <>
      <button
        type="button"
        className={clasesBoton("primario")}
        disabled={!hayLineas}
        data-testid="emitir-receta"
        onClick={async () => {
          if (await antes()) dlg.current?.showModal();
        }}
      >
        Emitir receta
      </button>
      <dialog
        ref={dlg}
        aria-labelledby={`emitir-${id}`}
        className="m-auto w-[min(100%-2rem,32rem)] rounded-xl bg-superficie p-4 backdrop:bg-black/40"
      >
        <form action={enviar} className="flex flex-col gap-3">
          <h2 id={`emitir-${id}`} className="text-lg font-semibold">
            Emitir receta
          </h2>
          <p className="text-texto-suave">
            Se asigna un número correlativo y un sello de integridad. Después no se puede modificar,
            solo anular.
          </p>
          {alergias ? (
            <div
              role="alert"
              className="rounded-lg border-2 border-peligro bg-peligro-suave p-3 text-peligro"
            >
              <p className="font-semibold">Posible alergia</p>
              <p className="text-texto">{alergias}</p>
            </div>
          ) : null}
          {alergias ? (
            <>
              <Casilla
                name="confirmarAlergias"
                etiqueta="Confirmo que quiero emitirla igualmente"
                required
              />
              <AreaTexto
                etiqueta="Justificación (queda registrada)"
                name="justificacion"
                required
                minLength={5}
                error={estado.campos?.justificacion}
              />
            </>
          ) : null}
          <AvisoFormulario error={alergias ? undefined : estado.error} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={clasesBoton("secundario")}
              onClick={() => dlg.current?.close()}
            >
              Volver
            </button>
            <BotonEnviar pendiente="Emitiendo…">
              {alergias ? "Emitir pese al aviso" : "Emitir"}
            </BotonEnviar>
          </div>
        </form>
      </dialog>
    </>
  );
}
