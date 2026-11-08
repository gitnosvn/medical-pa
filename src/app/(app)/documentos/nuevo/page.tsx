import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EstadoVacio, Tarjeta } from "@/components/ui/basicos";
import { IconoVolver } from "@/components/ui/iconos";
import { nombreCompleto } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { puede } from "@/server/contexto";
import {
  CAMPOS_TIPO,
  plantillasVigentes,
  TIPOS_ADMINISTRATIVOS,
  TIPOS_EMITIBLES,
} from "@/server/datos/documentos";
import { obtenerPacienteBasico } from "@/server/datos/pacientes";
import { FormDocumento } from "../formularios";

export const metadata: Metadata = { title: "Nuevo documento" };

const UUID = /^[0-9a-f-]{36}$/;

export default async function NuevoDocumentoPage({
  searchParams,
}: {
  searchParams: Promise<{ paciente?: string; atencion?: string }>;
}) {
  const sp = await searchParams;
  if (!sp.paciente || !UUID.test(sp.paciente)) notFound();
  const ctx = await exigirContexto();
  const p = await obtenerPacienteBasico(ctx, sp.paciente).catch(() => notFound());
  const atencionId = sp.atencion && UUID.test(sp.atencion) ? sp.atencion : undefined;
  const clinico = puede(ctx, "documento.emitir");
  const admin = puede(ctx, "documento.administrativo");
  const permitidos = TIPOS_EMITIBLES.filter((t) =>
    TIPOS_ADMINISTRATIVOS.includes(t) ? admin : clinico,
  );
  const plantillas = (await plantillasVigentes(ctx)).filter(
    (x) => x.activa && permitidos.includes(x.tipo),
  );
  return (
    <>
      <Link
        href={atencionId ? `/atenciones/${atencionId}` : `/pacientes/${p.id}?tab=documentos`}
        className="mb-2 inline-flex min-h-tactil items-center gap-1 font-medium text-primario"
      >
        <IconoVolver /> {atencionId ? "Atención" : nombreCompleto(p)}
      </Link>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Nuevo documento</h1>
      <p className="mb-4 text-texto-suave">
        {nombreCompleto(p)} · {p.nhc}
      </p>
      {plantillas.length ? (
        <Tarjeta>
          <FormDocumento
            pacienteId={p.id}
            atencionId={atencionId}
            plantillas={plantillas.map((x) => ({
              id: x.id,
              nombre: x.nombre,
              version: x.version,
              tipo: x.tipo,
            }))}
            camposPorTipo={CAMPOS_TIPO}
          />
        </Tarjeta>
      ) : (
        <EstadoVacio>No hay plantillas disponibles para tu rol.</EstadoVacio>
      )}
    </>
  );
}
