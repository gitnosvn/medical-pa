import type { Metadata } from "next";
import Link from "next/link";
import { Tarjeta } from "@/components/ui/basicos";
import { IconoVolver } from "@/components/ui/iconos";
import { nombreCompleto } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir, puede } from "@/server/contexto";
import { profesionalesActivos } from "@/server/datos/agenda";
import { obtenerPacienteBasico } from "@/server/datos/pacientes";
import { FormAdmision } from "../formularios";

export const metadata: Metadata = { title: "Admisión sin cita" };

const UUID = /^[0-9a-f-]{36}$/;

export default async function AdmisionPage({
  searchParams,
}: {
  searchParams: Promise<{ paciente?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await exigirContexto();
  await exigir(ctx, "agenda.gestionar", { accion: "ADMISION_SIN_CITA" });
  const profesionales = await profesionalesActivos(ctx);
  const p =
    sp.paciente && UUID.test(sp.paciente)
      ? await obtenerPacienteBasico(ctx, sp.paciente).catch(() => null)
      : null;
  const esProfesional = ctx.usuario.roles.includes("PROFESIONAL") && puede(ctx, "clinico.escribir");
  return (
    <>
      <Link
        href="/hoy"
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> Hoy
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Admisión sin cita</h1>
      <p className="mb-4 text-texto-suave">
        Para pacientes que llegan sin reserva: pasan directamente a la sala de espera y se atienden
        por orden de llegada. No ocupa horario de la agenda ni envía recordatorios.
      </p>
      {profesionales.length ? (
        <Tarjeta>
          <FormAdmision
            profesionales={profesionales}
            profesionalDefecto={
              profesionales.find((x) => x.id === ctx.usuario.id)?.id ?? profesionales[0]?.id
            }
            paciente={
              p
                ? {
                    id: p.id,
                    nhc: p.nhc,
                    nombre: nombreCompleto(p),
                    documento: `${p.tipoDocumento} ${p.numeroDocumento}`,
                  }
                : null
            }
            puedeAtender={esProfesional}
            puedeRegistrar={puede(ctx, "paciente.editar")}
            usuarioId={ctx.usuario.id}
          />
        </Tarjeta>
      ) : (
        <p className="text-texto-suave">No hay profesionales activos.</p>
      )}
    </>
  );
}
