"use client";

import { useState } from "react";
import { IconoArchivo, IconoCamara } from "./iconos";

/**
 * Carga desde cámara (capture) o desde el selector de archivos.
 * En Fase 1 se conecta al almacén S3 con validación de tipo real, tamaño y hash.
 */
export function CargaArchivo({
  etiqueta = "Adjuntar",
  aceptar = "image/*,application/pdf",
  onArchivos,
}: {
  etiqueta?: string;
  aceptar?: string;
  onArchivos?: (archivos: File[]) => void;
}) {
  const [nombres, setNombres] = useState<string[]>([]);
  const manejar = (lista: FileList | null) => {
    const archivos = Array.from(lista ?? []);
    setNombres(archivos.map((a) => a.name));
    onArchivos?.(archivos);
  };
  const clase =
    "inline-flex min-h-tactil min-w-tactil cursor-pointer items-center justify-center gap-2 rounded-lg " +
    "border border-borde-control bg-superficie px-4 font-medium hover:bg-fondo " +
    "has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foco";
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{etiqueta}</legend>
      <div className="flex flex-wrap gap-2">
        <label className={clase}>
          <IconoCamara />
          Tomar foto
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            data-carga="camara"
            onChange={(e) => manejar(e.target.files)}
          />
        </label>
        <label className={clase}>
          <IconoArchivo />
          Elegir archivo
          <input
            type="file"
            accept={aceptar}
            multiple
            className="sr-only"
            data-carga="archivo"
            onChange={(e) => manejar(e.target.files)}
          />
        </label>
      </div>
      <p className="text-sm text-texto-suave" aria-live="polite">
        {nombres.length ? `Seleccionado: ${nombres.join(", ")}` : "Ningún archivo seleccionado"}
      </p>
    </fieldset>
  );
}
