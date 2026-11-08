"use client";

import { useActionState, useState } from "react";
import { Campo } from "@/components/ui/campo";
import {
  AvisoFormulario,
  BotonEnviar,
  Casilla,
  Seccion,
  Selector,
} from "@/components/ui/formulario";
import { esMenor } from "@/lib/formato";
import type { EstadoAccion } from "@/server/acciones";

const DOCUMENTOS = [
  ["DNI", "DNI"],
  ["CE", "Carné de extranjería"],
  ["PAS", "Pasaporte"],
  ["CPP", "Carné de permiso temporal"],
  ["CNV", "Certificado de nacido vivo"],
  ["OTRO", "Otro"],
] as const;

export interface ValoresPaciente {
  tipoDocumento?: string;
  numeroDocumento?: string;
  documentoProvisional?: boolean;
  nombres?: string;
  apellido1?: string;
  apellido2?: string | null;
  sexo?: string;
  fechaNac?: string;
  telefono?: string | null;
  email?: string | null;
  domicilio?: string | null;
  estadoCivil?: string | null;
  instruccion?: string | null;
  ocupacion?: string | null;
  grupoSanguineo?: string | null;
  factorRh?: string | null;
  seguro?: string | null;
  recordatorioCanal?: string;
  recordatorioConsentidoEn?: Date | string | null;
  recordatorioConsentimiento?: boolean;
}

export function FormPaciente({
  accion,
  inicial = {},
  tieneResponsable = false,
  textoEnviar = "Guardar paciente",
}: {
  accion: (e: EstadoAccion, fd: FormData) => Promise<EstadoAccion>;
  inicial?: ValoresPaciente;
  tieneResponsable?: boolean;
  textoEnviar?: string;
}) {
  const [estado, enviar] = useActionState(accion, {});
  const v = { ...inicial, ...(estado.valores as ValoresPaciente | undefined) };
  const [fechaNac, setFechaNac] = useState(v.fechaNac ?? "");
  const [sinDoc, setSinDoc] = useState(!!inicial.documentoProvisional && !estado.valores);
  const [tipoDoc, setTipoDoc] = useState(v.tipoDocumento ?? "DNI");
  const menor =
    /^\d{4}-\d{2}-\d{2}$/.test(fechaNac) &&
    fechaNac <= new Date().toISOString().slice(0, 10) &&
    esMenor(fechaNac);
  const err = estado.campos ?? {};
  const r = (estado.valores?.responsable ?? {}) as Record<string, string>;

  return (
    <form action={enviar} className="flex flex-col gap-6" noValidate={false}>
      <AvisoFormulario error={estado.error} />

      <Seccion titulo="Identificación">
        {/* Los controles deshabilitados no se envían: se fija el tipo explícitamente. */}
        {sinDoc ? <input type="hidden" name="tipoDocumento" value="OTRO" /> : null}
        <Selector
          etiqueta="Tipo de documento"
          name="tipoDocumento"
          opciones={DOCUMENTOS}
          value={tipoDoc}
          onChange={(e) => setTipoDoc(e.target.value)}
          disabled={sinDoc}
        />
        <Campo
          etiqueta="Número de documento"
          name="numeroDocumento"
          tipo={tipoDoc === "DNI" ? "documento" : "texto"}
          defaultValue={sinDoc ? "" : (v.numeroDocumento ?? "")}
          disabled={sinDoc}
          required={!sinDoc}
          maxLength={tipoDoc === "DNI" ? 8 : 20}
          error={err.numeroDocumento}
        />
        <Casilla
          etiqueta="Sin documento (asignar número provisional)"
          name="sinDocumento"
          checked={sinDoc}
          onChange={(e) => setSinDoc(e.target.checked)}
          className="md:col-span-2"
        />
        <Campo
          etiqueta="Nombres"
          name="nombres"
          defaultValue={v.nombres ?? ""}
          required
          autoComplete="off"
          error={err.nombres}
        />
        <Campo
          etiqueta="Primer apellido"
          name="apellido1"
          defaultValue={v.apellido1 ?? ""}
          required
          autoComplete="off"
          error={err.apellido1}
        />
        <Campo
          etiqueta="Segundo apellido"
          name="apellido2"
          defaultValue={v.apellido2 ?? ""}
          autoComplete="off"
        />
        <Selector
          etiqueta="Sexo"
          name="sexo"
          required
          defaultValue={v.sexo ?? ""}
          opciones={[
            ["", "Elegir…"],
            ["F", "Femenino"],
            ["M", "Masculino"],
            ["X", "No especificado"],
          ]}
          error={err.sexo}
        />
        <Campo
          etiqueta="Fecha de nacimiento"
          name="fechaNac"
          tipo="fecha"
          required
          value={fechaNac}
          onChange={(e) => setFechaNac(e.target.value)}
          max={new Date().toISOString().slice(0, 10)}
          error={err.fechaNac}
          ayuda={menor ? "Menor de edad: se requiere un responsable." : undefined}
        />
      </Seccion>

      {menor && !tieneResponsable ? (
        <Seccion titulo="Responsable (obligatorio para menores)">
          <Campo
            etiqueta="Nombre completo"
            name="responsable.nombre"
            defaultValue={r.nombre ?? ""}
            required
            error={err["responsable.nombre"]}
          />
          <Campo
            etiqueta="Parentesco"
            name="responsable.parentesco"
            defaultValue={r.parentesco ?? ""}
            required
            placeholder="Madre, padre, tutor…"
            error={err["responsable.parentesco"]}
          />
          <Selector
            etiqueta="Tipo de documento"
            name="responsable.tipoDocumento"
            opciones={DOCUMENTOS}
            defaultValue={r.tipoDocumento ?? "DNI"}
          />
          <Campo
            etiqueta="Número de documento"
            name="responsable.numeroDocumento"
            tipo="documento"
            defaultValue={r.numeroDocumento ?? ""}
            required
            error={err["responsable.numeroDocumento"]}
          />
          <Campo
            etiqueta="Teléfono"
            name="responsable.telefono"
            tipo="telefono"
            defaultValue={r.telefono ?? ""}
          />
          <Campo
            etiqueta="Domicilio"
            name="responsable.domicilio"
            defaultValue={r.domicilio ?? ""}
          />
        </Seccion>
      ) : null}

      <Seccion titulo="Contacto">
        <Campo
          etiqueta="Teléfono"
          name="telefono"
          tipo="telefono"
          defaultValue={v.telefono ?? ""}
          error={err.telefono}
        />
        <Campo
          etiqueta="Correo"
          name="email"
          tipo="email"
          defaultValue={v.email ?? ""}
          error={err.email}
        />
        <Campo
          etiqueta="Domicilio"
          name="domicilio"
          defaultValue={v.domicilio ?? ""}
          className="md:col-span-2"
        />
        <Selector
          etiqueta="Recordatorios de cita"
          name="recordatorioCanal"
          defaultValue={v.recordatorioCanal ?? "NINGUNO"}
          opciones={[
            ["NINGUNO", "No enviar"],
            ["EMAIL", "Correo"],
            ["WHATSAPP", "WhatsApp"],
          ]}
          ayuda="Solo fecha, hora y consultorio; nunca datos clínicos."
        />
        <Casilla
          etiqueta="El paciente consiente recibir recordatorios"
          name="recordatorioConsentimiento"
          defaultChecked={
            v.recordatorioConsentimiento ??
            (!!v.recordatorioConsentidoEn && v.recordatorioCanal !== "NINGUNO")
          }
          ayuda={err.recordatorioConsentimiento ?? "Registra la fecha del consentimiento."}
        />
      </Seccion>

      <Seccion titulo="Otros datos">
        <Selector
          etiqueta="Estado civil"
          name="estadoCivil"
          defaultValue={v.estadoCivil ?? ""}
          opciones={[
            ["", "—"],
            ["Soltero(a)", "Soltero(a)"],
            ["Casado(a)", "Casado(a)"],
            ["Conviviente", "Conviviente"],
            ["Divorciado(a)", "Divorciado(a)"],
            ["Viudo(a)", "Viudo(a)"],
          ]}
        />
        <Selector
          etiqueta="Grado de instrucción"
          name="instruccion"
          defaultValue={v.instruccion ?? ""}
          opciones={[
            ["", "—"],
            ["Sin instrucción", "Sin instrucción"],
            ["Primaria", "Primaria"],
            ["Secundaria", "Secundaria"],
            ["Técnico", "Técnico"],
            ["Superior", "Superior"],
          ]}
        />
        <Campo etiqueta="Ocupación" name="ocupacion" defaultValue={v.ocupacion ?? ""} />
        <Campo
          etiqueta="Seguro"
          name="seguro"
          defaultValue={v.seguro ?? ""}
          placeholder="SIS, EsSalud, EPS, particular…"
        />
        <Selector
          etiqueta="Grupo sanguíneo"
          name="grupoSanguineo"
          defaultValue={v.grupoSanguineo ?? ""}
          opciones={[
            ["", "—"],
            ["A", "A"],
            ["B", "B"],
            ["AB", "AB"],
            ["O", "O"],
          ]}
        />
        <Selector
          etiqueta="Factor Rh"
          name="factorRh"
          defaultValue={v.factorRh ?? ""}
          opciones={[
            ["", "—"],
            ["+", "Positivo (+)"],
            ["-", "Negativo (−)"],
          ]}
        />
      </Seccion>

      <div className="flex justify-end">
        <BotonEnviar className="w-full md:w-auto">{textoEnviar}</BotonEnviar>
      </div>
    </form>
  );
}
