import { useId, type ComponentProps } from "react";

/**
 * Tipos de campo con el teclado virtual adecuado en iPhone/iPad/Android:
 * - documento: numérico (DNI de 8 dígitos).
 * - telefono: teclado telefónico.
 * - email: teclado de correo.
 * - importe: teclado decimal (soles).
 */
export type TipoCampo =
  | "texto"
  | "documento"
  | "telefono"
  | "email"
  | "importe"
  | "fecha"
  | "hora"
  | "fechaHora"
  | "password";

const atributos: Record<TipoCampo, ComponentProps<"input">> = {
  texto: { type: "text" },
  documento: {
    type: "text",
    inputMode: "numeric",
    pattern: "[0-9]*",
    autoComplete: "off",
    maxLength: 12,
  },
  telefono: { type: "tel", inputMode: "tel", autoComplete: "tel" },
  email: { type: "email", inputMode: "email", autoComplete: "email", autoCapitalize: "none" },
  importe: { type: "text", inputMode: "decimal", autoComplete: "off", placeholder: "0.00" },
  fecha: { type: "date" },
  hora: { type: "time", step: 300 },
  fechaHora: { type: "datetime-local" },
  password: { type: "password", autoCapitalize: "none", spellCheck: false },
};

export function Campo({
  etiqueta,
  tipo = "texto",
  ayuda,
  error,
  className = "",
  ...props
}: Omit<ComponentProps<"input">, "type"> & {
  etiqueta: string;
  tipo?: TipoCampo;
  ayuda?: string;
  error?: string;
}) {
  const id = useId();
  const ayudaId = ayuda ? `${id}-ayuda` : undefined;
  const errorId = error ? `${id}-error` : undefined;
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
      <input
        id={id}
        {...atributos[tipo]}
        {...props}
        aria-invalid={error ? true : undefined}
        aria-describedby={[ayudaId, errorId].filter(Boolean).join(" ") || undefined}
        className={
          "min-h-tactil w-full min-w-0 rounded-lg border border-borde-control bg-superficie px-3 text-texto " +
          "aria-invalid:border-peligro"
        }
      />
      {ayuda ? (
        <p id={ayudaId} className="text-sm text-texto-suave">
          {ayuda}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm font-medium text-peligro" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
