"use client";

import { useActionState, useEffect, useRef } from "react";
import { Campo } from "@/components/ui/campo";
import { AreaTexto, AvisoFormulario, BotonEnviar, Selector } from "@/components/ui/formulario";
import { hoyISO } from "@/lib/formato";
import { accionResultadoEstudio, accionSolicitarEstudio } from "./acciones";

export function FormSolicitarEstudio({
  pacienteId,
  atencionId,
}: {
  pacienteId: string;
  atencionId?: string;
}) {
  const [estado, enviar] = useActionState(accionSolicitarEstudio, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (estado.ok) form.current?.reset();
  }, [estado]);
  const e = estado.campos ?? {};
  return (
    <form ref={form} action={enviar} className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <input type="hidden" name="pacienteId" value={pacienteId} />
      {atencionId ? <input type="hidden" name="atencionId" value={atencionId} /> : null}
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Selector
        etiqueta="Tipo"
        name="tipo"
        required
        opciones={[
          ["LABORATORIO", "Laboratorio"],
          ["IMAGEN", "Imagen"],
          ["ANATOMIA_PATOLOGICA", "Anatomía patológica"],
          ["OTRO", "Otro"],
        ]}
        error={e.tipo}
      />
      <Campo
        etiqueta="Examen solicitado"
        name="descripcion"
        required
        placeholder="Ej.: Hemograma completo"
        error={e.descripcion}
      />
      <AreaTexto
        etiqueta="Datos clínicos / indicación"
        name="indicacion"
        rows={2}
        className="md:col-span-2"
      />
      <Campo
        etiqueta="Realizar en (opcional)"
        name="responsable"
        placeholder="Laboratorio o centro"
      />
      <div className="flex items-end">
        <BotonEnviar className="w-full md:w-auto">Solicitar estudio</BotonEnviar>
      </div>
    </form>
  );
}

export function FormResultado({
  id,
  fecha,
  informe,
  responsable,
}: {
  id: string;
  fecha?: string | null;
  informe?: string | null;
  responsable?: string | null;
}) {
  const [estado, enviar] = useActionState(accionResultadoEstudio.bind(null, id), {});
  const e = estado.campos ?? {};
  return (
    <form action={enviar} className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Campo
        etiqueta="Fecha del resultado"
        name="fechaResultado"
        tipo="fecha"
        required
        max={hoyISO()}
        defaultValue={fecha ?? hoyISO()}
        error={e.fechaResultado}
      />
      <Campo etiqueta="Laboratorio o centro" name="responsable" defaultValue={responsable ?? ""} />
      <AreaTexto
        etiqueta="Resultado / informe"
        name="informe"
        required
        rows={5}
        className="md:col-span-2"
        defaultValue={informe ?? ""}
        error={e.informe}
      />
      <div className="md:col-span-2">
        <BotonEnviar className="w-full md:w-auto">Guardar resultado</BotonEnviar>
      </div>
    </form>
  );
}
