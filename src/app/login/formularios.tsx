"use client";

import { useActionState } from "react";
import { Campo } from "@/components/ui/campo";
import { AvisoFormulario, BotonEnviar } from "@/components/ui/formulario";
import { accionCambiarPassword, accionCodigo, accionLogin } from "./acciones";

export function FormLogin({ aviso }: { aviso?: string }) {
  const [estado, enviar] = useActionState(accionLogin, {});
  return (
    <form action={enviar} className="flex flex-col gap-4">
      <AvisoFormulario error={estado.error ?? aviso} />
      <Campo
        etiqueta="Usuario"
        name="usuario"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        defaultValue={String(estado.valores?.usuario ?? "")}
      />
      <Campo
        etiqueta="Contraseña"
        name="password"
        tipo="password"
        autoComplete="current-password"
        required
      />
      <BotonEnviar pendiente="Verificando…">Continuar</BotonEnviar>
    </form>
  );
}

export function FormCodigo() {
  const [estado, enviar] = useActionState(accionCodigo, {});
  return (
    <form action={enviar} className="flex flex-col gap-4">
      <AvisoFormulario error={estado.error} />
      <Campo
        etiqueta="Código de 6 dígitos"
        name="codigo"
        tipo="documento"
        autoComplete="one-time-code"
        maxLength={6}
        minLength={6}
        required
        autoFocus
        ayuda="Ábrelo en tu app de autenticación."
      />
      <BotonEnviar pendiente="Verificando…">Entrar</BotonEnviar>
    </form>
  );
}

export function FormCambiarPassword() {
  const [estado, enviar] = useActionState(accionCambiarPassword, {});
  return (
    <form action={enviar} className="flex flex-col gap-4">
      <AvisoFormulario error={estado.error} />
      <Campo
        etiqueta="Contraseña actual"
        name="actual"
        tipo="password"
        autoComplete="current-password"
        required
      />
      <Campo
        etiqueta="Nueva contraseña"
        name="nueva"
        tipo="password"
        autoComplete="new-password"
        minLength={12}
        required
        ayuda="Mínimo 12 caracteres combinando 3 tipos (o una frase de 16+ caracteres)."
        error={estado.campos?.nueva}
      />
      <Campo
        etiqueta="Repite la nueva contraseña"
        name="confirmacion"
        tipo="password"
        autoComplete="new-password"
        required
        error={estado.campos?.confirmacion}
      />
      <BotonEnviar>Guardar contraseña</BotonEnviar>
    </form>
  );
}
