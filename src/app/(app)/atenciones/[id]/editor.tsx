"use client";

import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";
import { Boton } from "@/components/ui/boton";
import { Campo } from "@/components/ui/campo";
import { AreaTexto, AvisoFormulario, Selector } from "@/components/ui/formulario";
import { borrarBorradorLocal, guardarBorradorLocal, leerBorradorLocal } from "@/lib/borrador-local";
import { formAObjeto } from "@/lib/formulario";
import type { ContenidoFirmado, DiagnosticoVista } from "@/server/datos/atenciones";
import {
  accionAgregarDiagnostico,
  accionCorregir,
  accionFirmar,
  accionGuardarBorrador,
  accionQuitarDiagnostico,
} from "../acciones";

const TIPO_DX: [string, string][] = [
  ["P", "Presuntivo"],
  ["D", "Definitivo"],
  ["R", "Repetitivo"],
];

function imc(peso?: number | null, talla?: number | null) {
  if (!peso || !talla) return null;
  return Math.round((peso / (talla / 100) ** 2) * 10) / 10;
}

/** Bloque numerado de la consulta (mismo aspecto en borrador y corrección). */
export function SeccionConsulta({
  id,
  titulo,
  children,
  onInput,
}: {
  id: string;
  titulo: string;
  children: ReactNode;
  onInput?: () => void;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-titulo`}
      className="flex min-w-0 scroll-mt-32 flex-col gap-4 rounded-xl border border-borde bg-superficie p-4"
      onInput={onInput}
    >
      <h2 id={`${id}-titulo`} className="text-lg font-semibold">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/**
 * Campos de la atención (compartidos por el borrador y la corrección), en el
 * orden de la consulta: 1. historia clínica y exploración, 2. diagnóstico,
 * 3. tratamiento, 4. receta y, al final, el seguimiento. Con `form`, los
 * campos se asocian a ese formulario aunque estén fuera de él (así la receta,
 * que tiene sus propios formularios, puede ir justo después del tratamiento).
 */
export function CamposAtencion({
  c,
  error,
  onCambio,
  form,
  diagnosticos,
  receta,
}: {
  c: ContenidoFirmado;
  error?: Record<string, string>;
  onCambio?: () => void;
  form?: string;
  diagnosticos?: ReactNode;
  receta?: ReactNode;
}) {
  const sv = c.signosVitales ?? {};
  const [peso, setPeso] = useState<string>(sv.peso?.toString() ?? "");
  const [talla, setTalla] = useState<string>(sv.talla?.toString() ?? "");
  const valorImc = imc(Number(peso) || null, Number(talla) || null);
  const n = (k: keyof NonNullable<ContenidoFirmado["signosVitales"]>) => sv[k]?.toString() ?? "";
  return (
    <div className="flex flex-col gap-6">
      <SeccionConsulta id="historia" titulo="1. Historia clínica y exploración" onInput={onCambio}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Selector
            etiqueta="Tipo de atención"
            name="tipo"
            form={form}
            defaultValue={c.tipo}
            opciones={[
              ["CONSULTA", "Consulta"],
              ["CONTROL", "Control"],
            ]}
            onChange={onCambio}
          />
          <Campo
            etiqueta="Tiempo de enfermedad"
            name="tiempoEnfermedad"
            form={form}
            defaultValue={c.tiempoEnfermedad ?? ""}
            placeholder="Ej.: 3 días"
          />
        </div>
        <AreaTexto
          etiqueta="Motivo de consulta"
          name="motivo"
          form={form}
          defaultValue={c.motivo ?? ""}
          rows={2}
          required
          error={error?.motivo}
        />
        <AreaTexto
          etiqueta="Relato / anamnesis"
          name="anamnesis"
          form={form}
          defaultValue={c.anamnesis ?? ""}
          rows={4}
        />

        <fieldset className="min-w-0">
          <legend className="mb-2 font-semibold">Signos vitales</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["PA sistólica (mmHg)", "paSistolica"],
                ["PA diastólica (mmHg)", "paDiastolica"],
                ["FC (lpm)", "fc"],
                ["FR (rpm)", "fr"],
                ["Temperatura (°C)", "temperatura"],
                ["Saturación O₂ (%)", "saturacion"],
              ] as const
            ).map(([etiqueta, k]) => (
              <Campo
                key={k}
                etiqueta={etiqueta}
                name={`signosVitales.${k}`}
                form={form}
                tipo="importe"
                placeholder=""
                defaultValue={n(k)}
              />
            ))}
            <Campo
              etiqueta="Peso (kg)"
              name="signosVitales.peso"
              form={form}
              tipo="importe"
              placeholder=""
              value={peso}
              onChange={(e) => setPeso(e.target.value)}
            />
            <Campo
              etiqueta="Talla (cm)"
              name="signosVitales.talla"
              form={form}
              tipo="importe"
              placeholder=""
              value={talla}
              onChange={(e) => setTalla(e.target.value)}
            />
          </div>
          <p className="mt-2 text-sm text-texto-suave" aria-live="polite">
            IMC (calculado): {valorImc ?? "—"}
          </p>
        </fieldset>
        <AreaTexto
          etiqueta="Funciones biológicas"
          name="funcionesBiologicas"
          form={form}
          defaultValue={c.funcionesBiologicas ?? ""}
          rows={2}
          placeholder="Apetito, sed, sueño, orina, deposiciones…"
        />
        <AreaTexto
          etiqueta="Examen físico"
          name="examenFisico"
          form={form}
          defaultValue={c.examenFisico ?? ""}
          rows={4}
        />
      </SeccionConsulta>

      {diagnosticos}

      <SeccionConsulta id="tratamiento" titulo="3. Tratamiento" onInput={onCambio}>
        <AreaTexto
          etiqueta="Plan de trabajo / tratamiento"
          name="plan"
          form={form}
          defaultValue={c.plan ?? ""}
          rows={4}
        />
        <AreaTexto
          etiqueta="Indicaciones al paciente"
          name="indicaciones"
          form={form}
          defaultValue={c.indicaciones ?? ""}
          rows={3}
        />
      </SeccionConsulta>

      {receta ? (
        <SeccionConsulta id="receta" titulo="4. Receta">
          {receta}
        </SeccionConsulta>
      ) : null}

      <SeccionConsulta id="seguimiento" titulo="Seguimiento" onInput={onCambio}>
        <Campo
          etiqueta="Próxima cita (opcional)"
          name="proximaCita"
          form={form}
          tipo="fecha"
          defaultValue={c.proximaCita ?? ""}
        />
      </SeccionConsulta>
    </div>
  );
}

/** Buscador del catálogo CIE-10 (código o descripción, sin tildes). */
function BuscadorCie10({
  onElegir,
}: {
  onElegir: (c: { codigo: string; descripcion: string }, tipo: "P" | "D" | "R") => void;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [tipo, setTipo] = useState<"P" | "D" | "R">("P");
  const [ultimo, setRes] = useState<{ codigo: string; descripcion: string }[]>([]);
  const res = q.trim() ? ultimo : [];
  useEffect(() => {
    const t = q.trim();
    if (!t) return;
    const h = setTimeout(async () => {
      const r = await fetch(`/api/cie10?q=${encodeURIComponent(t)}`, { cache: "no-store" });
      if (r.ok) setRes(await r.json());
    }, 150);
    return () => clearTimeout(h);
  }, [q]);
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_12rem]">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${id}-q`} className="text-sm font-medium">
            Buscar diagnóstico CIE-10
          </label>
          <input
            id={`${id}-q`}
            type="search"
            enterKeyHint="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Código o descripción (ej.: J06, faringitis)"
            className="min-h-tactil w-full min-w-0 rounded-lg border border-borde-control bg-superficie px-3"
            autoComplete="off"
          />
        </div>
        <Selector
          etiqueta="Tipo"
          name="_tipoDx"
          opciones={TIPO_DX}
          value={tipo}
          onChange={(e) => setTipo(e.target.value as "P")}
        />
      </div>
      {res.length ? (
        <ul
          className="max-h-64 overflow-y-auto rounded-lg border border-borde"
          aria-label="Resultados CIE-10"
        >
          {res.map((c) => (
            <li key={c.codigo}>
              <button
                type="button"
                className="flex min-h-tactil w-full items-center gap-3 px-3 py-2 text-left hover:bg-primario-suave"
                onClick={() => {
                  onElegir(c, tipo);
                  setQ("");
                  setRes([]);
                }}
              >
                <span className="w-16 shrink-0 font-mono font-semibold">{c.codigo}</span>
                <span className="min-w-0">{c.descripcion}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ListaDx({
  dx,
  onQuitar,
}: {
  dx: DiagnosticoVista[];
  onQuitar?: (d: DiagnosticoVista, i: number) => void;
}) {
  if (!dx.length) return <p className="text-texto-suave">Sin diagnósticos.</p>;
  return (
    <ol className="flex flex-col gap-2" aria-label="Diagnósticos">
      {dx.map((d, i) => (
        <li
          key={d.id ?? `${d.cie10}-${i}`}
          className="flex items-start justify-between gap-2 rounded-lg border border-borde p-2"
        >
          <span className="min-w-0">
            <span className="font-mono font-semibold">{d.cie10}</span> {d.descripcion}{" "}
            <span className="text-sm text-texto-suave">
              ({TIPO_DX.find(([k]) => k === d.tipo)?.[1]})
            </span>
          </span>
          {onQuitar ? (
            <Boton
              variante="fantasma"
              aria-label={`Quitar ${d.cie10}`}
              onClick={() => onQuitar(d, i)}
            >
              Quitar
            </Boton>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

type EstadoGuardado = {
  tipo: "inactivo" | "pendiente" | "guardando" | "guardado" | "error" | "local";
  texto?: string;
};

/** Editor del borrador con autoguardado en el servidor y firma. */
export function EditorBorrador({
  atencionId,
  contenido,
  diagnosticos,
  puedeFirmar,
  claveLocal,
  receta,
}: {
  atencionId: string;
  contenido: ContenidoFirmado;
  diagnosticos: DiagnosticoVista[];
  puedeFirmar: boolean;
  /** Clave derivada de la sesión para el borrador cifrado sin conexión (DEC-013). */
  claveLocal: string;
  /** Sección de receta (servidor), mostrada justo después del tratamiento. */
  receta?: ReactNode;
}) {
  const router = useRouter();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sucio = useRef(false);
  const [guardado, setGuardado] = useState<EstadoGuardado>({ tipo: "inactivo" });
  const [errores, setErrores] = useState<{ error?: string; campos?: Record<string, string> }>({});
  const [firmando, iniciarFirma] = useTransition();
  const dlgFirma = useRef<HTMLDialogElement>(null);
  const [recuperable, setRecuperable] = useState<{
    entradas: [string, string][];
    guardadoEn: string;
  } | null>(null);

  /** Sin conexión: guarda el formulario cifrado en el dispositivo. */
  const guardarLocal = useCallback(async () => {
    if (!form.current) return;
    const entradas = [...new FormData(form.current).entries()].filter(
      (e): e is [string, string] => typeof e[1] === "string",
    );
    try {
      await guardarBorradorLocal(claveLocal, atencionId, { entradas });
      setGuardado({
        tipo: "local",
        texto: "Sin conexión · guardado cifrado en este dispositivo; se enviará al reconectar",
      });
    } catch {
      setGuardado({ tipo: "error", texto: "Sin conexión y sin almacenamiento local disponible" });
    }
  }, [atencionId, claveLocal]);

  const guardar = useCallback(async (): Promise<boolean> => {
    clearTimeout(temporizador.current);
    if (!form.current) return false;
    sucio.current = false;
    setGuardado({ tipo: "guardando" });
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      sucio.current = true;
      await guardarLocal();
      return false;
    }
    let r: Awaited<ReturnType<typeof accionGuardarBorrador>>;
    try {
      r = await accionGuardarBorrador(atencionId, formAObjeto(new FormData(form.current)));
    } catch {
      // Fallo de red: el borrador queda cifrado en el dispositivo.
      sucio.current = true;
      await guardarLocal();
      return false;
    }
    if (r.error) {
      sucio.current = true;
      setGuardado({ tipo: "error", texto: r.error });
      setErrores({ error: r.error, campos: r.campos });
      return false;
    }
    setErrores({});
    void borrarBorradorLocal(atencionId).catch(() => {});
    const hora = r.guardadoEn
      ? new Date(r.guardadoEn).toLocaleTimeString("es-PE", {
          timeZone: "America/Lima",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      : "";
    setGuardado({ tipo: "guardado", texto: `Guardado en el servidor ${hora}` });
    return true;
  }, [atencionId, guardarLocal]);

  // Al recuperar la conexión se envía lo pendiente.
  useEffect(() => {
    const enLinea = () => {
      if (sucio.current) void guardar();
    };
    window.addEventListener("online", enLinea);
    return () => window.removeEventListener("online", enLinea);
  }, [guardar]);

  // ¿Quedó un borrador local de una interrupción anterior (misma sesión)?
  useEffect(() => {
    let vivo = true;
    leerBorradorLocal(claveLocal, atencionId)
      .then((b) => {
        const entradas = b?.contenido.entradas as [string, string][] | undefined;
        if (vivo && b && Array.isArray(entradas))
          setRecuperable({ entradas, guardadoEn: b.guardadoEn });
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [atencionId, claveLocal]);

  const recuperar = () => {
    if (!form.current || !recuperable) return;
    for (const [k, v] of recuperable.entradas) {
      const campo = form.current.elements.namedItem(k);
      if (campo && "value" in campo) (campo as unknown as HTMLInputElement).value = v;
    }
    setRecuperable(null);
    sucio.current = true;
    void guardar();
  };

  const programar = useCallback(() => {
    sucio.current = true;
    setGuardado({ tipo: "pendiente", texto: "Cambios sin guardar…" });
    clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => void guardar(), 1500);
  }, [guardar]);

  // Ctrl/⌘+S guarda; aviso al salir con cambios sin guardar.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void guardar();
      }
    };
    const salir = (e: BeforeUnloadEvent) => {
      if (sucio.current) e.preventDefault();
    };
    window.addEventListener("keydown", tecla);
    window.addEventListener("beforeunload", salir);
    return () => {
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("beforeunload", salir);
    };
  }, [guardar]);

  // Otro formulario de la página (p. ej. «Crear receta») guarda antes lo pendiente.
  useEffect(() => {
    const otroEnvio = (e: SubmitEvent) => {
      if (e.target !== form.current && sucio.current) void guardar();
    };
    document.addEventListener("submit", otroEnvio, true);
    return () => document.removeEventListener("submit", otroEnvio, true);
  }, [guardar]);

  // Guarda al ocultar la pestaña (cambio de app en iPhone, bloqueo de pantalla).
  useEffect(() => {
    const visibilidad = () => {
      if (document.visibilityState === "hidden" && sucio.current) void guardar();
    };
    document.addEventListener("visibilitychange", visibilidad);
    return () => document.removeEventListener("visibilitychange", visibilidad);
  }, [guardar]);

  const agregarDx = async (c: { codigo: string; descripcion: string }, tipo: "P" | "D" | "R") => {
    const r = await accionAgregarDiagnostico(atencionId, { cie10: c.codigo, tipo });
    if (r.error) setErrores({ error: r.error });
    else router.refresh();
  };

  return (
    <div className="flex flex-col gap-6">
      {recuperable ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border-2 border-aviso bg-aviso-suave p-3"
          data-testid="borrador-local"
        >
          <p className="font-semibold text-aviso">
            Hay cambios guardados en este dispositivo sin enviar (
            {new Date(recuperable.guardadoEn).toLocaleString("es-PE", { timeZone: "America/Lima" })}
            ).
          </p>
          <div className="flex flex-wrap gap-2">
            <Boton onClick={recuperar}>Recuperar y enviar</Boton>
            <Boton
              variante="secundario"
              onClick={() => {
                void borrarBorradorLocal(atencionId);
                setRecuperable(null);
              }}
            >
              Descartar
            </Boton>
          </div>
        </div>
      ) : null}
      {/* Los campos se asocian a este formulario con el atributo «form». */}
      <form
        ref={form}
        id={formId}
        aria-label="Atención clínica"
        className="hidden"
        onSubmit={(e) => {
          e.preventDefault();
          void guardar();
        }}
      />
      <CamposAtencion
        c={contenido}
        error={errores.campos}
        onCambio={programar}
        form={formId}
        receta={receta}
        diagnosticos={
          <SeccionConsulta id="diagnostico" titulo="2. Diagnóstico (CIE-10)">
            {errores.campos?.diagnosticos ? (
              <p className="font-medium text-peligro">{errores.campos.diagnosticos}</p>
            ) : null}
            <ListaDx
              dx={diagnosticos}
              onQuitar={async (d) => {
                if (d.id) {
                  await accionQuitarDiagnostico(atencionId, d.id);
                  router.refresh();
                }
              }}
            />
            <BuscadorCie10 onElegir={agregarDx} />
          </SeccionConsulta>
        }
      />

      <AvisoFormulario error={errores.error} />

      {/* Barra de acciones al alcance del pulgar */}
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 flex flex-wrap items-center gap-2 border-t border-borde bg-superficie px-4 py-2 lg:bottom-0 lg:mx-0 lg:rounded-xl lg:border">
        <p
          className="mr-auto text-sm text-texto-suave"
          role="status"
          aria-live="polite"
          data-testid="estado-guardado"
        >
          {guardado.tipo === "guardando" ? "Guardando…" : (guardado.texto ?? "Borrador")}
        </p>
        <Boton
          variante="secundario"
          onClick={() => void guardar()}
          aria-keyshortcuts="Control+S Meta+S"
        >
          Guardar
        </Boton>
        {puedeFirmar ? (
          <Boton
            disabled={firmando}
            onClick={async () => {
              if (await guardar()) dlgFirma.current?.showModal();
            }}
          >
            Firmar
          </Boton>
        ) : null}
      </div>

      <dialog
        ref={dlgFirma}
        aria-labelledby="titulo-firma"
        className="m-auto w-[min(100%-2rem,30rem)] rounded-xl bg-superficie p-4 backdrop:bg-black/40"
      >
        <h2 id="titulo-firma" className="mb-2 text-lg font-semibold">
          Firmar atención
        </h2>
        <p className="mb-4 text-texto-suave">
          Se registrarán la fecha, la hora, tu nombre y tu colegiatura. Una vez firmada, la atención
          no se puede modificar: cualquier cambio posterior queda como una corrección con motivo.
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Boton variante="secundario" onClick={() => dlgFirma.current?.close()}>
            Cancelar
          </Boton>
          <Boton
            disabled={firmando}
            onClick={() =>
              iniciarFirma(async () => {
                const r = await accionFirmar(atencionId);
                dlgFirma.current?.close();
                if (r.error) setErrores({ error: r.error, campos: r.campos });
                else router.refresh();
              })
            }
          >
            {firmando ? "Firmando…" : "Firmar ahora"}
          </Boton>
        </div>
      </dialog>
    </div>
  );
}

/** Corrección de una atención firmada: crea una versión nueva con motivo. */
export function FormCorreccion({
  atencionId,
  contenido,
}: {
  atencionId: string;
  contenido: ContenidoFirmado;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [dx, setDx] = useState<DiagnosticoVista[]>(contenido.diagnosticos);
  const [estado, setEstado] = useState<{
    error?: string;
    mensaje?: string;
    campos?: Record<string, string>;
  }>({});
  const [pendiente, iniciar] = useTransition();
  if (!abierto) {
    return (
      <div className="flex flex-col gap-2">
        <AvisoFormulario mensaje={estado.mensaje} />
        <Boton variante="secundario" onClick={() => setAbierto(true)} className="self-start">
          Registrar corrección
        </Boton>
      </div>
    );
  }
  return (
    <form
      ref={form}
      aria-label="Corrección de la atención"
      className="flex flex-col gap-6 rounded-xl border-2 border-aviso bg-superficie p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const o = formAObjeto(new FormData(form.current!));
        // "motivoCorreccion" no debe confundirse con "motivo" (motivo de consulta).
        const { motivoCorreccion, ...contenidoNuevo } = o;
        iniciar(async () => {
          const r = await accionCorregir(atencionId, {
            motivo: String(motivoCorreccion ?? ""),
            contenido: contenidoNuevo,
            diagnosticos: dx.map(({ cie10, descripcion, tipo }) => ({ cie10, descripcion, tipo })),
          });
          if (r.error) setEstado({ error: r.error, campos: r.campos });
          else {
            setEstado({ mensaje: r.mensaje });
            setAbierto(false);
            router.refresh();
          }
        });
      }}
    >
      <h2 className="text-lg font-semibold">Corrección (nueva versión)</h2>
      <p className="text-texto-suave">
        La versión firmada se conserva intacta. Esta corrección quedará con tu firma, fecha y
        motivo.
      </p>
      <CamposAtencion
        c={contenido}
        error={estado.campos}
        diagnosticos={
          <SeccionConsulta id="diagnostico-correccion" titulo="2. Diagnóstico (CIE-10)">
            <ListaDx dx={dx} onQuitar={(_, i) => setDx((l) => l.filter((__, j) => j !== i))} />
            <BuscadorCie10
              onElegir={(c, tipo) =>
                setDx((l) => [...l, { cie10: c.codigo, descripcion: c.descripcion, tipo }])
              }
            />
          </SeccionConsulta>
        }
      />
      <AreaTexto
        etiqueta="Motivo de la corrección"
        name="motivoCorreccion"
        required
        minLength={10}
        error={estado.campos?.motivoCorreccion}
      />
      <AvisoFormulario error={estado.error} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Boton variante="secundario" onClick={() => setAbierto(false)}>
          Cancelar
        </Boton>
        <Boton type="submit" disabled={pendiente}>
          {pendiente ? "Registrando…" : "Firmar corrección"}
        </Boton>
      </div>
    </form>
  );
}
