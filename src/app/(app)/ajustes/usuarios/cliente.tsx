"use client";

import { useActionState } from "react";
import { Campo } from "@/components/ui/campo";
import { AvisoFormulario, BotonEnviar } from "@/components/ui/formulario";
import {
  accionCrearUsuario,
  accionEditarUsuario,
  accionRestablecer,
  type EstadoCredenciales,
} from "../acciones";

/** Credenciales iniciales: se muestran una sola vez y no se guardan en claro. */
function Credenciales({ c }: { c: NonNullable<EstadoCredenciales["credenciales"]> }) {
  return (
    <div
      role="status"
      className="rounded-xl border-2 border-aviso bg-aviso-suave p-4"
      data-testid="credenciales"
    >
      <p className="mb-2 font-semibold">
        Entrega estas credenciales en persona. No se volverán a mostrar.
      </p>
      <dl className="mb-3 grid grid-cols-1 gap-1">
        <div>
          <dt className="text-sm text-texto-suave">Usuario</dt>
          <dd className="font-mono">{c.usuario}</dd>
        </div>
        <div>
          <dt className="text-sm text-texto-suave">Contraseña temporal (se cambia al entrar)</dt>
          <dd className="font-mono break-all" data-testid="password-temporal">
            {c.password}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-texto-suave">Secreto TOTP (si no puede escanear)</dt>
          <dd className="font-mono break-all" data-testid="secreto-totp">
            {c.secreto}
          </dd>
        </div>
      </dl>
      {/* eslint-disable-next-line @next/next/no-img-element -- QR generado en el servidor como data: URL */}
      <img
        src={c.qr}
        alt="Código QR para la app de autenticación"
        width={220}
        height={220}
        className="rounded bg-white p-1"
      />
    </div>
  );
}

const ROLES: [string, string][] = [
  ["PROFESIONAL", "Profesional"],
  ["ASISTENTE", "Asistente"],
  ["ADMIN", "Administrador"],
];

export function FormNuevoUsuario() {
  const [estado, enviar] = useActionState(accionCrearUsuario, {});
  const e = estado.campos ?? {};
  const v = (estado.valores ?? {}) as Record<string, string>;
  if (estado.credenciales) return <Credenciales c={estado.credenciales} />;
  return (
    <form
      action={enviar}
      aria-label="Nuevo usuario"
      className="grid grid-cols-1 gap-4 md:grid-cols-2"
    >
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} />
      </div>
      <Campo
        etiqueta="Usuario"
        name="usuario"
        required
        autoCapitalize="none"
        defaultValue={v.usuario}
        error={e.usuario}
      />
      <Campo
        etiqueta="Nombre completo"
        name="nombre"
        required
        defaultValue={v.nombre}
        error={e.nombre}
      />
      <fieldset className="md:col-span-2">
        <legend className="mb-1 text-sm font-medium">Roles</legend>
        <div className="flex flex-wrap gap-x-6">
          {ROLES.map(([valor, texto]) => (
            <label key={valor} className="inline-flex min-h-tactil items-center gap-2">
              <input
                type="checkbox"
                name="roles"
                value={valor}
                className="size-6 accent-primario"
              />
              {texto}
            </label>
          ))}
        </div>
        {e.roles ? <p className="text-sm font-medium text-peligro">{e.roles}</p> : null}
      </fieldset>
      <Campo
        etiqueta="Colegiatura (obligatoria para Profesional)"
        name="colegiatura"
        defaultValue={v.colegiatura}
        error={e.colegiatura}
      />
      <Campo
        etiqueta="Siglas del colegio"
        name="colegio"
        defaultValue={v.colegio ?? "CMP"}
        error={e.colegio}
      />
      <Campo
        etiqueta="RNE (Registro Nacional de Especialista)"
        name="rne"
        defaultValue={v.rne}
        error={e.rne}
        ayuda="En documentos: CMP35132-RNE28290"
      />
      <Campo etiqueta="Especialidad" name="especialidad" defaultValue={v.especialidad} />
      <Campo etiqueta="Correo" name="email" tipo="email" defaultValue={v.email} error={e.email} />
      <div className="flex items-end">
        <BotonEnviar className="w-full md:w-auto">Crear usuario</BotonEnviar>
      </div>
    </form>
  );
}

export function RestablecerAcceso({ id, nombre }: { id: string; nombre: string }) {
  const [estado, enviar] = useActionState(accionRestablecer, {});
  if (estado.credenciales) return <Credenciales c={estado.credenciales} />;
  return (
    <form action={enviar}>
      <input type="hidden" name="id" value={id} />
      <AvisoFormulario error={estado.error} />
      <BotonEnviar
        variante="secundario"
        pendiente="Restableciendo…"
        aria-label={`Restablecer acceso de ${nombre}`}
      >
        Restablecer acceso
      </BotonEnviar>
    </form>
  );
}

export function FormEditarUsuario({
  id,
  inicial,
}: {
  id: string;
  inicial: {
    nombre: string;
    roles: string[];
    colegiatura: string;
    colegio: string;
    rne: string;
    especialidad: string;
    email: string;
  };
}) {
  const [estado, enviar] = useActionState(accionEditarUsuario.bind(null, id), {});
  const e = estado.campos ?? {};
  return (
    <form
      action={enviar}
      aria-label={`Editar ${inicial.nombre}`}
      className="grid grid-cols-1 gap-3 md:grid-cols-2"
    >
      <div className="md:col-span-2">
        <AvisoFormulario error={estado.error} mensaje={estado.ok ? estado.mensaje : undefined} />
      </div>
      <Campo
        etiqueta="Nombre"
        name="nombre"
        required
        defaultValue={inicial.nombre}
        error={e.nombre}
        className="md:col-span-2"
      />
      <fieldset className="md:col-span-2">
        <legend className="text-sm font-medium">Roles</legend>
        <div className="flex flex-wrap gap-4">
          {ROLES.map(([valor, texto]) => (
            <label key={valor} className="inline-flex min-h-tactil items-center gap-2">
              <input
                type="checkbox"
                name="roles"
                value={valor}
                defaultChecked={inicial.roles.includes(valor)}
                className="size-6 accent-primario"
              />
              {texto}
            </label>
          ))}
        </div>
        {e.roles ? <p className="text-sm font-medium text-peligro">{e.roles}</p> : null}
      </fieldset>
      <Campo
        etiqueta="Colegiatura"
        name="colegiatura"
        defaultValue={inicial.colegiatura}
        error={e.colegiatura}
      />
      <Campo
        etiqueta="Siglas del colegio"
        name="colegio"
        defaultValue={inicial.colegio}
        error={e.colegio}
      />
      <Campo
        etiqueta="RNE (Registro Nacional de Especialista)"
        name="rne"
        defaultValue={inicial.rne}
        error={e.rne}
        ayuda="En documentos: CMP35132-RNE28290. Los documentos ya emitidos conservan su registro."
      />
      <Campo etiqueta="Especialidad" name="especialidad" defaultValue={inicial.especialidad} />
      <Campo
        etiqueta="Correo"
        name="email"
        tipo="email"
        defaultValue={inicial.email}
        error={e.email}
      />
      <div className="flex items-end">
        <BotonEnviar className="w-full md:w-auto">Guardar cambios</BotonEnviar>
      </div>
    </form>
  );
}
