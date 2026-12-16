"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { SelectorPaciente } from "@/components/clinico/selector-paciente";
import { Campo } from "@/components/ui/campo";
import { AreaTexto, AvisoFormulario, BotonEnviar, Selector } from "@/components/ui/formulario";
import { accionAdmitir, accionAgregarEspera, accionCrearCita, accionReprogramar } from "./acciones";

interface PacienteInicial {
  id: string;
  nhc: string;
  nombre: string;
  documento: string;
}

export function FormCita({
  profesionales,
  profesionalDefecto,
  paciente,
  fecha,
  hora,
  duracion,
  motivo,
  esperaId,
}: {
  profesionales: { id: string; nombre: string }[];
  profesionalDefecto?: string;
  paciente?: PacienteInicial | null;
  fecha: string;
  hora?: string;
  duracion: number;
  motivo?: string;
  esperaId?: string;
}) {
  const [estado, enviar] = useActionState(accionCrearCita, {});
  const v = (estado.valores ?? {}) as Record<string, string>;
  const e = estado.campos ?? {};
  return (
    <form action={enviar} className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} />
      </div>
      <div className="md:col-span-2">
        <SelectorPaciente inicial={paciente} error={e.pacienteId} required />
      </div>
      {esperaId ? <input type="hidden" name="esperaId" value={esperaId} /> : null}
      <Selector
        etiqueta="Profesional"
        name="profesionalId"
        required
        defaultValue={v.profesionalId ?? profesionalDefecto}
        opciones={profesionales.map((p) => [p.id, p.nombre] as const)}
        error={e.profesionalId}
      />
      <Campo
        etiqueta="Fecha"
        name="fecha"
        tipo="fecha"
        required
        defaultValue={v.fecha ?? fecha}
        error={e.fecha}
      />
      <Campo
        etiqueta="Hora"
        name="hora"
        tipo="hora"
        required
        defaultValue={v.hora ?? hora}
        error={e.hora}
      />
      <Campo
        etiqueta="Duración (minutos)"
        name="duracion"
        inputMode="numeric"
        pattern="[0-9]*"
        defaultValue={v.duracion ?? String(duracion)}
        error={e.duracion}
      />
      <Campo
        etiqueta="Motivo (no se envía en recordatorios)"
        name="motivo"
        className="md:col-span-2"
        defaultValue={v.motivo ?? motivo}
        placeholder="Ej.: Control, primera consulta…"
        error={e.motivo}
      />
      <AreaTexto
        etiqueta="Notas internas"
        name="notas"
        rows={2}
        className="md:col-span-2"
        defaultValue={v.notas}
      />
      <div className="md:col-span-2">
        <BotonEnviar className="w-full md:w-auto">Guardar cita</BotonEnviar>
      </div>
    </form>
  );
}

/** Admisión sin cita: el paciente pasa a la sala de espera (o se atiende en el acto). */
export function FormAdmision({
  profesionales,
  profesionalDefecto,
  paciente,
  puedeAtender,
  puedeRegistrar,
  usuarioId,
}: {
  profesionales: { id: string; nombre: string }[];
  profesionalDefecto?: string;
  paciente?: PacienteInicial | null;
  puedeAtender: boolean;
  puedeRegistrar: boolean;
  usuarioId: string;
}) {
  const [estado, enviar] = useActionState(accionAdmitir, {});
  const v = (estado.valores ?? {}) as Record<string, string>;
  const e = estado.campos ?? {};
  const [profesional, setProfesional] = useState(v.profesionalId ?? profesionalDefecto ?? "");
  // «Atender ahora» solo si la atención será del propio profesional.
  const atenderAhora = puedeAtender && profesional === usuarioId;
  return (
    <form
      action={enviar}
      className="grid grid-cols-1 gap-4 md:grid-cols-2"
      aria-label="Admisión sin cita"
    >
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} />
      </div>
      <div className="flex flex-col gap-2 md:col-span-2">
        <SelectorPaciente inicial={paciente} error={e.pacienteId} required />
        {puedeRegistrar ? (
          <Link
            href="/pacientes/nuevo?admitir=1"
            className="inline-flex min-h-tactil items-center self-start font-medium text-primario underline-offset-4 hover:underline"
          >
            ¿Paciente nuevo? Registrarlo y admitir
          </Link>
        ) : null}
      </div>
      <Selector
        etiqueta="Profesional"
        name="profesionalId"
        required
        value={profesional}
        onChange={(ev) => setProfesional(ev.target.value)}
        opciones={profesionales.map((p) => [p.id, p.nombre] as const)}
        error={e.profesionalId}
      />
      <Campo
        etiqueta="Motivo (opcional)"
        name="motivo"
        defaultValue={v.motivo}
        placeholder="Ej.: dolor de garganta, control…"
        error={e.motivo}
      />
      <AreaTexto
        etiqueta="Notas internas"
        name="notas"
        rows={2}
        className="md:col-span-2"
        defaultValue={v.notas}
      />
      <div className="flex flex-col gap-2 sm:flex-row md:col-span-2">
        <BotonEnviar
          variante={atenderAhora ? "secundario" : "primario"}
          pendiente="Admitiendo…"
          data-testid="admitir"
        >
          Admitir a sala de espera
        </BotonEnviar>
        {atenderAhora ? (
          <BotonEnviar name="atender" value="1" pendiente="Abriendo…" data-testid="admitir-atender">
            Admitir y atender ahora
          </BotonEnviar>
        ) : null}
      </div>
    </form>
  );
}

export function FormReprogramar({
  id,
  fecha,
  hora,
  duracion,
}: {
  id: string;
  fecha: string;
  hora: string;
  duracion: number;
}) {
  const [estado, enviar] = useActionState(accionReprogramar.bind(null, id), {});
  const e = estado.campos ?? {};
  return (
    <form action={enviar} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div className="sm:col-span-3">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Campo
        etiqueta="Nueva fecha"
        name="fecha"
        tipo="fecha"
        required
        defaultValue={fecha}
        error={e.fecha}
      />
      <Campo
        etiqueta="Nueva hora"
        name="hora"
        tipo="hora"
        required
        defaultValue={hora}
        error={e.hora}
      />
      <Campo
        etiqueta="Duración (min)"
        name="duracion"
        inputMode="numeric"
        pattern="[0-9]*"
        defaultValue={String(duracion)}
        error={e.duracion}
      />
      <div className="sm:col-span-3">
        <BotonEnviar variante="secundario" className="w-full sm:w-auto">
          Reprogramar
        </BotonEnviar>
      </div>
    </form>
  );
}

export function FormEspera() {
  const [estado, enviar] = useActionState(accionAgregarEspera, {});
  const [version, setVersion] = useState(0);
  const ultimo = useRef(estado);
  useEffect(() => {
    // Tras agregar, se reinicia el formulario (incluido el selector de paciente).
    if (estado !== ultimo.current && estado.ok) setVersion((n) => n + 1);
    ultimo.current = estado;
  }, [estado]);
  const e = estado.campos ?? {};
  return (
    <form action={enviar} className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <div className="md:col-span-2" key={version}>
        <SelectorPaciente error={e.pacienteId} required />
      </div>
      <Campo etiqueta="Motivo" name="motivo" required error={e.motivo} key={`m${version}`} />
      <Selector
        etiqueta="Prioridad"
        name="prioridad"
        opciones={[
          ["NORMAL", "Normal"],
          ["ALTA", "Alta"],
        ]}
      />
      <Campo
        etiqueta="Preferencia de horario"
        name="preferencia"
        placeholder="Ej.: mañanas"
        className="md:col-span-2"
        key={`p${version}`}
      />
      <div className="md:col-span-2">
        <BotonEnviar className="w-full md:w-auto">Agregar a la lista</BotonEnviar>
      </div>
    </form>
  );
}
