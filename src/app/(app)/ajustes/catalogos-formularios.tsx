"use client";

import { useActionState, useEffect, useRef } from "react";
import { Campo } from "@/components/ui/campo";
import { AreaTexto, AvisoFormulario, BotonEnviar, Selector } from "@/components/ui/formulario";
import { accionCrearMedicamento, accionGuardarPlantilla } from "./catalogos-acciones";

export function FormMedicamento() {
  const [estado, enviar] = useActionState(accionCrearMedicamento, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (estado.ok) form.current?.reset();
  }, [estado]);
  const e = estado.campos ?? {};
  return (
    <form ref={form} action={enviar} className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Campo etiqueta="Denominación común (DCI)" name="dci" required error={e.dci} />
      <Campo etiqueta="Nombre comercial" name="nombreComercial" />
      <Campo
        etiqueta="Concentración"
        name="concentracion"
        required
        placeholder="500 mg"
        error={e.concentracion}
      />
      <Campo
        etiqueta="Forma farmacéutica"
        name="forma"
        required
        placeholder="Tableta"
        error={e.forma}
      />
      <Campo etiqueta="Presentación" name="presentacion" placeholder="Caja x 100" />
      <Campo etiqueta="Vía por defecto" name="viaDefecto" placeholder="Oral" />
      <Campo
        etiqueta="Grupos para aviso de alergias"
        name="gruposAlergia"
        placeholder="penicilina, aine…"
        ayuda="penicilina, cefalosporina, sulfonamida, aine, salicilato, macrolido, quinolona, pirazolona, yodo"
        className="md:col-span-2"
        error={e.gruposAlergia}
      />
      <div className="md:col-span-2">
        <BotonEnviar className="w-full md:w-auto">Agregar medicamento</BotonEnviar>
      </div>
    </form>
  );
}

export function FormPlantilla({
  inicial,
  tipos,
}: {
  inicial?: { tipo: string; nombre: string; titulo: string; cuerpo: string };
  tipos: [string, string][];
}) {
  const [estado, enviar] = useActionState(accionGuardarPlantilla, {});
  const e = estado.campos ?? {};
  return (
    <form action={enviar} className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      {inicial ? (
        <>
          <input type="hidden" name="tipo" value={inicial.tipo} />
          <input type="hidden" name="nombre" value={inicial.nombre} />
        </>
      ) : (
        <>
          <Selector etiqueta="Tipo" name="tipo" opciones={tipos} />
          <Campo etiqueta="Nombre" name="nombre" required error={e.nombre} />
        </>
      )}
      <Campo
        etiqueta="Título del documento"
        name="titulo"
        required
        defaultValue={inicial?.titulo}
        className="md:col-span-2"
        error={e.titulo}
      />
      <AreaTexto
        etiqueta="Texto (con marcadores {{…}})"
        name="cuerpo"
        required
        rows={10}
        defaultValue={inicial?.cuerpo}
        className="md:col-span-2"
        error={e.cuerpo}
      />
      <div className="md:col-span-2">
        <BotonEnviar className="w-full md:w-auto">
          {inicial ? "Guardar como versión nueva" : "Crear plantilla"}
        </BotonEnviar>
      </div>
    </form>
  );
}
