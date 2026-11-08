"use client";

import { useActionState } from "react";
import { Campo } from "@/components/ui/campo";
import {
  AvisoFormulario,
  BotonEnviar,
  Casilla,
  Seccion,
  Selector,
} from "@/components/ui/formulario";
import { accionGuardarConfiguracion } from "../acciones";

interface Config {
  nombreConsultorio: string;
  direccion: string;
  telefono: string;
  email: string;
  ruc: string;
  comprobanteTipoDefecto: string;
  prefijoNhc: string;
  retencionAnios: number;
  asistenteVeClinico: boolean;
}

export function FormConfiguracion({ inicial }: { inicial: Config }) {
  const [estado, enviar] = useActionState(accionGuardarConfiguracion, {});
  const e = estado.campos ?? {};
  return (
    <form action={enviar} className="flex flex-col gap-6">
      <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      <Seccion titulo="Datos del consultorio">
        <Campo
          etiqueta="Nombre"
          name="nombreConsultorio"
          required
          defaultValue={inicial.nombreConsultorio}
          error={e.nombreConsultorio}
          className="md:col-span-2"
        />
        <Campo
          etiqueta="Dirección"
          name="direccion"
          defaultValue={inicial.direccion}
          className="md:col-span-2"
        />
        <Campo
          etiqueta="Teléfono"
          name="telefono"
          tipo="telefono"
          defaultValue={inicial.telefono}
        />
        <Campo
          etiqueta="Correo"
          name="email"
          tipo="email"
          defaultValue={inicial.email}
          error={e.email}
        />
        <Campo
          etiqueta="RUC"
          name="ruc"
          tipo="documento"
          maxLength={11}
          defaultValue={inicial.ruc}
          error={e.ruc}
        />
      </Seccion>
      <Seccion titulo="Opciones (ver pendientes legales)">
        <Selector
          etiqueta="Comprobante externo por defecto"
          name="comprobanteTipoDefecto"
          defaultValue={inicial.comprobanteTipoDefecto}
          ayuda="El sistema no emite comprobantes: solo registra el número emitido en SUNAT."
          opciones={[
            ["RECIBO_HONORARIOS_ELECTRONICO", "Recibo por honorarios electrónico"],
            ["BOLETA_ELECTRONICA", "Boleta de venta electrónica"],
            ["FACTURA_ELECTRONICA", "Factura electrónica"],
            ["NINGUNO", "Ninguno"],
          ]}
        />
        <Campo
          etiqueta="Prefijo del N.º de historia"
          name="prefijoNhc"
          defaultValue={inicial.prefijoNhc}
          error={e.prefijoNhc}
        />
        <Campo
          etiqueta="Retención de historias (años)"
          name="retencionAnios"
          tipo="documento"
          defaultValue={String(inicial.retencionAnios)}
          ayuda="Mínimo 20. Las historias nunca se borran automáticamente."
          error={e.retencionAnios}
        />
        <Casilla
          etiqueta="El Asistente puede leer texto clínico"
          name="asistenteVeClinico"
          defaultChecked={inicial.asistenteVeClinico}
          ayuda="Desactivado por defecto: el Asistente solo ve identidad, alergias y riesgos."
          className="md:col-span-2"
        />
      </Seccion>
      <div className="flex justify-end">
        <BotonEnviar className="w-full md:w-auto">Guardar configuración</BotonEnviar>
      </div>
    </form>
  );
}
