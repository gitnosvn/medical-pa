"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { IconoAjustes, IconoBuscar, IconoCerrar, IconoMas } from "@/components/ui/iconos";
import { AREAS, ATAJOS, areaActiva } from "./navegacion";

function esCampoEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

export function AppShell({ children, demo }: { children: ReactNode; demo: boolean }) {
  const ruta = usePathname();
  const router = useRouter();
  const dlgBusqueda = useRef<HTMLDialogElement>(null);
  const dlgAtajos = useRef<HTMLDialogElement>(null);
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [teclado, setTeclado] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const abrirBusqueda = useCallback(() => {
    setMenuAbierto(false);
    if (!dlgBusqueda.current?.open) dlgBusqueda.current?.showModal();
  }, []);

  // Señal de interfaz lista (hidratada): la usan las pruebas e2e.
  useEffect(() => {
    document.documentElement.dataset.listo = "1";
  }, []);

  // Atajos de teclado (computadora).
  useEffect(() => {
    let prefijoG = false;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const alPulsar = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        abrirBusqueda();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || esCampoEditable(e.target)) return;
      if (document.querySelector("dialog[open]")) return;
      if (prefijoG) {
        prefijoG = false;
        clearTimeout(temporizador);
        const destino =
          e.key === "s" ? "/ajustes" : AREAS.find((a) => a.atajo === e.key.toLowerCase())?.href;
        if (destino) {
          e.preventDefault();
          router.push(destino as "/hoy");
        }
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        abrirBusqueda();
      } else if (e.key === "?") {
        e.preventDefault();
        dlgAtajos.current?.showModal();
      } else if (e.key === "g") {
        prefijoG = true;
        temporizador = setTimeout(() => (prefijoG = false), 1200);
      }
    };
    window.addEventListener("keydown", alPulsar);
    return () => {
      window.removeEventListener("keydown", alPulsar);
      clearTimeout(temporizador);
    };
  }, [abrirBusqueda, router]);

  // Oculta la navegación inferior mientras el teclado virtual está abierto.
  useEffect(() => {
    const entra = (e: FocusEvent) => setTeclado(esCampoEditable(e.target));
    const sale = () => setTeclado(false);
    document.addEventListener("focusin", entra);
    document.addEventListener("focusout", sale);
    return () => {
      document.removeEventListener("focusin", entra);
      document.removeEventListener("focusout", sale);
    };
  }, []);

  // Cierra el menú secundario al hacer clic fuera o pulsar Esc.
  useEffect(() => {
    if (!menuAbierto) return;
    const fuera = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuAbierto(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenuAbierto(false);
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [menuAbierto]);

  const enlaceLateral = (activo: boolean) =>
    "flex min-h-tactil items-center gap-3 rounded-lg px-3 font-medium " +
    (activo ? "bg-primario-suave text-primario" : "text-texto hover:bg-fondo");

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a
        href="#contenido"
        className="sr-only z-50 rounded-lg bg-primario px-4 py-3 text-sobre-primario focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Saltar al contenido
      </a>

      {/* Barra lateral: tableta horizontal y computadora */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-borde bg-superficie p-3 lg:flex">
        <p className="px-3 py-2 text-lg font-semibold text-primario">Consultorio</p>
        <nav aria-label="Principal" className="mt-2 flex flex-col gap-1">
          {AREAS.map(({ href, etiqueta, icono: Icono }) => {
            const activo = areaActiva(href, ruta);
            return (
              <Link
                key={href}
                href={href}
                className={enlaceLateral(activo)}
                aria-current={activo ? "page" : undefined}
              >
                <Icono />
                {etiqueta}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-borde pt-2">
          <Link
            href="/ajustes"
            className={enlaceLateral(areaActiva("/ajustes", ruta))}
            aria-current={areaActiva("/ajustes", ruta) ? "page" : undefined}
          >
            <IconoAjustes />
            Ajustes
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="barra-superior no-imprimir sticky top-0 z-20 border-b border-borde bg-superficie">
          <div className="area-segura-x flex h-14 items-center gap-2">
            <span className="mr-auto truncate font-semibold text-primario lg:hidden">
              Consultorio
            </span>
            <button
              type="button"
              onClick={abrirBusqueda}
              className="inline-flex min-h-tactil min-w-tactil items-center gap-2 rounded-lg border border-borde-control bg-fondo px-3 text-texto-suave hover:bg-primario-suave lg:mr-auto lg:w-full lg:max-w-md"
              aria-haspopup="dialog"
              aria-keyshortcuts="Control+K Meta+K /"
              data-testid="abrir-busqueda"
            >
              <IconoBuscar />
              <span className="hidden md:inline">Buscar paciente, documento, diagnóstico…</span>
              <span className="sr-only md:hidden">Buscar</span>
              <kbd className="ml-auto hidden rounded border border-borde px-1.5 text-xs lg:inline">
                Ctrl K
              </kbd>
            </button>
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                className="inline-flex min-h-tactil min-w-tactil items-center justify-center rounded-lg hover:bg-fondo"
                aria-expanded={menuAbierto}
                aria-controls="menu-secundario"
                onClick={() => setMenuAbierto((v) => !v)}
              >
                <IconoMas />
                <span className="sr-only">Más opciones</span>
              </button>
              {menuAbierto ? (
                <div
                  id="menu-secundario"
                  className="absolute top-full right-0 z-30 mt-1 w-60 rounded-xl border border-borde bg-superficie p-2 shadow-lg"
                >
                  <Link
                    href="/ajustes"
                    className={enlaceLateral(false)}
                    onClick={() => setMenuAbierto(false)}
                  >
                    <IconoAjustes />
                    Ajustes
                  </Link>
                  <Link
                    href="/ajustes/sistema-diseno"
                    className={enlaceLateral(false)}
                    onClick={() => setMenuAbierto(false)}
                  >
                    Sistema de diseño
                  </Link>
                  <button
                    type="button"
                    className={`${enlaceLateral(false)} w-full`}
                    onClick={() => {
                      setMenuAbierto(false);
                      dlgAtajos.current?.showModal();
                    }}
                  >
                    Atajos de teclado
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {demo ? (
          <p
            role="status"
            className="area-segura-x no-imprimir border-b border-aviso bg-aviso-suave py-1 text-center text-sm font-medium text-aviso"
          >
            Modo demostración: solo datos ficticios
          </p>
        ) : null}

        <main
          id="contenido"
          tabIndex={-1}
          className="area-segura-x con-nav-inferior mx-auto w-full max-w-7xl pt-4 lg:pb-8"
        >
          {children}
        </main>
      </div>

      {/* Navegación inferior: iPhone y tableta vertical */}
      <nav
        aria-label="Principal"
        className={`nav-inferior no-imprimir fixed inset-x-0 bottom-0 z-30 border-t border-borde bg-superficie lg:hidden ${teclado ? "hidden" : ""}`}
        data-testid="nav-inferior"
      >
        <ul className="area-segura-x mx-auto grid max-w-xl grid-cols-4">
          {AREAS.map(({ href, etiqueta, icono: Icono }) => {
            const activo = areaActiva(href, ruta);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={activo ? "page" : undefined}
                  className={`flex min-h-16 min-w-tactil flex-col items-center justify-center gap-0.5 text-xs font-medium ${activo ? "text-primario" : "text-texto-suave"}`}
                >
                  <Icono />
                  {etiqueta}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Búsqueda global */}
      <dialog
        ref={dlgBusqueda}
        aria-labelledby="titulo-busqueda"
        className="m-0 h-dvh max-h-none w-full max-w-none bg-superficie p-0 backdrop:bg-black/40 md:m-auto md:mt-[10vh] md:h-auto md:max-w-xl md:rounded-xl"
      >
        <form method="dialog" className="barra-superior flex flex-col">
          <div className="area-segura-x flex items-center gap-2 border-b border-borde py-2">
            <h2 id="titulo-busqueda" className="sr-only">
              Búsqueda global
            </h2>
            <IconoBuscar className="shrink-0 text-texto-suave" />
            <label htmlFor="busqueda-global" className="sr-only">
              Buscar por nombre, documento, historia, teléfono, diagnóstico, medicamento o texto
              clínico
            </label>
            <input
              id="busqueda-global"
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              autoFocus
              placeholder="Nombre, DNI, N.º historia, teléfono…"
              className="min-h-tactil w-full min-w-0 bg-transparent outline-none"
            />
            <button
              type="submit"
              className="inline-flex min-h-tactil min-w-tactil items-center justify-center rounded-lg hover:bg-fondo"
            >
              <IconoCerrar />
              <span className="sr-only">Cerrar búsqueda</span>
            </button>
          </div>
          <p className="area-segura-x py-6 text-center text-texto-suave">
            La búsqueda se habilita en la Fase 1, con inicio de sesión y permisos por rol.
          </p>
        </form>
      </dialog>

      {/* Ayuda de atajos */}
      <dialog
        ref={dlgAtajos}
        aria-labelledby="titulo-atajos"
        className="m-auto w-[min(100%-2rem,32rem)] rounded-xl bg-superficie p-4 backdrop:bg-black/40"
      >
        <form method="dialog">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="titulo-atajos" className="text-lg font-semibold">
              Atajos de teclado
            </h2>
            <button
              type="submit"
              className="inline-flex min-h-tactil min-w-tactil items-center justify-center rounded-lg hover:bg-fondo"
            >
              <IconoCerrar />
              <span className="sr-only">Cerrar</span>
            </button>
          </div>
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr] sm:gap-x-4">
            {ATAJOS.map((a) => (
              <div key={a.teclas} className="contents">
                <dt>
                  <kbd className="rounded border border-borde bg-fondo px-1.5 text-sm">
                    {a.teclas}
                  </kbd>
                </dt>
                <dd className="mb-2 sm:mb-0">{a.accion}</dd>
              </div>
            ))}
          </dl>
        </form>
      </dialog>
    </div>
  );
}
