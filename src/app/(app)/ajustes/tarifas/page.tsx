import type { Metadata } from "next";
import { accionActivaAseguradora, accionActivoActo } from "@/app/(app)/caja/acciones";
import { FormActo, FormAseguradora, FormTarifa } from "@/app/(app)/caja/formularios-tarifas";
import { EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui/basicos";
import { clasesBoton } from "@/components/ui/boton";
import { TablaResponsive } from "@/components/ui/tabla-responsive";
import { fechaCorta, soles } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import {
  listarActos,
  listarAseguradoras,
  listarTarifas,
  type TarifaVista,
} from "@/server/datos/tarifas";

export const metadata: Metadata = { title: "Tarifas y aseguradoras" };

export default async function TarifasPage({
  searchParams,
}: {
  searchParams: Promise<{ historial?: string }>;
}) {
  const { historial } = await searchParams;
  const ctx = await exigirContexto();
  await exigir(ctx, "tarifas.gestionar", { accion: "TARIFAS_LEER" });
  const [actos, aseguradoras, tarifas] = await Promise.all([
    listarActos(ctx),
    listarAseguradoras(ctx),
    listarTarifas(ctx, undefined, !historial),
  ]);
  return (
    <>
      <EncabezadoPagina
        titulo="Tarifas y aseguradoras"
        descripcion="Actos cobrables, precios particulares y por aseguradora, con vigencia."
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Tarjeta
            titulo={historial ? "Todas las tarifas" : "Tarifas vigentes hoy"}
            acciones={
              <a
                href={historial ? "/ajustes/tarifas" : "/ajustes/tarifas?historial=1"}
                className={clasesBoton("fantasma", "text-sm")}
              >
                {historial ? "Solo vigentes" : "Ver historial"}
              </a>
            }
          >
            <TablaResponsive<TarifaVista>
              titulo="Tarifas"
              filas={tarifas}
              claveFila={(t) => t.id}
              columnas={[
                { clave: "acto", titulo: "Acto", principal: true, celda: (t) => t.acto },
                { clave: "pag", titulo: "Pagador", celda: (t) => t.aseguradora ?? "Particular" },
                {
                  clave: "imp",
                  titulo: "Importe",
                  alinear: "der",
                  celda: (t) => <span className="tabular-nums">{soles(t.importe)}</span>,
                },
                {
                  clave: "vig",
                  titulo: "Vigencia",
                  celda: (t) =>
                    `${fechaCorta(t.vigenteDesde)} → ${t.vigenteHasta ? fechaCorta(t.vigenteHasta) : "sin fin"}`,
                },
              ]}
            />
          </Tarjeta>
          <Tarjeta titulo="Actos">
            <ul className="flex flex-col gap-1">
              {actos.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-borde py-1 last:border-0"
                >
                  <span className={a.activo ? "" : "text-texto-suave line-through"}>
                    <span className="font-mono text-sm">{a.codigo}</span> {a.nombre}
                  </span>
                  <form action={accionActivoActo}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="activo" value={String(!a.activo)} />
                    <button type="submit" className={clasesBoton("fantasma", "text-sm")}>
                      {a.activo ? "Desactivar" : "Activar"}
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          </Tarjeta>
          <Tarjeta titulo="Aseguradoras">
            <ul className="flex flex-col gap-1">
              {aseguradoras.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-borde py-1 last:border-0"
                >
                  <span className={a.activa ? "" : "text-texto-suave line-through"}>
                    {a.nombre}
                    {a.ruc ? (
                      <span className="text-sm text-texto-suave"> · RUC {a.ruc}</span>
                    ) : null}{" "}
                    {a.ficticio ? <Insignia tono="aviso">ficticia</Insignia> : null}
                  </span>
                  <form action={accionActivaAseguradora}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="activa" value={String(!a.activa)} />
                    <button type="submit" className={clasesBoton("fantasma", "text-sm")}>
                      {a.activa ? "Desactivar" : "Activar"}
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          </Tarjeta>
        </div>
        <aside className="flex min-w-0 flex-col gap-4">
          <Tarjeta titulo="Nueva tarifa">
            <FormTarifa
              actos={actos.filter((a) => a.activo)}
              aseguradoras={aseguradoras.filter((a) => a.activa)}
            />
          </Tarjeta>
          <Tarjeta titulo="Nuevo acto">
            <FormActo />
          </Tarjeta>
          <Tarjeta titulo="Nueva aseguradora">
            <FormAseguradora />
          </Tarjeta>
        </aside>
      </div>
    </>
  );
}
