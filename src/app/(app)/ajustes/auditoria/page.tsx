import type { Metadata } from "next";
import Link from "next/link";
import { EncabezadoPagina, EstadoVacio, Insignia } from "@/components/ui/basicos";
import { Campo } from "@/components/ui/campo";
import { fechaHora } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { consultarAuditoria } from "@/server/datos/administracion";
import { VerificarCadena } from "./verificar";

export const metadata: Metadata = { title: "Auditoría" };

const UUID = /^[0-9a-f-]{36}$/;

export default async function AuditoriaPage({
  searchParams,
}: {
  searchParams: Promise<{
    accion?: string;
    paciente?: string;
    desde?: string;
    hasta?: string;
    pagina?: string;
  }>;
}) {
  const ctx = await exigirContexto();
  const f = await searchParams;
  const filas = await consultarAuditoria(ctx, {
    accion: f.accion?.trim().toUpperCase() || undefined,
    pacienteId: f.paciente && UUID.test(f.paciente) ? f.paciente : undefined,
    desde: f.desde || undefined,
    hasta: f.hasta || undefined,
    pagina: Number(f.pagina) || 1,
  });
  const pagina = Number(f.pagina) || 1;
  const qs = (p: number) =>
    new URLSearchParams({ ...f, pagina: String(p) } as Record<string, string>).toString();
  return (
    <>
      <EncabezadoPagina
        titulo="Auditoría"
        descripcion="Registro protegido contra cambios: solo admite inserciones y está encadenado por hash."
      />
      <VerificarCadena />
      <form
        className="my-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
        action="/ajustes/auditoria"
      >
        <Campo
          etiqueta="Acción"
          name="accion"
          defaultValue={f.accion}
          placeholder="HISTORIA_LEER, LOGIN_OK…"
          autoCapitalize="characters"
        />
        <Campo etiqueta="Desde" name="desde" tipo="fecha" defaultValue={f.desde} />
        <Campo etiqueta="Hasta" name="hasta" tipo="fecha" defaultValue={f.hasta} />
        <div className="flex items-end">
          <button
            type="submit"
            className="inline-flex min-h-tactil w-full items-center justify-center rounded-lg bg-primario px-4 font-medium text-sobre-primario"
          >
            Filtrar
          </button>
        </div>
        {f.paciente ? <input type="hidden" name="paciente" value={f.paciente} /> : null}
      </form>
      {filas.length ? (
        <ol className="flex flex-col gap-2" aria-label="Registros de auditoría">
          {filas.map(({ a, usuario }) => (
            <li key={a.id} className="rounded-xl border border-borde bg-superficie p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold break-all">{a.accion}</span>
                <Insignia
                  tono={
                    a.resultado === "OK"
                      ? "exito"
                      : a.resultado === "DENEGADO"
                        ? "aviso"
                        : "peligro"
                  }
                >
                  {a.resultado}
                </Insignia>
              </div>
              <p className="text-sm text-texto-suave">
                #{a.secuencia} · {fechaHora(a.fecha)} · {usuario ?? "sin usuario"} ·{" "}
                {a.origen ?? "—"}
              </p>
              {a.pacienteId ? (
                <Link
                  href={`/ajustes/auditoria?paciente=${a.pacienteId}`}
                  className="inline-flex min-h-tactil items-center text-sm text-primario underline"
                >
                  Ver accesos a este paciente
                </Link>
              ) : null}
              {a.detalle ? (
                <p className="font-mono text-xs break-all text-texto-suave">
                  {JSON.stringify(a.detalle)}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <EstadoVacio>Sin registros con esos filtros.</EstadoVacio>
      )}
      <nav aria-label="Paginación" className="mt-4 flex justify-between">
        {pagina > 1 ? (
          <Link
            href={`/ajustes/auditoria?${qs(pagina - 1)}`}
            className="inline-flex min-h-tactil items-center font-medium text-primario"
          >
            ← Más recientes
          </Link>
        ) : (
          <span />
        )}
        {filas.length === 50 ? (
          <Link
            href={`/ajustes/auditoria?${qs(pagina + 1)}`}
            className="inline-flex min-h-tactil items-center font-medium text-primario"
          >
            Anteriores →
          </Link>
        ) : null}
      </nav>
    </>
  );
}
