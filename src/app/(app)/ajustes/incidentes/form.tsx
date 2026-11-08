"use client";

import { useActionState } from "react";
import { Campo } from "@/components/ui/campo";
import { AreaTexto, AvisoFormulario, BotonEnviar, Selector } from "@/components/ui/formulario";
import { accionGuardarIncidente } from "../acciones";

export interface ValoresIncidente {
  titulo?: string;
  descripcion?: string;
  fechaDeteccion?: string;
  fechaIncidente?: string;
  datosAfectados?: string | null;
  pacientesAfectados?: number | string | null;
  medidas?: string | null;
  notificaciones?: string | null;
  estado?: string;
}

export function FormIncidente({
  id,
  inicial = {},
  guardado,
}: {
  id: string | null;
  inicial?: ValoresIncidente;
  guardado?: boolean;
}) {
  const [estado, enviar] = useActionState(accionGuardarIncidente.bind(null, id), {});
  const v = { ...inicial, ...(estado.valores as ValoresIncidente | undefined) };
  const e = estado.campos ?? {};
  return (
    <form action={enviar} className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="md:col-span-2">
        <AvisoFormulario
          error={estado.error}
          mensaje={guardado && !estado.error ? "Incidente guardado." : undefined}
        />
      </div>
      <Campo
        etiqueta="Título"
        name="titulo"
        required
        defaultValue={v.titulo}
        error={e.titulo}
        className="md:col-span-2"
      />
      <Campo
        etiqueta="Fecha y hora de detección"
        name="fechaDeteccion"
        tipo="fechaHora"
        required
        defaultValue={v.fechaDeteccion}
        error={e.fechaDeteccion}
      />
      <Campo
        etiqueta="Fecha y hora del incidente (si se conoce)"
        name="fechaIncidente"
        tipo="fechaHora"
        defaultValue={v.fechaIncidente}
      />
      <AreaTexto
        etiqueta="Descripción"
        name="descripcion"
        required
        rows={4}
        defaultValue={v.descripcion}
        error={e.descripcion}
        className="md:col-span-2"
      />
      <AreaTexto
        etiqueta="Datos afectados"
        name="datosAfectados"
        rows={2}
        defaultValue={v.datosAfectados ?? ""}
      />
      <Campo
        etiqueta="Pacientes afectados (número)"
        name="pacientesAfectados"
        tipo="documento"
        defaultValue={v.pacientesAfectados?.toString() ?? ""}
      />
      <AreaTexto
        etiqueta="Medidas adoptadas"
        name="medidas"
        rows={3}
        defaultValue={v.medidas ?? ""}
        className="md:col-span-2"
      />
      <AreaTexto
        etiqueta="Notificaciones (a quién, cuándo y cómo)"
        name="notificaciones"
        rows={3}
        defaultValue={v.notificaciones ?? ""}
        ayuda="Por ejemplo: ANPD, pacientes afectados. Ver docs/pendientes-legales.md."
        className="md:col-span-2"
      />
      <Selector
        etiqueta="Estado"
        name="estado"
        defaultValue={v.estado ?? "ABIERTO"}
        opciones={[
          ["ABIERTO", "Abierto"],
          ["EN_CURSO", "En curso"],
          ["CERRADO", "Cerrado"],
        ]}
      />
      <div className="flex items-end">
        <BotonEnviar className="w-full md:w-auto">Guardar incidente</BotonEnviar>
      </div>
    </form>
  );
}
