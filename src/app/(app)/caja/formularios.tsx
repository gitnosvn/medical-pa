"use client";

import { useActionState, useEffect, useRef } from "react";
import { Campo } from "@/components/ui/campo";
import { AvisoFormulario, BotonEnviar, Selector } from "@/components/ui/formulario";
import { hoyISO } from "@/lib/formato";
import { accionRegistrarComprobante, accionRegistrarPago } from "./acciones";

const aTexto = (c: number) => (c / 100).toFixed(2);

export function FormPago({ cobroId, saldo }: { cobroId: string; saldo: number }) {
  const [estado, enviar] = useActionState(accionRegistrarPago.bind(null, cobroId), {});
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
      <Campo
        etiqueta="Importe (S/)"
        name="importe"
        tipo="importe"
        required
        defaultValue={aTexto(saldo)}
        key={saldo}
        error={e.importe}
      />
      <Selector
        etiqueta="Medio de pago"
        name="medio"
        opciones={[
          ["EFECTIVO", "Efectivo"],
          ["TARJETA", "Tarjeta"],
          ["YAPE_PLIN", "Yape / Plin"],
          ["TRANSFERENCIA", "Transferencia"],
          ["OTRO", "Otro"],
        ]}
        error={e.medio}
      />
      <Campo
        etiqueta="Fecha"
        name="fecha"
        tipo="fecha"
        defaultValue={hoyISO()}
        max={hoyISO()}
        error={e.fecha}
      />
      <Campo etiqueta="Referencia (opcional)" name="referencia" placeholder="N.° de operación" />
      <div className="md:col-span-2">
        <BotonEnviar className="w-full md:w-auto">Registrar pago</BotonEnviar>
      </div>
    </form>
  );
}

export function FormComprobante({
  cobroId,
  total,
  tipoDefecto,
}: {
  cobroId: string;
  total: number;
  tipoDefecto: string;
}) {
  const [estado, enviar] = useActionState(accionRegistrarComprobante.bind(null, cobroId), {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (estado.ok) form.current?.reset();
  }, [estado]);
  const e = estado.campos ?? {};
  return (
    <form ref={form} action={enviar} className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <div className="col-span-2 md:col-span-4">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Selector
        etiqueta="Tipo"
        name="tipo"
        className="col-span-2"
        defaultValue={tipoDefecto === "NINGUNO" ? "RECIBO_HONORARIOS_ELECTRONICO" : tipoDefecto}
        opciones={[
          ["RECIBO_HONORARIOS_ELECTRONICO", "Recibo por honorarios electrónico"],
          ["BOLETA_ELECTRONICA", "Boleta de venta electrónica"],
          ["FACTURA_ELECTRONICA", "Factura electrónica"],
          ["OTRO", "Otro"],
        ]}
      />
      <Campo
        etiqueta="Serie"
        name="serie"
        required
        placeholder="E001"
        maxLength={4}
        autoCapitalize="characters"
        error={e.serie}
      />
      <Campo
        etiqueta="Número"
        name="numero"
        required
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={8}
        error={e.numero}
      />
      <Campo
        etiqueta="Emitido el"
        name="fechaEmision"
        tipo="fecha"
        required
        defaultValue={hoyISO()}
        max={hoyISO()}
        className="col-span-2"
        error={e.fechaEmision}
      />
      <Campo
        etiqueta="Importe (S/)"
        name="importe"
        tipo="importe"
        required
        defaultValue={aTexto(total)}
        className="col-span-2"
        error={e.importe}
      />
      <div className="col-span-2 md:col-span-4">
        <BotonEnviar variante="secundario" className="w-full md:w-auto">
          Vincular comprobante
        </BotonEnviar>
      </div>
    </form>
  );
}
