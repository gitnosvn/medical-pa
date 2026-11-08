"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { Boton } from "@/components/ui/boton";
import { Campo } from "@/components/ui/campo";
import { CargaArchivo } from "@/components/ui/carga-archivo";
import { AreaTexto, AvisoFormulario, BotonEnviar, Selector } from "@/components/ui/formulario";
import { accionAgregarResponsable, accionCrearAntecedente, accionEnlaceAdjunto } from "../acciones";

const TIPOS: [string, string][] = [
  ["ALERGIA", "Alergia"],
  ["RIESGO", "Riesgo"],
  ["PATOLOGICO", "Patológico"],
  ["QUIRURGICO", "Quirúrgico"],
  ["FAMILIAR", "Familiar"],
  ["MEDICACION_HABITUAL", "Medicación habitual"],
  ["GINECO_OBSTETRICO", "Gineco-obstétrico"],
  ["HABITO", "Hábito"],
  ["OTRO", "Otro"],
];

export function FormAntecedente({
  pacienteId,
  soloAlertas,
}: {
  pacienteId: string;
  soloAlertas: boolean;
}) {
  const [estado, enviar] = useActionState(accionCrearAntecedente.bind(null, pacienteId), {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (estado.ok) form.current?.reset();
  }, [estado]);
  const opciones = soloAlertas ? TIPOS.slice(0, 2) : TIPOS;
  return (
    <form ref={form} action={enviar} className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Selector etiqueta="Tipo" name="tipo" opciones={opciones} required />
      <Selector
        etiqueta="Severidad"
        name="severidad"
        opciones={[
          ["", "—"],
          ["LEVE", "Leve"],
          ["MODERADA", "Moderada"],
          ["GRAVE", "Grave"],
        ]}
      />
      <AreaTexto
        etiqueta="Descripción"
        name="descripcion"
        required
        rows={2}
        className="md:col-span-2"
        error={estado.campos?.descripcion}
      />
      <Campo etiqueta="Fecha (opcional)" name="fecha" tipo="fecha" />
      <div className="flex items-end">
        <BotonEnviar className="w-full md:w-auto">Agregar antecedente</BotonEnviar>
      </div>
    </form>
  );
}

export function FormResponsable({ pacienteId }: { pacienteId: string }) {
  const [estado, enviar] = useActionState(accionAgregarResponsable.bind(null, pacienteId), {});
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
      <Campo etiqueta="Nombre completo" name="nombre" required error={e.nombre} />
      <Campo etiqueta="Parentesco" name="parentesco" required error={e.parentesco} />
      <Selector
        etiqueta="Tipo de documento"
        name="tipoDocumento"
        opciones={[
          ["DNI", "DNI"],
          ["CE", "Carné de extranjería"],
          ["PAS", "Pasaporte"],
          ["CPP", "CPP"],
          ["OTRO", "Otro"],
        ]}
      />
      <Campo
        etiqueta="Número de documento"
        name="numeroDocumento"
        tipo="documento"
        required
        error={e.numeroDocumento}
      />
      <Campo etiqueta="Teléfono" name="telefono" tipo="telefono" />
      <div className="flex items-end">
        <BotonEnviar className="w-full md:w-auto">Agregar responsable</BotonEnviar>
      </div>
    </form>
  );
}

/** Pide un enlace temporal firmado y abre el adjunto en una pestaña nueva. */
export function VerAdjunto({ id, nombre }: { id: string; nombre: string }) {
  const [error, setError] = useState<string>();
  return (
    <span className="inline-flex flex-col">
      <Boton
        variante="secundario"
        aria-label={`Ver ${nombre}`}
        onClick={async () => {
          // La pestaña se abre en el gesto del usuario (Safari bloquea las abiertas después).
          const ventana = window.open("about:blank", "_blank");
          const r = await accionEnlaceAdjunto(id);
          if (r.url && ventana) ventana.location.href = `${r.url}&ver=1`;
          else {
            ventana?.close();
            setError(r.error ?? "No se pudo abrir");
          }
        }}
      >
        Ver
      </Boton>
      {error ? <span className="text-sm text-peligro">{error}</span> : null}
    </span>
  );
}

export function SubirAdjunto({
  pacienteId,
  atencionId,
  estudioId,
  consentimientoId,
  puedeClinico,
  textoBoton = "Subir",
  etiqueta = "Archivo o foto (JPEG, PNG, WEBP, HEIC o PDF)",
}: {
  pacienteId: string;
  atencionId?: string;
  /** Resultado de un estudio (categoría clínica fija). */
  estudioId?: string;
  /** Consentimiento firmado escaneado (lo marca como firmado). */
  consentimientoId?: string;
  puedeClinico: boolean;
  textoBoton?: string;
  etiqueta?: string;
}) {
  const vinculado = !!(estudioId || consentimientoId);
  const router = useRouter();
  const [archivos, setArchivos] = useState<File[]>([]);
  const [estado, setEstado] = useState<{ error?: string; mensaje?: string; subiendo?: boolean }>(
    {},
  );
  const [clave, setClave] = useState(0);
  const form = useRef<HTMLFormElement>(null);

  async function enviar(fd: FormData) {
    if (!archivos.length) return setEstado({ error: "Elige un archivo o toma una foto." });
    setEstado({ subiendo: true });
    for (const archivo of archivos) {
      const datos = new FormData();
      datos.set("archivo", archivo);
      datos.set("pacienteId", pacienteId);
      if (atencionId) datos.set("atencionId", atencionId);
      if (estudioId) datos.set("estudioId", estudioId);
      if (consentimientoId) datos.set("consentimientoId", consentimientoId);
      datos.set("categoria", String(fd.get("categoria") ?? "CLINICO"));
      datos.set("descripcion", String(fd.get("descripcion") ?? ""));
      const r = await fetch("/api/adjuntos", { method: "POST", body: datos });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        return setEstado({ error: `${archivo.name}: ${j.error ?? "no se pudo subir"}` });
      }
    }
    setEstado({
      mensaje: archivos.length > 1 ? `${archivos.length} archivos subidos.` : "Archivo subido.",
    });
    setArchivos([]);
    setClave((k) => k + 1);
    form.current?.reset();
    router.refresh();
  }

  return (
    <form ref={form} action={enviar} className="flex flex-col gap-3">
      <AvisoFormulario error={estado.error} mensaje={estado.mensaje} />
      <CargaArchivo key={clave} etiqueta={etiqueta} onArchivos={setArchivos} />
      <div className={`grid grid-cols-1 gap-3 ${vinculado ? "" : "md:grid-cols-2"}`}>
        <Campo
          etiqueta="Descripción"
          name="descripcion"
          placeholder="Ej.: Hemograma, receta externa…"
        />
        {vinculado ? null : (
          <Selector
            etiqueta="Categoría"
            name="categoria"
            defaultValue={puedeClinico ? "CLINICO" : "ADMINISTRATIVO"}
            opciones={[
              ["CLINICO", "Clínico"],
              ["ADMINISTRATIVO", "Administrativo"],
            ]}
          />
        )}
      </div>
      <div>
        <Boton type="submit" disabled={estado.subiendo} className="w-full md:w-auto">
          {estado.subiendo ? "Subiendo…" : textoBoton}
        </Boton>
      </div>
    </form>
  );
}
