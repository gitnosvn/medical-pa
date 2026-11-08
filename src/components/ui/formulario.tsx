"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { clasesBoton } from "./boton";

const control =
  "min-h-tactil w-full min-w-0 rounded-lg border border-borde-control bg-superficie px-3 text-texto aria-invalid:border-peligro";

function Ayudas({ id, ayuda, error }: { id: string; ayuda?: string; error?: string }) {
  return (
    <>
      {ayuda ? (
        <p id={`${id}-ayuda`} className="text-sm text-texto-suave">
          {ayuda}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-peligro">
          {error}
        </p>
      ) : null}
    </>
  );
}

const describe = (id: string, ayuda?: string, error?: string) =>
  [ayuda && `${id}-ayuda`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;

export function Selector({
  etiqueta,
  opciones,
  ayuda,
  error,
  className = "",
  ...props
}: ComponentProps<"select"> & {
  etiqueta: string;
  opciones: readonly (readonly [string, string])[];
  ayuda?: string;
  error?: string;
}) {
  const id = useId();
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
        {props.required ? (
          <span className="text-peligro" aria-hidden="true">
            {" *"}
          </span>
        ) : null}
      </label>
      <select
        id={id}
        {...props}
        aria-invalid={error ? true : undefined}
        aria-describedby={describe(id, ayuda, error)}
        className={control}
      >
        {opciones.map(([valor, texto]) => (
          <option key={valor} value={valor}>
            {texto}
          </option>
        ))}
      </select>
      <Ayudas id={id} ayuda={ayuda} error={error} />
    </div>
  );
}

export function AreaTexto({
  etiqueta,
  ayuda,
  error,
  className = "",
  ...props
}: ComponentProps<"textarea"> & { etiqueta: string; ayuda?: string; error?: string }) {
  const id = useId();
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
        {props.required ? (
          <span className="text-peligro" aria-hidden="true">
            {" *"}
          </span>
        ) : null}
      </label>
      <textarea
        id={id}
        rows={3}
        {...props}
        aria-invalid={error ? true : undefined}
        aria-describedby={describe(id, ayuda, error)}
        className={`${control} py-2 leading-relaxed`}
      />
      <Ayudas id={id} ayuda={ayuda} error={error} />
    </div>
  );
}

export function Casilla({
  etiqueta,
  ayuda,
  className = "",
  ...props
}: Omit<ComponentProps<"input">, "type"> & { etiqueta: string; ayuda?: string }) {
  const id = useId();
  return (
    <div className={`flex min-w-0 flex-col ${className}`}>
      <label htmlFor={id} className="inline-flex min-h-tactil cursor-pointer items-center gap-3">
        <input id={id} type="checkbox" {...props} className="size-6 shrink-0 accent-primario" />
        <span className="font-medium">{etiqueta}</span>
      </label>
      {ayuda ? <p className="text-sm text-texto-suave">{ayuda}</p> : null}
    </div>
  );
}

/** Botón de envío con estado de carga (evita envíos dobles). */
export function BotonEnviar({
  children,
  pendiente = "Guardando…",
  variante = "primario",
  className = "",
  ...props
}: ComponentProps<"button"> & {
  pendiente?: string;
  variante?: "primario" | "secundario" | "peligro";
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || props.disabled}
      aria-disabled={pending || undefined}
      className={clasesBoton(variante, className)}
      {...props}
    >
      {pending ? pendiente : children}
    </button>
  );
}

/** Mensaje general del formulario (error o éxito), anunciado a lectores de pantalla. */
export function AvisoFormulario({ error, mensaje }: { error?: string; mensaje?: string }) {
  if (error) {
    return (
      <p
        role="alert"
        data-testid="aviso-error"
        className="rounded-lg border border-peligro bg-peligro-suave p-3 font-medium text-peligro"
      >
        {error}
      </p>
    );
  }
  if (mensaje) {
    return (
      <p
        role="status"
        data-testid="aviso-ok"
        className="rounded-lg border border-exito bg-exito-suave p-3 font-medium text-exito"
      >
        {mensaje}
      </p>
    );
  }
  return null;
}

export function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
      <legend className="mb-2 text-lg font-semibold">{titulo}</legend>
      {children}
    </fieldset>
  );
}
