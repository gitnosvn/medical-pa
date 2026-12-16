import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertasPaciente } from "@/components/clinico/alertas";
import { EstadoVacio, Insignia, Tarjeta } from "@/components/ui/basicos";
import { EnlaceBoton, clasesBoton } from "@/components/ui/boton";
import { Confirmar } from "@/components/ui/confirmar";
import { fechaCorta, fechaHora, nombreCompleto } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { ErrorNoEncontrado, puede } from "@/server/contexto";
import {
  ETIQUETA_ANTECEDENTE,
  obtenerFicha,
  type Antecedente,
  type Ficha,
} from "@/server/datos/pacientes";
import {
  accionEliminarResponsable,
  accionEstadoAntecedente,
  accionNuevaAtencion,
  accionRetirarAdjunto,
} from "../acciones";
import { FormAntecedente, FormResponsable, SubirAdjunto, VerAdjunto } from "./cliente";
import {
  PestanaCitas,
  PestanaCuenta,
  PestanaDocumentos,
  PestanaEstudios,
  PestanaRecetas,
} from "./pestanas";

export const metadata: Metadata = { title: "Ficha del paciente" };

const PESTANAS = [
  ["linea", "Línea de tiempo"],
  ["antecedentes", "Antecedentes"],
  ["citas", "Citas"],
  ["recetas", "Recetas"],
  ["estudios", "Estudios"],
  ["documentos", "Documentos"],
  ["cuenta", "Cuenta"],
  ["adjuntos", "Adjuntos"],
  ["datos", "Datos"],
] as const;
type Pestana = (typeof PESTANAS)[number][0];

const SEXO = { F: "Femenino", M: "Masculino", X: "No especificado" } as const;

export default async function FichaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  const ctx = await exigirContexto();
  const ficha = await obtenerFicha(ctx, id).catch((e) => {
    if (e instanceof ErrorNoEncontrado) notFound();
    throw e;
  });
  const pestana: Pestana = PESTANAS.some(([k]) => k === tab) ? (tab as Pestana) : "linea";
  const p = ficha.paciente;
  const permisos = {
    atencion: puede(ctx, "clinico.escribir") && ctx.usuario.roles.includes("PROFESIONAL"),
    editar: puede(ctx, "paciente.editar"),
    exportar: puede(ctx, "paciente.exportar"),
    clinico: puede(ctx, "clinico.escribir"),
    alertas: puede(ctx, "alertas.escribir"),
    subir: puede(ctx, "adjunto.subir"),
    retirar: puede(ctx, "adjunto.retirar"),
  };
  const verClinico = puede(ctx, "clinico.leer");
  const pestanasVisibles = PESTANAS.filter(
    ([k]) => (k !== "recetas" && k !== "estudios") || verClinico,
  )
    .filter(([k]) => k !== "citas" || puede(ctx, "agenda.leer"))
    .filter(([k]) => k !== "cuenta" || puede(ctx, "caja.leer"));

  return (
    <>
      <header className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{nombreCompleto(p)}</h1>
          <p className="text-texto-suave">
            {ficha.edad} · {SEXO[p.sexo]} · <span className="font-medium text-texto">{p.nhc}</span>{" "}
            ·{" "}
            {p.documentoProvisional ? (
              <Insignia tono="aviso">Documento provisional {p.numeroDocumento}</Insignia>
            ) : (
              `${p.tipoDocumento} ${p.numeroDocumento}`
            )}
            {ficha.menor ? (
              <>
                {" "}
                · <Insignia tono="aviso">Menor de edad</Insignia>
              </>
            ) : null}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {permisos.atencion ? (
            <form action={accionNuevaAtencion} className="col-span-2 sm:col-auto">
              <input type="hidden" name="pacienteId" value={p.id} />
              <button
                type="submit"
                className={clasesBoton("primario", "w-full")}
                data-testid="nueva-atencion"
              >
                Nueva atención
              </button>
            </form>
          ) : null}
          {permisos.editar ? (
            <EnlaceBoton href={`/pacientes/${p.id}/editar`} variante="secundario">
              Editar datos
            </EnlaceBoton>
          ) : null}
          {puede(ctx, "agenda.gestionar") ? (
            <>
              <EnlaceBoton href={`/agenda/admision?paciente=${p.id}`} variante="secundario">
                Admitir sin cita
              </EnlaceBoton>
              <EnlaceBoton href={`/agenda/nueva?paciente=${p.id}`} variante="secundario">
                Nueva cita
              </EnlaceBoton>
            </>
          ) : null}
          {permisos.exportar ? (
            <>
              <a
                href={`/api/pacientes/${p.id}/exportar`}
                className={clasesBoton("secundario")}
                download
              >
                Exportar JSON
              </a>
              <a
                href={`/api/imprimir/paciente/${p.id}?descargar=1`}
                className={clasesBoton("secundario")}
                data-testid="exportar-pdf"
              >
                Exportar PDF
              </a>
            </>
          ) : null}
        </div>
      </header>

      <AlertasPaciente alertas={ficha.alertas} />

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6">
        <div className="min-w-0">
          <nav
            aria-label="Secciones de la ficha"
            className="-mx-4 mb-4 overflow-x-auto px-4 md:mx-0 md:px-0"
          >
            <ul className="flex min-w-max gap-1 border-b border-borde">
              {pestanasVisibles.map(([clave, texto]) => (
                <li
                  key={clave}
                  className={clave === "antecedentes" || clave === "datos" ? "lg:hidden" : ""}
                >
                  <Link
                    href={`/pacientes/${p.id}?tab=${clave}`}
                    aria-current={pestana === clave ? "page" : undefined}
                    scroll={false}
                    className={`inline-flex min-h-tactil items-center border-b-2 px-3 font-medium ${
                      pestana === clave
                        ? "border-primario text-primario"
                        : "border-transparent text-texto-suave hover:text-texto"
                    }`}
                  >
                    {texto}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {pestana === "linea" ? <LineaTiempo ficha={ficha} /> : null}
          {pestana === "antecedentes" ? (
            <div className="lg:hidden">
              <Antecedentes ficha={ficha} permisos={permisos} />
            </div>
          ) : null}
          {pestana === "adjuntos" ? <Adjuntos ficha={ficha} permisos={permisos} /> : null}
          {pestana === "citas" ? <PestanaCitas pacienteId={p.id} /> : null}
          {pestana === "cuenta" && puede(ctx, "caja.leer") ? (
            <PestanaCuenta pacienteId={p.id} />
          ) : null}
          {pestana === "recetas" && verClinico ? <PestanaRecetas pacienteId={p.id} /> : null}
          {pestana === "estudios" && verClinico ? <PestanaEstudios pacienteId={p.id} /> : null}
          {pestana === "documentos" ? (
            <PestanaDocumentos pacienteId={p.id} menor={ficha.menor} />
          ) : null}
          {pestana === "datos" ? (
            <div className="lg:hidden">
              <Datos ficha={ficha} permisos={permisos} />
            </div>
          ) : null}
          {/* En pantalla ancha, antecedentes y datos viven en la columna lateral. */}
          {pestana === "antecedentes" || pestana === "datos" ? (
            <div className="hidden lg:block">
              <LineaTiempo ficha={ficha} />
            </div>
          ) : null}
        </div>

        <aside className="hidden min-w-0 flex-col gap-4 lg:flex" aria-label="Antecedentes y datos">
          <Antecedentes ficha={ficha} permisos={permisos} compacto />
          <Datos ficha={ficha} permisos={permisos} compacto />
        </aside>
      </div>
    </>
  );
}

type Permisos = Record<
  "atencion" | "editar" | "exportar" | "clinico" | "alertas" | "subir" | "retirar",
  boolean
>;

function LineaTiempo({ ficha }: { ficha: Ficha }) {
  if (!ficha.linea.length)
    return <EstadoVacio>Sin atenciones ni adjuntos registrados.</EstadoVacio>;
  return (
    <ol className="flex flex-col gap-2" aria-label="Línea de tiempo">
      {ficha.linea.map((e) => (
        <li key={`${e.tipo}-${e.id}`} className="rounded-xl border border-borde bg-superficie p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-texto-suave">{fechaHora(e.fecha)}</p>
            {e.estado ? (
              <Insignia tono={e.estado.startsWith("Firmada") ? "exito" : "aviso"}>
                {e.estado}
              </Insignia>
            ) : null}
          </div>
          {e.tipo === "atencion" && !e.restringido ? (
            <Link
              href={`/atenciones/${e.id}`}
              className="inline-flex min-h-tactil items-center font-semibold text-primario underline-offset-4 hover:underline"
            >
              {e.titulo}
            </Link>
          ) : (
            <p className="flex min-h-tactil items-center font-semibold">{e.titulo}</p>
          )}
          {e.restringido ? (
            <p className="text-sm text-texto-suave">Contenido clínico restringido para tu rol.</p>
          ) : e.detalle ? (
            <p className="text-sm break-words">{e.detalle}</p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function FilaAntecedente({
  a,
  ficha,
  puedeCambiar,
}: {
  a: Antecedente;
  ficha: Ficha;
  puedeCambiar: boolean;
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 border-b border-borde py-2 last:border-0">
      <div className="min-w-0">
        <p
          className={`break-words ${a.estado !== "ACTIVO" ? "text-texto-suave line-through" : ""}`}
        >
          {a.descripcion}
          {a.severidad ? (
            <span className="text-sm text-texto-suave"> · {a.severidad.toLowerCase()}</span>
          ) : null}
        </p>
        {a.fecha ? <p className="text-sm text-texto-suave">{fechaCorta(a.fecha)}</p> : null}
      </div>
      {puedeCambiar ? (
        <form action={accionEstadoAntecedente}>
          <input type="hidden" name="id" value={a.id} />
          <input type="hidden" name="pacienteId" value={ficha.paciente.id} />
          <input
            type="hidden"
            name="estado"
            value={a.estado === "ACTIVO" ? "RESUELTO" : "ACTIVO"}
          />
          <button type="submit" className={clasesBoton("fantasma", "text-sm")}>
            {a.estado === "ACTIVO" ? "Marcar resuelto" : "Reactivar"}
          </button>
        </form>
      ) : (
        <Insignia>{a.estado === "ACTIVO" ? "Activo" : "Resuelto"}</Insignia>
      )}
    </li>
  );
}

function Antecedentes({
  ficha,
  permisos,
  compacto,
}: {
  ficha: Ficha;
  permisos: Permisos;
  compacto?: boolean;
}) {
  const lista = ficha.antecedentes ?? ficha.alertas;
  const grupos = Object.entries(ETIQUETA_ANTECEDENTE)
    .map(([tipo, etiqueta]) => ({ tipo, etiqueta, items: lista.filter((a) => a.tipo === tipo) }))
    .filter((g) => g.items.length);
  const escribirTipo = (tipo: string) =>
    tipo === "ALERGIA" || tipo === "RIESGO" ? permisos.alertas : permisos.clinico;
  return (
    <Tarjeta titulo="Antecedentes">
      {ficha.antecedentes === null ? (
        <p className="mb-2 text-sm text-texto-suave">Tu rol solo muestra alergias y riesgos.</p>
      ) : null}
      {grupos.length ? (
        <div className="flex flex-col gap-3">
          {grupos.map((g) => (
            <section key={g.tipo} aria-label={g.etiqueta}>
              <h3 className="text-sm font-semibold tracking-wide text-texto-suave uppercase">
                {g.etiqueta}
              </h3>
              <ul>
                {g.items.map((a) => (
                  <FilaAntecedente
                    key={a.id}
                    a={a}
                    ficha={ficha}
                    puedeCambiar={escribirTipo(a.tipo)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <EstadoVacio>Sin antecedentes registrados.</EstadoVacio>
      )}
      {(permisos.clinico || permisos.alertas) && !compacto ? (
        <div className="mt-4 border-t border-borde pt-4">
          <h3 className="mb-2 font-semibold">Registrar antecedente</h3>
          <FormAntecedente pacienteId={ficha.paciente.id} soloAlertas={!permisos.clinico} />
        </div>
      ) : null}
      {(permisos.clinico || permisos.alertas) && compacto ? (
        <details className="mt-3 border-t border-borde pt-2">
          <summary className="flex min-h-tactil cursor-pointer items-center font-medium text-primario">
            Registrar antecedente
          </summary>
          <div className="pt-2">
            <FormAntecedente pacienteId={ficha.paciente.id} soloAlertas={!permisos.clinico} />
          </div>
        </details>
      ) : null}
    </Tarjeta>
  );
}

function Adjuntos({ ficha, permisos }: { ficha: Ficha; permisos: Permisos }) {
  return (
    <div className="flex flex-col gap-4">
      {permisos.subir ? (
        <Tarjeta titulo="Subir adjunto">
          <SubirAdjunto pacienteId={ficha.paciente.id} puedeClinico={ficha.verClinico} />
        </Tarjeta>
      ) : null}
      {ficha.adjuntos.length ? (
        <ul className="flex flex-col gap-2" aria-label="Adjuntos">
          {ficha.adjuntos.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-borde bg-superficie p-3"
            >
              <div className="min-w-0">
                <p className="font-medium break-words">{a.descripcion ?? a.nombreOriginal}</p>
                <p className="text-sm text-texto-suave">
                  {fechaHora(a.creadoEn)} ·{" "}
                  {a.categoria === "CLINICO" ? "Clínico" : "Administrativo"} ·{" "}
                  {(a.tamano / 1024).toFixed(0)} KB
                </p>
              </div>
              <div className="flex gap-2">
                <VerAdjunto id={a.id} nombre={a.descripcion ?? a.nombreOriginal} />
                {permisos.retirar ? (
                  <Confirmar
                    textoBoton="Retirar"
                    titulo="Retirar adjunto"
                    descripcion="El archivo deja de mostrarse pero se conserva (no se borra). La acción queda registrada."
                    textoConfirmar="Retirar adjunto"
                    accion={accionRetirarAdjunto}
                    campos={{ id: a.id }}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EstadoVacio>Sin adjuntos.</EstadoVacio>
      )}
    </div>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-texto-suave">{etiqueta}</dt>
      <dd className="break-words">{valor || "—"}</dd>
    </div>
  );
}

function Datos({
  ficha,
  permisos,
  compacto,
}: {
  ficha: Ficha;
  permisos: Permisos;
  compacto?: boolean;
}) {
  const p = ficha.paciente;
  return (
    <>
      <Tarjeta titulo="Datos del paciente">
        <dl className={`grid gap-3 ${compacto ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"}`}>
          <Dato etiqueta="Fecha de nacimiento" valor={fechaCorta(p.fechaNac)} />
          <Dato etiqueta="Teléfono" valor={p.telefono} />
          <Dato etiqueta="Correo" valor={p.email} />
          <Dato etiqueta="Domicilio" valor={p.domicilio} />
          {!compacto ? (
            <>
              <Dato etiqueta="Estado civil" valor={p.estadoCivil} />
              <Dato etiqueta="Instrucción" valor={p.instruccion} />
              <Dato etiqueta="Ocupación" valor={p.ocupacion} />
              <Dato
                etiqueta="Grupo y factor"
                valor={p.grupoSanguineo ? `${p.grupoSanguineo} ${p.factorRh ?? ""}` : null}
              />
            </>
          ) : null}
          <Dato etiqueta="Seguro" valor={p.seguro} />
        </dl>
      </Tarjeta>
      <Tarjeta titulo="Responsables" className={compacto ? "" : "mt-4"}>
        {ficha.responsables.length ? (
          <ul className="flex flex-col gap-2">
            {ficha.responsables.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-start justify-between gap-2 border-b border-borde pb-2 last:border-0"
              >
                <div className="min-w-0">
                  <p className="font-medium break-words">{r.nombre}</p>
                  <p className="text-sm text-texto-suave">
                    {r.parentesco} · {r.tipoDocumento} {r.numeroDocumento}
                    {r.telefono ? ` · ${r.telefono}` : ""}
                  </p>
                </div>
                {permisos.editar && !compacto ? (
                  <Confirmar
                    textoBoton="Quitar"
                    titulo="Quitar responsable"
                    descripcion={`Se quitará a ${r.nombre} como responsable.`}
                    textoConfirmar="Quitar"
                    accion={accionEliminarResponsable}
                    campos={{ id: r.id, pacienteId: p.id }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EstadoVacio>
            {ficha.menor ? "Falta registrar un responsable." : "Sin responsables."}
          </EstadoVacio>
        )}
        {permisos.editar && !compacto ? (
          <div className="mt-4 border-t border-borde pt-4">
            <h3 className="mb-2 font-semibold">Agregar responsable</h3>
            <FormResponsable pacienteId={p.id} />
          </div>
        ) : null}
      </Tarjeta>
    </>
  );
}
