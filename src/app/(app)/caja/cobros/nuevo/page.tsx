import type { Metadata } from "next";
import Link from "next/link";
import { Tarjeta } from "@/components/ui/basicos";
import { IconoVolver } from "@/components/ui/iconos";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import { datosFormularioCuenta, esUuid } from "../../datos-formulario";
import { FormularioCuenta } from "../../formulario-cuenta";

export const metadata: Metadata = { title: "Nuevo cobro" };

export default async function NuevoCobroPage({
  searchParams,
}: {
  searchParams: Promise<{ paciente?: string; atencion?: string; cita?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await exigirContexto();
  await exigir(ctx, "caja.cobrar", { accion: "COBRO_CREAR" });
  const d = await datosFormularioCuenta(ctx, sp.paciente);
  const consulta = d.actos.find((a) => a.codigo === "CONS")?.id;
  return (
    <>
      <Link
        href="/caja"
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> Caja
      </Link>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Nuevo cobro</h1>
      <Tarjeta>
        <FormularioCuenta
          modo="cobro"
          {...d}
          atencionId={esUuid(sp.atencion) ? sp.atencion : undefined}
          citaId={esUuid(sp.cita) ? sp.cita : undefined}
          actoInicial={consulta}
        />
      </Tarjeta>
    </>
  );
}
