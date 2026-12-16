import { nombreCompleto } from "@/lib/formato";
import type { Contexto } from "@/server/contexto";
import { obtenerPacienteBasico } from "@/server/datos/pacientes";
import { listarActos, listarAseguradoras, listarTarifas } from "@/server/datos/tarifas";

const UUID = /^[0-9a-f-]{36}$/;
export const esUuid = (s?: string): s is string => !!s && UUID.test(s);

/** Datos que necesita el formulario de cobro o presupuesto. */
export async function datosFormularioCuenta(ctx: Contexto, pacienteId?: string) {
  const [actos, tarifas, aseguradoras, p] = await Promise.all([
    listarActos(ctx, true),
    listarTarifas(ctx),
    listarAseguradoras(ctx, true),
    esUuid(pacienteId)
      ? obtenerPacienteBasico(ctx, pacienteId).catch(() => null)
      : Promise.resolve(null),
  ]);
  return {
    actos: actos.map((a) => ({ id: a.id, codigo: a.codigo, nombre: a.nombre })),
    tarifas: tarifas.map((t) => ({
      actoId: t.actoId,
      aseguradoraId: t.aseguradoraId,
      importe: t.importe,
    })),
    aseguradoras: aseguradoras.map((a) => ({ id: a.id, nombre: a.nombre })),
    paciente: p
      ? {
          id: p.id,
          nhc: p.nhc,
          nombre: nombreCompleto(p),
          documento: `${p.tipoDocumento} ${p.numeroDocumento}`,
        }
      : null,
  };
}
