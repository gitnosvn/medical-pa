"use client";

import { EnlaceBoton } from "@/components/ui/boton";

/** Errores en vistas autenticadas: sin detalles internos (pueden contener datos). */
export default function ErrorApp({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-lg py-10 text-center">
      <h1 className="mb-2 text-2xl font-semibold">No se pudo mostrar esta pantalla</h1>
      <p className="mb-6 text-texto-suave">
        Puede que tu rol no tenga permiso para esta información o que haya ocurrido un error. El
        intento quedó registrado. Si crees que deberías tener acceso, consulta al administrador.
      </p>
      <div className="flex flex-col justify-center gap-2 sm:flex-row">
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-tactil items-center justify-center rounded-lg border border-borde-control px-4 font-medium"
        >
          Reintentar
        </button>
        <EnlaceBoton href="/hoy">Ir a Hoy</EnlaceBoton>
      </div>
    </div>
  );
}
