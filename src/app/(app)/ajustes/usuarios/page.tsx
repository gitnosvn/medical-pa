import type { Metadata } from "next";
import { EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui/basicos";
import { Confirmar } from "@/components/ui/confirmar";
import { exigirContexto } from "@/server/auth/sesion-next";
import { listarUsuarios } from "@/server/datos/administracion";
import { registroProfesional } from "@/lib/registro";
import { ETIQUETA_ROL } from "@/server/permisos";
import { accionActivoUsuario } from "../acciones";
import { FormEditarUsuario, FormNuevoUsuario, RestablecerAcceso } from "./cliente";

export const metadata: Metadata = { title: "Usuarios" };

export default async function UsuariosPage() {
  const ctx = await exigirContexto();
  const usuarios = await listarUsuarios(ctx);
  return (
    <>
      <EncabezadoPagina
        titulo="Usuarios"
        descripcion="Un profesional y, como máximo, una persona asistente."
      />
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col gap-3" aria-label="Usuarios">
          {usuarios.map((u) => (
            <li key={u.id} className="rounded-xl border border-borde bg-superficie p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold break-words">{u.nombre}</p>
                  <p className="text-sm text-texto-suave">
                    {u.usuario} · {u.roles.map((r) => ETIQUETA_ROL[r]).join(", ")}
                    {u.colegiatura ? ` · ${registroProfesional(u)}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {!u.activo ? (
                    <Insignia tono="peligro">Inactivo</Insignia>
                  ) : (
                    <Insignia tono="exito">Activo</Insignia>
                  )}
                  {u.bloqueadoHasta && u.bloqueadoHasta > new Date() ? (
                    <Insignia tono="aviso">Bloqueado</Insignia>
                  ) : null}
                  {u.debeCambiarPassword ? (
                    <Insignia tono="aviso">Contraseña temporal</Insignia>
                  ) : null}
                </div>
              </div>
              <details className="mt-3">
                <summary className="inline-flex min-h-tactil cursor-pointer items-center font-medium text-primario">
                  Editar datos
                </summary>
                <div className="pt-2">
                  <FormEditarUsuario
                    id={u.id}
                    inicial={{
                      nombre: u.nombre,
                      roles: u.roles,
                      colegiatura: u.colegiatura ?? "",
                      colegio: u.colegio,
                      rne: u.rne ?? "",
                      especialidad: u.especialidad ?? "",
                      email: u.email ?? "",
                    }}
                  />
                </div>
              </details>
              {u.id !== ctx.usuario.id ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <RestablecerAcceso id={u.id} nombre={u.nombre} />
                  <Confirmar
                    textoBoton={u.activo ? "Desactivar" : "Activar"}
                    titulo={u.activo ? "Desactivar usuario" : "Activar usuario"}
                    descripcion={
                      u.activo
                        ? `${u.nombre} no podrá entrar y se cerrarán sus sesiones. Sus registros se conservan.`
                        : `${u.nombre} podrá volver a entrar.`
                    }
                    textoConfirmar={u.activo ? "Desactivar" : "Activar"}
                    variante={u.activo ? "peligro" : "primario"}
                    accion={accionActivoUsuario}
                    campos={{ id: u.id, activo: String(!u.activo) }}
                  />
                </div>
              ) : (
                <p className="mt-2 text-sm text-texto-suave">Es tu usuario.</p>
              )}
            </li>
          ))}
        </ul>
        <Tarjeta titulo="Nuevo usuario">
          <FormNuevoUsuario />
        </Tarjeta>
      </div>
    </>
  );
}
