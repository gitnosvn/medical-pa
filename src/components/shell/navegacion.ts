import type { Route } from "next";
import type { ComponentType, SVGProps } from "react";
import { IconoAgenda, IconoCaja, IconoHoy, IconoPacientes } from "@/components/ui/iconos";

export interface ItemNav {
  href: Route;
  etiqueta: string;
  icono: ComponentType<SVGProps<SVGSVGElement>>;
  /** Tecla tras "g" para ir a la sección (atajo de teclado). */
  atajo: string;
}

/** Las cuatro áreas principales. Ajustes vive en el menú secundario. */
export const AREAS: ItemNav[] = [
  { href: "/hoy", etiqueta: "Hoy", icono: IconoHoy, atajo: "h" },
  { href: "/agenda", etiqueta: "Agenda", icono: IconoAgenda, atajo: "a" },
  { href: "/pacientes", etiqueta: "Pacientes", icono: IconoPacientes, atajo: "p" },
  { href: "/caja", etiqueta: "Caja", icono: IconoCaja, atajo: "c" },
];

export const ATAJOS: { teclas: string; accion: string }[] = [
  { teclas: "Ctrl + K  ·  ⌘ + K  ·  /", accion: "Abrir la búsqueda global" },
  ...AREAS.map((a) => ({ teclas: `g  luego  ${a.atajo}`, accion: `Ir a ${a.etiqueta}` })),
  { teclas: "g  luego  s", accion: "Ir a Ajustes" },
  { teclas: "?", accion: "Mostrar esta ayuda" },
  { teclas: "Esc", accion: "Cerrar diálogos" },
];

/** Devuelve true si el área está activa para la ruta actual. */
export function areaActiva(href: string, ruta: string): boolean {
  return ruta === href || ruta.startsWith(`${href}/`);
}
