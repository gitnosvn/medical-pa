"use client";

import { useActionState, useState } from "react";
import { Campo } from "@/components/ui/campo";
import { AreaTexto, AvisoFormulario, BotonEnviar, Selector } from "@/components/ui/formulario";
import {
  accionCrearConsentimiento,
  accionEmitirDocumento,
  accionPrepararDocumento,
  type EstadoPreparar,
} from "./acciones";

export interface PlantillaOpcion {
  id: string;
  nombre: string;
  version: number;
  tipo: string;
}
export interface CampoTipo {
  clave: string;
  etiqueta: string;
  tipo: "texto" | "fecha" | "hora" | "numero" | "area";
}

/**
 * Paso 1: plantilla y campos → «Generar texto». Paso 2: revisar y editar el
 * texto final → «Emitir» (queda sellado e inmutable).
 */
export function FormDocumento({
  pacienteId,
  atencionId,
  plantillas,
  camposPorTipo,
}: {
  pacienteId: string;
  atencionId?: string;
  plantillas: PlantillaOpcion[];
  camposPorTipo: Record<string, CampoTipo[]>;
}) {
  const [plantillaId, setPlantillaId] = useState(plantillas[0]?.id ?? "");
  const [prep, preparar] = useActionState<EstadoPreparar, FormData>(accionPrepararDocumento, {});
  const [emision, emitir] = useActionState(accionEmitirDocumento, {});
  const tipo = plantillas.find((p) => p.id === plantillaId)?.tipo ?? "";
  const campos = camposPorTipo[tipo] ?? [];
  const listo = prep.ok && prep.plantillaId === plantillaId;

  return (
    <div className="flex flex-col gap-6">
      <form action={preparar} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="pacienteId" value={pacienteId} />
        {atencionId ? <input type="hidden" name="atencionId" value={atencionId} /> : null}
        <Selector
          etiqueta="Documento"
          name="plantillaId"
          value={plantillaId}
          onChange={(e) => setPlantillaId(e.target.value)}
          opciones={plantillas.map((p) => [p.id, `${p.nombre} (v${p.version})`] as const)}
          className="md:col-span-2"
        />
        {campos.map((c) =>
          c.tipo === "area" ? (
            <AreaTexto
              key={`${plantillaId}-${c.clave}`}
              etiqueta={c.etiqueta}
              name={`campos.${c.clave}`}
              rows={3}
              className="md:col-span-2"
            />
          ) : (
            <Campo
              key={`${plantillaId}-${c.clave}`}
              etiqueta={c.etiqueta}
              name={`campos.${c.clave}`}
              tipo={c.tipo === "fecha" ? "fecha" : c.tipo === "hora" ? "hora" : "texto"}
              inputMode={c.tipo === "numero" ? "numeric" : undefined}
            />
          ),
        )}
        <div className="md:col-span-2">
          <AvisoFormulario error={prep.error} />
          <BotonEnviar
            variante="secundario"
            pendiente="Generando…"
            className="mt-2 w-full md:w-auto"
          >
            Generar texto
          </BotonEnviar>
        </div>
      </form>

      {listo ? (
        <form
          action={emitir}
          className="flex flex-col gap-3 border-t border-borde pt-4"
          key={prep.cuerpo}
        >
          <input type="hidden" name="pacienteId" value={pacienteId} />
          {atencionId ? <input type="hidden" name="atencionId" value={atencionId} /> : null}
          <input type="hidden" name="plantillaId" value={plantillaId} />
          <p className="text-texto-suave">
            Revisa y corrige el texto. Al emitirlo queda sellado y ya no se puede modificar (solo
            anular).
          </p>
          <Campo
            etiqueta="Título"
            name="titulo"
            defaultValue={prep.titulo}
            required
            error={emision.campos?.titulo}
          />
          <AreaTexto
            etiqueta="Texto del documento"
            name="cuerpo"
            defaultValue={prep.cuerpo}
            rows={14}
            required
            error={emision.campos?.cuerpo}
          />
          <AvisoFormulario error={emision.error} />
          <div>
            <BotonEnviar pendiente="Emitiendo…" className="w-full md:w-auto">
              Emitir documento
            </BotonEnviar>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export function FormConsentimiento({
  pacienteId,
  atencionId,
  plantillas,
  firmantes,
}: {
  pacienteId: string;
  atencionId?: string;
  plantillas: PlantillaOpcion[];
  firmantes: [string, string][];
}) {
  const [estado, enviar] = useActionState(accionCrearConsentimiento, {});
  const v = (estado.valores ?? {}) as Record<string, string>;
  const e = estado.campos ?? {};
  return (
    <form action={enviar} className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <input type="hidden" name="pacienteId" value={pacienteId} />
      {atencionId ? <input type="hidden" name="atencionId" value={atencionId} /> : null}
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} />
      </div>
      <Selector
        etiqueta="Plantilla"
        name="plantillaId"
        defaultValue={v.plantillaId}
        opciones={plantillas.map((p) => [p.id, `${p.nombre} (v${p.version})`] as const)}
      />
      <Selector
        etiqueta="Firma"
        name="firmante"
        required
        defaultValue={v.firmante}
        opciones={firmantes}
        error={e.firmante}
        ayuda="En menores firma un responsable registrado en la ficha."
      />
      <AreaTexto
        etiqueta="Procedimiento"
        name="procedimiento"
        required
        rows={2}
        className="md:col-span-2"
        defaultValue={v.procedimiento}
        error={e.procedimiento}
      />
      <AreaTexto
        etiqueta="Riesgos y posibles complicaciones"
        name="riesgos"
        required
        rows={3}
        className="md:col-span-2"
        defaultValue={v.riesgos}
        error={e.riesgos}
      />
      <AreaTexto
        etiqueta="Alternativas"
        name="alternativas"
        rows={2}
        className="md:col-span-2"
        defaultValue={v.alternativas}
      />
      <div className="md:col-span-2">
        <BotonEnviar pendiente="Generando…" className="w-full md:w-auto">
          Generar consentimiento
        </BotonEnviar>
      </div>
    </form>
  );
}
