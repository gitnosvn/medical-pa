import type { Metadata } from "next";
import { EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui/basicos";
import { clasesBoton } from "@/components/ui/boton";
import { MARCADORES } from "@/db/plantillas";
import { fechaHora } from "@/lib/formato";
import { exigirContexto } from "@/server/auth/sesion-next";
import { exigir } from "@/server/contexto";
import {
  CAMPOS_TIPO,
  ETIQUETA_TIPO_DOCUMENTO,
  plantillasVigentes,
} from "@/server/datos/documentos";
import { accionActivaPlantilla } from "../catalogos-acciones";
import { FormPlantilla } from "../catalogos-formularios";

export const metadata: Metadata = { title: "Plantillas de documentos" };

export default async function PlantillasPage() {
  const ctx = await exigirContexto();
  await exigir(ctx, "plantillas.gestionar", { accion: "PLANTILLA_LEER" });
  const plantillas = await plantillasVigentes(ctx);
  const tipos = Object.entries(ETIQUETA_TIPO_DOCUMENTO) as [string, string][];
  return (
    <>
      <EncabezadoPagina
        titulo="Plantillas de documentos"
        descripcion="Las plantillas no se editan: cada cambio crea una versión nueva y los documentos emitidos conservan la versión usada."
      />
      <p className="mb-4 rounded-lg border border-aviso bg-aviso-suave p-3 text-aviso">
        Las plantillas iniciales son <strong>ejemplos</strong>. Su contenido (en especial el del
        consentimiento informado) debe revisarlo un especialista antes de usarlas con pacientes
        reales.
      </p>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-4">
          {plantillas.map((p) => (
            <Tarjeta
              key={p.id}
              titulo={`${p.nombre} · v${p.version}`}
              acciones={
                <form action={accionActivaPlantilla}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="activa" value={String(!p.activa)} />
                  <button type="submit" className={clasesBoton("fantasma", "text-sm")}>
                    {p.activa ? "Desactivar" : "Activar"}
                  </button>
                </form>
              }
            >
              <p className="mb-2 text-sm text-texto-suave">
                {ETIQUETA_TIPO_DOCUMENTO[p.tipo]} · {fechaHora(p.creadoEn)}{" "}
                {p.activa ? null : <Insignia tono="peligro">Inactiva</Insignia>}
              </p>
              <details>
                <summary className="flex min-h-tactil cursor-pointer items-center font-medium text-primario">
                  Ver o crear versión nueva
                </summary>
                <div className="pt-2">
                  {CAMPOS_TIPO[p.tipo].length ? (
                    <p className="mb-2 text-sm text-texto-suave">
                      Campos propios:{" "}
                      {CAMPOS_TIPO[p.tipo].map((c) => `{{campo.${c.clave}}}`).join(", ")}
                    </p>
                  ) : null}
                  <FormPlantilla inicial={p} tipos={tipos} />
                </div>
              </details>
            </Tarjeta>
          ))}
        </div>
        <aside className="flex min-w-0 flex-col gap-4">
          <Tarjeta titulo="Marcadores disponibles">
            <ul className="flex flex-col gap-1 font-mono text-sm break-all">
              {MARCADORES.map((m) => (
                <li key={m}>{`{{${m}}}`}</li>
              ))}
            </ul>
          </Tarjeta>
          <Tarjeta titulo="Nueva plantilla">
            <FormPlantilla tipos={tipos} />
          </Tarjeta>
        </aside>
      </div>
    </>
  );
}
