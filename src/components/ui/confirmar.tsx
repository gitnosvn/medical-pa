"use client";

import { useActionState, useEffect, useId, useRef, type ReactNode } from "react";
import type { EstadoAccion } from "@/server/acciones";
import { clasesBoton } from "./boton";
import { AreaTexto, AvisoFormulario, BotonEnviar } from "./formulario";

/**
 * Confirmación para acciones destructivas o irreversibles. Pide un motivo
 * (que queda en la auditoría) y no permite confirmar sin él.
 */
export function Confirmar({
  textoBoton,
  titulo,
  descripcion,
  textoConfirmar = "Confirmar",
  accion,
  campos = {},
  pedirMotivo = true,
  variante = "peligro",
  claseBoton = "",
}: {
  textoBoton: ReactNode;
  titulo: string;
  descripcion: ReactNode;
  textoConfirmar?: string;
  accion: (estado: EstadoAccion, fd: FormData) => Promise<EstadoAccion>;
  campos?: Record<string, string>;
  pedirMotivo?: boolean;
  variante?: "peligro" | "primario" | "secundario";
  claseBoton?: string;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [estado, enviar] = useActionState(accion, {});
  useEffect(() => {
    if (estado.ok) dlg.current?.close();
  }, [estado]);
  return (
    <>
      <button
        type="button"
        className={clasesBoton(variante === "peligro" ? "secundario" : variante, claseBoton)}
        onClick={() => dlg.current?.showModal()}
      >
        {textoBoton}
      </button>
      <dialog
        ref={dlg}
        aria-labelledby={`${id}-titulo`}
        className="m-auto w-[min(100%-2rem,30rem)] rounded-xl bg-superficie p-4 backdrop:bg-black/40"
      >
        <form action={enviar} className="flex flex-col gap-4">
          <h2 id={`${id}-titulo`} className="text-lg font-semibold">
            {titulo}
          </h2>
          <div className="text-texto-suave">{descripcion}</div>
          {Object.entries(campos).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          {pedirMotivo ? (
            <AreaTexto
              etiqueta="Motivo (queda registrado en la auditoría)"
              name="motivo"
              required
              minLength={5}
              error={estado.campos?.motivo}
            />
          ) : null}
          <AvisoFormulario error={estado.error} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={clasesBoton("secundario")}
              onClick={() => dlg.current?.close()}
            >
              Cancelar
            </button>
            <BotonEnviar variante={variante} pendiente="Procesando…">
              {textoConfirmar}
            </BotonEnviar>
          </div>
        </form>
      </dialog>
    </>
  );
}
