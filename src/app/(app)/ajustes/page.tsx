import type { Metadata } from "next";
import Link from "next/link";
import { EncabezadoPagina, Tarjeta } from "@/components/ui/basicos";
import { exigirContexto } from "@/server/auth/sesion-next";
import { puede } from "@/server/contexto";

export const metadata: Metadata = { title: "Ajustes" };

const enlace =
  "inline-flex min-h-tactil items-center font-medium text-primario underline underline-offset-4";

export default async function AjustesPage() {
  const ctx = await exigirContexto();
  const secciones = [
    {
      permiso: "config.gestionar",
      href: "/ajustes/consultorio",
      titulo: "Consultorio",
      texto: "Datos, comprobante por defecto, retención y acceso del Asistente.",
    },
    {
      permiso: "usuarios.gestionar",
      href: "/ajustes/usuarios",
      titulo: "Usuarios",
      texto: "Altas, roles, restablecer acceso y desactivar.",
    },
    {
      permiso: "auditoria.leer",
      href: "/ajustes/auditoria",
      titulo: "Auditoría",
      texto: "Accesos, lecturas de historias, cambios y exportaciones; verificación de integridad.",
    },
    {
      permiso: "tarifas.gestionar",
      href: "/ajustes/tarifas",
      titulo: "Tarifas y aseguradoras",
      texto: "Actos cobrables, precios particulares y por aseguradora, con vigencia.",
    },
    {
      permiso: "medicamentos.gestionar",
      href: "/ajustes/medicamentos",
      titulo: "Medicamentos",
      texto: "Catálogo propio para las recetas (alta y desactivación; importación por CSV).",
    },
    {
      permiso: "plantillas.gestionar",
      href: "/ajustes/plantillas",
      titulo: "Plantillas de documentos",
      texto: "Justificantes, descansos, informes y consentimientos (versionadas).",
    },
    {
      permiso: "incidentes.gestionar",
      href: "/ajustes/incidentes",
      titulo: "Incidentes de seguridad",
      texto: "Registro de incidentes, medidas y notificaciones.",
    },
  ] as const;
  return (
    <>
      <EncabezadoPagina
        titulo="Ajustes"
        descripcion="Configuración del consultorio y del sistema."
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {secciones
          .filter((s) => puede(ctx, s.permiso))
          .map((s) => (
            <Tarjeta key={s.href} titulo={s.titulo}>
              <p className="mb-2 text-texto-suave">{s.texto}</p>
              <Link href={s.href} className={enlace}>
                Abrir {s.titulo.toLowerCase()}
              </Link>
            </Tarjeta>
          ))}
        <Tarjeta titulo="Mi cuenta">
          <p className="mb-2 text-texto-suave">
            {ctx.usuario.nombre} ({ctx.usuario.usuario})
          </p>
          <Link href="/cuenta/contrasena" className={enlace}>
            Cambiar contraseña
          </Link>
        </Tarjeta>
        <Tarjeta titulo="Interfaz">
          <Link href="/ajustes/sistema-diseno" className={enlace}>
            Ver el sistema de diseño
          </Link>
        </Tarjeta>
      </div>
    </>
  );
}
