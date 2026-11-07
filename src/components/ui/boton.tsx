import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variante = "primario" | "secundario" | "fantasma" | "peligro";

const base =
  "inline-flex min-h-tactil min-w-tactil items-center justify-center gap-2 rounded-lg px-4 font-medium " +
  "transition-colors disabled:cursor-not-allowed disabled:opacity-60 select-none";

const variantes: Record<Variante, string> = {
  primario: "bg-primario text-sobre-primario hover:bg-primario-hover",
  secundario: "border border-borde-control bg-superficie text-texto hover:bg-fondo",
  fantasma: "text-primario hover:bg-primario-suave",
  peligro: "bg-peligro text-white hover:opacity-90",
};

export function clasesBoton(variante: Variante = "primario", extra = "") {
  return `${base} ${variantes[variante]} ${extra}`.trim();
}

export function Boton({
  variante = "primario",
  className = "",
  type = "button",
  ...props
}: ComponentProps<"button"> & { variante?: Variante }) {
  return <button type={type} className={clasesBoton(variante, className)} {...props} />;
}

export function EnlaceBoton({
  variante = "primario",
  className = "",
  children,
  ...props
}: ComponentProps<typeof Link> & { variante?: Variante; children: ReactNode }) {
  return (
    <Link className={clasesBoton(variante, className)} {...props}>
      {children}
    </Link>
  );
}
