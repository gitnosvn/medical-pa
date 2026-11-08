"use client";

import { useActionState } from "react";
import { AvisoFormulario, BotonEnviar } from "@/components/ui/formulario";
import { accionVerificarAuditoria } from "../acciones";

export function VerificarCadena() {
  const [estado, enviar] = useActionState(accionVerificarAuditoria, {});
  return (
    <form action={enviar} className="flex flex-col gap-2">
      <AvisoFormulario error={estado.error} mensaje={estado.mensaje} />
      <BotonEnviar variante="secundario" pendiente="Verificando…" className="self-start">
        Verificar integridad de la auditoría
      </BotonEnviar>
    </form>
  );
}
