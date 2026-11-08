import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EstadoVacio, Tarjeta } from "@/components/ui/basicos";
import { IconoVolver } from "@/components/ui/iconos";
import { esMenor, nombreCompleto } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import { plantillasVigentes } from "@/server/datos/documentos";
import { obtenerFicha } from "@/server/datos/pacientes";
import { FormConsentimiento } from "../../documentos/formularios";

export const metadata: Metadata = { title: "Nuevo consentimiento" };

const UUID = /^[0-9a-f-]{36}$/;

export default async function NuevoConsentimientoPage({
  searchParams,
}: {
  searchParams: Promise<{ paciente?: string; atencion?: string }>;
}) {
  const sp = await searchParams;
  if (!sp.paciente || !UUID.test(sp.paciente)) notFound();
  const ctx = await exigirContexto();
  await exigir(ctx, "documento.emitir", { accion: "CONSENTIMIENTO_CREAR" });
  const ficha = await obtenerFicha(ctx, sp.paciente).catch(() => notFound());
  const p = ficha.paciente;
  const atencionId = sp.atencion && UUID.test(sp.atencion) ? sp.atencion : undefined;
  const plantillas = (await plantillasVigentes(ctx, "CONSENTIMIENTO")).filter((x) => x.activa);
  const firmantes: [string, string][] = [
    ...(esMenor(p.fechaNac)
      ? []
      : [["PACIENTE", `El paciente (${nombreCompleto(p)})`] as [string, string]]),
    ...ficha.responsables.map((r) => [r.id, `${r.nombre} (${r.parentesco})`] as [string, string]),
  ];
  return (
    <>
      <Link
        href={atencionId ? `/atenciones/${atencionId}` : `/pacientes/${p.id}?tab=documentos`}
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> {atencionId ? "Atención" : nombreCompleto(p)}
      </Link>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Consentimiento informado</h1>
      <p className="mb-4 text-texto-suave">
        Se genera el documento para imprimir. Después de la firma, se carga escaneado o
        fotografiado. No es una firma digital.
      </p>
      {!firmantes.length ? (
        <EstadoVacio>
          El paciente es menor de edad y no tiene responsables registrados. Agrega uno en la ficha.
        </EstadoVacio>
      ) : plantillas.length ? (
        <Tarjeta>
          <FormConsentimiento
            pacienteId={p.id}
            atencionId={atencionId}
            plantillas={plantillas.map((x) => ({
              id: x.id,
              nombre: x.nombre,
              version: x.version,
              tipo: x.tipo,
            }))}
            firmantes={firmantes}
          />
        </Tarjeta>
      ) : (
        <EstadoVacio>No hay plantillas de consentimiento activas.</EstadoVacio>
      )}
    </>
  );
}
