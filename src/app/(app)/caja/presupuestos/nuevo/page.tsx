import type { Metadata } from "next";
import Link from "next/link";
import { Tarjeta } from "@/components/ui/basicos";
import { IconoVolver } from "@/components/ui/iconos";
import { sumarDias } from "@/lib/agenda-fechas";
import { hoyISO } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import { datosFormularioCuenta } from "../../datos-formulario";
import { FormularioCuenta } from "../../formulario-cuenta";

export const metadata: Metadata = { title: "Nuevo presupuesto" };

export default async function NuevoPresupuestoPage({
  searchParams,
}: {
  searchParams: Promise<{ paciente?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await exigirContexto();
  await exigir(ctx, "caja.cobrar", { accion: "PRESUPUESTO_CREAR" });
  const d = await datosFormularioCuenta(ctx, sp.paciente);
  return (
    <>
      <Link
        href="/caja?tab=presupuestos"
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> Caja
      </Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Nuevo presupuesto</h1>
      <Tarjeta>
        <FormularioCuenta modo="presupuesto" {...d} vigenciaDefecto={sumarDias(hoyISO(), 30)} />
      </Tarjeta>
    </>
  );
}
