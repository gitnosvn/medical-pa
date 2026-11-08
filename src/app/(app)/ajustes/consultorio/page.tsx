import type { Metadata } from "next";
import { EncabezadoPagina, Tarjeta } from "@/components/ui/basicos";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import { obtenerConfiguracion } from "@/server/datos/administracion";
import { FormConfiguracion } from "./form";

export const metadata: Metadata = { title: "Consultorio" };

export default async function ConsultorioPage() {
  const ctx = await exigirContexto();
  await exigir(ctx, "config.gestionar", { accion: "CONFIG_LEER" });
  const c = await obtenerConfiguracion(ctx.db);
  return (
    <>
      <EncabezadoPagina
        titulo="Consultorio"
        descripcion="Opciones configurables documentadas en docs/decisiones.md."
      />
      <Tarjeta>
        <FormConfiguracion
          inicial={{
            nombreConsultorio: c?.nombreConsultorio ?? "",
            direccion: c?.direccion ?? "",
            telefono: c?.telefono ?? "",
            email: c?.email ?? "",
            ruc: c?.ruc ?? "",
            comprobanteTipoDefecto: c?.comprobanteTipoDefecto ?? "RECIBO_HONORARIOS_ELECTRONICO",
            prefijoNhc: c?.prefijoNhc ?? "",
            retencionAnios: c?.retencionAnios ?? 20,
            asistenteVeClinico: c?.asistenteVeClinico ?? false,
            duracionCitaMinutos: c?.duracionCitaMinutos ?? 20,
            agendaHoraInicio: c?.agendaHoraInicio ?? "08:00",
            agendaHoraFin: c?.agendaHoraFin ?? "20:00",
            recordatoriosActivos: c?.recordatoriosActivos ?? false,
            recordatorioHorasAntes: c?.recordatorioHorasAntes ?? 24,
            firmaDigitalHabilitada: c?.firmaDigitalHabilitada ?? false,
          }}
        />
      </Tarjeta>
    </>
  );
}
