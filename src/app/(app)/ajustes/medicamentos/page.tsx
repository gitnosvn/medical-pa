import type { Metadata } from "next";
import { EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui/basicos";
import { clasesBoton } from "@/components/ui/boton";
import { TablaResponsive } from "@/components/ui/tabla-responsive";
import { exigirContexto } from "@/server/auth/sesion-next";
import { listarMedicamentos, type Medicamento } from "@/server/datos/medicamentos";
import { accionActivoMedicamento } from "../catalogos-acciones";
import { FormMedicamento } from "../catalogos-formularios";

export const metadata: Metadata = { title: "Medicamentos" };

export default async function MedicamentosPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const ctx = await exigirContexto();
  const lista = await listarMedicamentos(ctx, q);
  return (
    <>
      <EncabezadoPagina
        titulo="Medicamentos"
        descripcion="Catálogo propio para las recetas. No se borran: se desactivan."
      />
      <p className="mb-4 rounded-lg border border-aviso bg-aviso-suave p-3 text-aviso">
        Los medicamentos de ejemplo son un catálogo de prueba <strong>no oficial</strong>. Antes de
        usar datos reales, importa un catálogo de fuente verificable (DIGEMID) con{" "}
        <code>npm run medicamentos:importar</code>.
      </p>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <section aria-label="Catálogo" className="min-w-0">
          <form className="mb-3 flex gap-2" action="/ajustes/medicamentos">
            <label htmlFor="buscar-med" className="sr-only">
              Buscar medicamento
            </label>
            <input
              id="buscar-med"
              type="search"
              name="q"
              defaultValue={q}
              enterKeyHint="search"
              placeholder="Buscar…"
              className="min-h-tactil w-full min-w-0 rounded-lg border border-borde-control bg-superficie px-3"
            />
            <button type="submit" className={clasesBoton("secundario")}>
              Buscar
            </button>
          </form>
          <TablaResponsive<Medicamento>
            titulo="Medicamentos"
            filas={lista}
            claveFila={(m) => m.id}
            columnas={[
              {
                clave: "dci",
                titulo: "Medicamento",
                principal: true,
                celda: (m) => (
                  <span className={m.activo ? "" : "text-texto-suave line-through"}>
                    {m.dci}
                    {m.nombreComercial ? ` (${m.nombreComercial})` : ""}
                  </span>
                ),
              },
              { clave: "conc", titulo: "Concentración", celda: (m) => m.concentracion },
              { clave: "forma", titulo: "Forma", celda: (m) => m.forma },
              {
                clave: "grupos",
                titulo: "Alergias",
                celda: (m) => m.gruposAlergia.join(", ") || "—",
              },
              {
                clave: "fuente",
                titulo: "Fuente",
                celda: (m) => (m.ficticio ? <Insignia tono="aviso">prueba</Insignia> : m.fuente),
              },
            ]}
            accion={(m) => (
              <form action={accionActivoMedicamento}>
                <input type="hidden" name="id" value={m.id} />
                <input type="hidden" name="activo" value={String(!m.activo)} />
                <button type="submit" className={clasesBoton("fantasma", "text-sm")}>
                  {m.activo ? "Desactivar" : "Activar"}
                </button>
              </form>
            )}
          />
        </section>
        <Tarjeta titulo="Agregar medicamento">
          <FormMedicamento />
        </Tarjeta>
      </div>
    </>
  );
}
