"use client";

import { useActionState, useEffect, useRef } from "react";
import { Campo } from "@/components/ui/campo";
import { AvisoFormulario, BotonEnviar, Selector } from "@/components/ui/formulario";
import { hoyISO } from "@/lib/formato";
import type { EstadoAccion } from "@/server/acciones";
import { accionCrearActo, accionCrearAseguradora, accionCrearTarifa } from "./acciones";

function useFormulario(accion: (e: EstadoAccion, fd: FormData) => Promise<EstadoAccion>) {
  const [estado, enviar] = useActionState(accion, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (estado.ok) form.current?.reset();
  }, [estado]);
  return { estado, enviar, form, e: estado.campos ?? {} };
}

export function FormActo() {
  const { estado, enviar, form, e } = useFormulario(accionCrearActo);
  return (
    <form ref={form} action={enviar} className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_1fr]">
      <div className="sm:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Campo
        etiqueta="Código"
        name="codigo"
        required
        autoCapitalize="characters"
        error={e.codigo}
      />
      <Campo etiqueta="Nombre" name="nombre" required error={e.nombre} />
      <div className="sm:col-span-2">
        <BotonEnviar variante="secundario">Agregar acto</BotonEnviar>
      </div>
    </form>
  );
}

export function FormAseguradora() {
  const { estado, enviar, form, e } = useFormulario(accionCrearAseguradora);
  return (
    <form ref={form} action={enviar} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Campo etiqueta="Nombre" name="nombre" required error={e.nombre} className="sm:col-span-2" />
      <Campo etiqueta="RUC" name="ruc" tipo="documento" maxLength={11} error={e.ruc} />
      <Campo etiqueta="Teléfono" name="telefono" tipo="telefono" />
      <Campo etiqueta="Contacto" name="contacto" />
      <Campo etiqueta="Correo" name="email" tipo="email" error={e.email} />
      <div className="sm:col-span-2">
        <BotonEnviar variante="secundario">Agregar aseguradora</BotonEnviar>
      </div>
    </form>
  );
}

export function FormTarifa({
  actos,
  aseguradoras,
}: {
  actos: { id: string; nombre: string }[];
  aseguradoras: { id: string; nombre: string }[];
}) {
  const { estado, enviar, form, e } = useFormulario(accionCrearTarifa);
  return (
    <form ref={form} action={enviar} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Selector
        etiqueta="Acto"
        name="actoId"
        required
        opciones={actos.map((a) => [a.id, a.nombre] as const)}
        error={e.actoId}
      />
      <Selector
        etiqueta="Pagador"
        name="aseguradoraId"
        opciones={[
          ["", "Particular"],
          ...aseguradoras.map((a) => [a.id, a.nombre] as [string, string]),
        ]}
      />
      <Campo etiqueta="Importe (S/)" name="importe" tipo="importe" required error={e.importe} />
      <Campo
        etiqueta="Vigente desde"
        name="vigenteDesde"
        tipo="fecha"
        required
        defaultValue={hoyISO()}
        error={e.vigenteDesde}
      />
      <p className="text-sm text-texto-suave sm:col-span-2">
        Las tarifas no se editan: la nueva cierra la anterior el día previo y los cobros ya hechos
        conservan su precio.
      </p>
      <div className="sm:col-span-2">
        <BotonEnviar>Registrar tarifa</BotonEnviar>
      </div>
    </form>
  );
}
