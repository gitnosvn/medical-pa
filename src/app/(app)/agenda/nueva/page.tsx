import type { Metadata } from "next";
import Link from "next/link";
import { Tarjeta } from "@/components/ui/basicos";
import { IconoVolver } from "@/components/ui/iconos";
import { esFechaIso, esHora } from "@/lib/agenda-fechas";
import { hoyISO, nombreCompleto } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import { obtenerConfiguracion } from "@/server/datos/administracion";
import { obtenerEspera, profesionalesActivos } from "@/server/datos/agenda";
import { obtenerPacienteBasico } from "@/server/datos/pacientes";
import { FormCita } from "../formularios";

export const metadata: Metadata = { title: "Nueva cita" };

const UUID = /^[0-9a-f-]{36}$/;

export default async function NuevaCitaPage({
  searchParams,
}: {
  searchParams: Promise<{ fecha?: string; hora?: string; paciente?: string; espera?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await exigirContexto();
  await exigir(ctx, "agenda.gestionar", { accion: "CITA_CREAR" });
  const [profesionales, conf] = await Promise.all([
    profesionalesActivos(ctx),
    obtenerConfiguracion(ctx.db),
  ]);
  const espera = sp.espera && UUID.test(sp.espera) ? await obtenerEspera(ctx, sp.espera) : null;
  const pacienteId =
    espera?.pacienteId ?? (sp.paciente && UUID.test(sp.paciente) ? sp.paciente : null);
  const p = pacienteId ? await obtenerPacienteBasico(ctx, pacienteId).catch(() => null) : null;
  return (
    <>
      <Link
        href="/agenda"
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> Agenda
      </Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Nueva cita</h1>
      {profesionales.length ? (
        <Tarjeta>
          <FormCita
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
            fecha={sp.fecha && esFechaIso(sp.fecha) ? sp.fecha : hoyISO()}
            hora={sp.hora && esHora(sp.hora) ? sp.hora : undefined}
            duracion={conf?.duracionCitaMinutos ?? 20}
            motivo={espera?.motivo}
            esperaId={espera?.estado === "PENDIENTE" ? espera.id : undefined}
          />
        </Tarjeta>
      ) : (
        <p className="text-texto-suave">No hay profesionales activos para agendar.</p>
      )}
    </>
  );
}
