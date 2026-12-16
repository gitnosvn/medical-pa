"use client";

import { useRef, useState, useTransition } from "react";
import { SelectorPaciente } from "@/components/clinico/selector-paciente";
import { Boton } from "@/components/ui/boton";
import { Campo } from "@/components/ui/campo";
import { AvisoFormulario, Casilla, Selector } from "@/components/ui/formulario";
import { aCentimos, soles } from "@/lib/formato";
import type { EstadoAccion } from "@/server/acciones";
import { accionCrearCobro, accionCrearPresupuesto } from "./acciones";

export interface ActoOpcion {
  id: string;
  codigo: string;
  nombre: string;
}
export interface TarifaOpcion {
  actoId: string;
  aseguradoraId: string | null;
  importe: number;
}

interface Linea {
  clave: number;
  actoId: string;
  concepto: string;
  cantidad: string;
  precio: string;
  descuento: string;
}

const centimos = (s: string): number | null => {
  if (!s.trim()) return 0;
  try {
    return aCentimos(s);
  } catch {
    return null;
  }
};
const aTexto = (c: number) => (c / 100).toFixed(2);

const MEDIOS: [string, string][] = [
  ["EFECTIVO", "Efectivo"],
  ["TARJETA", "Tarjeta"],
  ["YAPE_PLIN", "Yape / Plin"],
  ["TRANSFERENCIA", "Transferencia"],
  ["OTRO", "Otro"],
];

export function FormularioCuenta({
  modo,
  actos,
  tarifas,
  aseguradoras,
  paciente,
  atencionId,
  citaId,
  vigenciaDefecto,
  actoInicial,
}: {
  modo: "cobro" | "presupuesto";
  actos: ActoOpcion[];
  tarifas: TarifaOpcion[];
  aseguradoras: { id: string; nombre: string }[];
  paciente?: { id: string; nhc: string; nombre: string; documento: string } | null;
  atencionId?: string;
  citaId?: string;
  vigenciaDefecto?: string;
  actoInicial?: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [pagador, setPagador] = useState<"PACIENTE" | "ASEGURADORA">("PACIENTE");
  const [aseguradoraId, setAseguradoraId] = useState(aseguradoras[0]?.id ?? "");
  const precioDe = (actoId: string, pag = pagador, aseg = aseguradoraId) => {
    const propia =
      pag === "ASEGURADORA"
        ? tarifas.find((t) => t.actoId === actoId && t.aseguradoraId === aseg)
        : undefined;
    const particular = tarifas.find((t) => t.actoId === actoId && t.aseguradoraId === null);
    const t = propia ?? particular;
    return t ? aTexto(t.importe) : "";
  };
  const nueva = (clave: number, actoId = ""): Linea => ({
    clave,
    actoId,
    concepto: actos.find((a) => a.id === actoId)?.nombre ?? "",
    cantidad: "1",
    precio: actoId ? precioDe(actoId) : "",
    descuento: "",
  });
  const [lineas, setLineas] = useState<Linea[]>([nueva(1, actoInicial ?? actos[0]?.id ?? "")]);
  const [pagaAhora, setPagaAhora] = useState(modo === "cobro");
  const [pago, setPago] = useState({ importe: "", medio: "EFECTIVO", referencia: "" });
  const [estado, setEstado] = useState<EstadoAccion>({});
  const [enviando, iniciar] = useTransition();

  const importes = lineas.map((l) => {
    const p = centimos(l.precio);
    const d = centimos(l.descuento);
    const c = Number(l.cantidad);
    return p === null || d === null || !Number.isInteger(c) || c < 1 ? null : c * p - d;
  });
  const total = importes.every((x) => x !== null)
    ? importes.reduce<number>((a, b) => a + (b ?? 0), 0)
    : null;

  const cambiar = (clave: number, cambios: Partial<Linea>) =>
    setLineas((ls) => ls.map((l) => (l.clave === clave ? { ...l, ...cambios } : l)));

  // Al cambiar pagador o aseguradora se recalculan los precios de tarifa.
  const repreciar = (pag: "PACIENTE" | "ASEGURADORA", aseg: string) =>
    setLineas((ls) =>
      ls.map((l) => (l.actoId ? { ...l, precio: precioDe(l.actoId, pag, aseg) } : l)),
    );

  function enviar() {
    const fd = new FormData(form.current!);
    const datos: Record<string, unknown> = {
      pacienteId: String(fd.get("pacienteId") ?? ""),
      pagador,
      aseguradoraId: pagador === "ASEGURADORA" ? aseguradoraId : "",
      notas: String(fd.get("notas") ?? ""),
      atencionId: atencionId ?? "",
      citaId: citaId ?? "",
      lineas: lineas.map((l) => ({
        actoId: l.actoId,
        concepto: l.concepto,
        cantidad: l.cantidad,
        precioUnitario: l.precio,
        descuento: l.descuento,
      })),
    };
    if (modo === "presupuesto") datos.vigenteHasta = String(fd.get("vigenteHasta") ?? "");
    if (modo === "cobro" && pagaAhora) {
      datos.pago = { ...pago, importe: pago.importe || (total !== null ? aTexto(total) : "") };
    }
    iniciar(async () => {
      const r = await (modo === "cobro" ? accionCrearCobro(datos) : accionCrearPresupuesto(datos));
      if (r?.error) setEstado(r);
    });
  }

  const e = estado.campos ?? {};
  return (
    <form
      ref={form}
      onSubmit={(ev) => {
        ev.preventDefault();
        enviar();
      }}
      className="flex flex-col gap-5"
    >
      <AvisoFormulario error={estado.error} />
      <SelectorPaciente inicial={paciente} error={e.pacienteId} required />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Selector
          etiqueta="Paga"
          value={pagador}
          onChange={(ev) => {
            const v = ev.target.value as "PACIENTE" | "ASEGURADORA";
            setPagador(v);
            repreciar(v, aseguradoraId);
          }}
          opciones={[
            ["PACIENTE", "El paciente (particular)"],
            ...(aseguradoras.length
              ? ([["ASEGURADORA", "Aseguradora"]] as [string, string][])
              : []),
          ]}
        />
        {pagador === "ASEGURADORA" ? (
          <Selector
            etiqueta="Aseguradora"
            value={aseguradoraId}
            onChange={(ev) => {
              setAseguradoraId(ev.target.value);
              repreciar(pagador, ev.target.value);
            }}
            opciones={aseguradoras.map((a) => [a.id, a.nombre] as const)}
            error={e.aseguradoraId}
          />
        ) : null}
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-lg font-semibold">Detalle</legend>
        {e.lineas ? <p className="font-medium text-peligro">{e.lineas}</p> : null}
        {lineas.map((l, i) => (
          <div
            key={l.clave}
            className="rounded-xl border border-borde p-3"
            data-testid="linea-cuenta"
          >
            <div className="grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_5rem_7rem_7rem]">
              <Selector
                etiqueta="Acto"
                className="col-span-2 md:col-span-1"
                value={l.actoId}
                onChange={(ev) => {
                  const actoId = ev.target.value;
                  cambiar(l.clave, {
                    actoId,
                    concepto: actos.find((a) => a.id === actoId)?.nombre ?? l.concepto,
                    precio: actoId ? precioDe(actoId) : l.precio,
                  });
                }}
                opciones={[
                  ["", "Otro concepto"],
                  ...actos.map((a) => [a.id, a.nombre] as [string, string]),
                ]}
              />
              <Campo
                etiqueta="Concepto"
                className="col-span-2 md:col-span-1"
                value={l.concepto}
                required
                onChange={(ev) => cambiar(l.clave, { concepto: ev.target.value })}
                error={e[`lineas.${i}.concepto`]}
              />
              <Campo
                etiqueta="Cant."
                inputMode="numeric"
                pattern="[0-9]*"
                value={l.cantidad}
                onChange={(ev) => cambiar(l.clave, { cantidad: ev.target.value })}
                error={e[`lineas.${i}.cantidad`]}
              />
              <Campo
                etiqueta="Precio (S/)"
                tipo="importe"
                value={l.precio}
                onChange={(ev) => cambiar(l.clave, { precio: ev.target.value })}
                error={e[`lineas.${i}.precioUnitario`]}
              />
              <Campo
                etiqueta="Descuento"
                tipo="importe"
                value={l.descuento}
                onChange={(ev) => cambiar(l.clave, { descuento: ev.target.value })}
                error={e[`lineas.${i}.descuento`]}
              />
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-sm text-texto-suave">
                Importe:{" "}
                <span className="font-semibold text-texto tabular-nums">
                  {importes[i] === null ? "—" : soles(importes[i]!)}
                </span>
              </p>
              {lineas.length > 1 ? (
                <Boton
                  variante="fantasma"
                  className="text-sm"
                  onClick={() => setLineas((ls) => ls.filter((x) => x.clave !== l.clave))}
                >
                  Quitar línea
                </Boton>
              ) : null}
            </div>
          </div>
        ))}
        <div>
          <Boton
            variante="secundario"
            onClick={() =>
              setLineas((ls) => [...ls, nueva(Math.max(...ls.map((x) => x.clave)) + 1)])
            }
          >
            Agregar línea
          </Boton>
        </div>
        <p className="text-xl font-semibold" data-testid="total-cuenta">
          Total: <span className="tabular-nums">{total === null ? "—" : soles(total)}</span>
        </p>
      </fieldset>

      {modo === "presupuesto" ? (
        <Campo
          etiqueta="Válido hasta"
          name="vigenteHasta"
          tipo="fecha"
          required
          defaultValue={vigenciaDefecto}
          error={e.vigenteHasta}
        />
      ) : (
        <fieldset className="flex flex-col gap-3 rounded-xl border border-borde p-3">
          <legend className="px-1 font-semibold">Pago</legend>
          <Casilla
            etiqueta="Registrar el pago ahora"
            checked={pagaAhora}
            onChange={(ev) => setPagaAhora(ev.target.checked)}
          />
          {pagaAhora ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Campo
                etiqueta="Importe pagado (S/)"
                tipo="importe"
                value={pago.importe}
                placeholder={total !== null ? aTexto(total) : "0.00"}
                ayuda="Vacío: el total. Menos del total deja saldo pendiente."
                onChange={(ev) => setPago({ ...pago, importe: ev.target.value })}
                error={e.importe}
              />
              <Selector
                etiqueta="Medio de pago"
                value={pago.medio}
                onChange={(ev) => setPago({ ...pago, medio: ev.target.value })}
                opciones={MEDIOS}
              />
              <Campo
                etiqueta="Referencia (opcional)"
                value={pago.referencia}
                placeholder="N.° de operación"
                onChange={(ev) => setPago({ ...pago, referencia: ev.target.value })}
              />
            </div>
          ) : null}
        </fieldset>
      )}

      <Campo etiqueta="Notas" name="notas" />
      <div>
        <Boton type="submit" disabled={enviando || total === null} className="w-full md:w-auto">
          {enviando ? "Guardando…" : modo === "cobro" ? "Guardar cobro" : "Guardar presupuesto"}
        </Boton>
      </div>
    </form>
  );
}
