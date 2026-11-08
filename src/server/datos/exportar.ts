import { and, asc, eq, inArray } from "drizzle-orm";
import {
  adjunto,
  antecedente,
  atencion,
  diagnostico,
  paciente,
  responsable,
  usuario,
  versionClinica,
} from "@/db/schema";
import { calcularEdad, nombreCompleto } from "@/lib/formato";
import { auditarCtx, ErrorNoEncontrado, exigir, type Contexto } from "../contexto";

export const FORMATO_EXPORTACION = "sistema-clinico/paciente/v1";

/**
 * Exportación estructurada (JSON) de la historia de un paciente: identidad,
 * responsables, antecedentes, atenciones con todas sus versiones y diagnósticos,
 * y metadatos de adjuntos (con su SHA-256). La exportación en PDF llega con la
 * generación de documentos (Fase 2). Queda registrada en la auditoría.
 */
export async function exportarPaciente(ctx: Contexto, id: string) {
  await exigir(ctx, "paciente.exportar", { accion: "EXPORTAR", pacienteId: id });
  const [p] = await ctx.db.select().from(paciente).where(eq(paciente.id, id)).limit(1);
  if (!p) throw new ErrorNoEncontrado("Paciente");
  const [responsables, antecedentes, atenciones, adjuntos] = await Promise.all([
    ctx.db.select().from(responsable).where(eq(responsable.pacienteId, id)),
    ctx.db
      .select()
      .from(antecedente)
      .where(eq(antecedente.pacienteId, id))
      .orderBy(asc(antecedente.creadoEn)),
    ctx.db
      .select({ a: atencion, profesional: usuario.nombre })
      .from(atencion)
      .innerJoin(usuario, eq(usuario.id, atencion.profesionalId))
      .where(eq(atencion.pacienteId, id))
      .orderBy(asc(atencion.fechaHora)),
    ctx.db.select().from(adjunto).where(eq(adjunto.pacienteId, id)).orderBy(asc(adjunto.creadoEn)),
  ]);
  const idsAt = atenciones.map((x) => x.a.id);
  const [dxs, versiones] = idsAt.length
    ? await Promise.all([
        ctx.db.select().from(diagnostico).where(inArray(diagnostico.atencionId, idsAt)),
        ctx.db
          .select({ v: versionClinica, autor: usuario.nombre })
          .from(versionClinica)
          .innerJoin(usuario, eq(usuario.id, versionClinica.autorId))
          .where(
            and(eq(versionClinica.entidad, "atencion"), inArray(versionClinica.entidadId, idsAt)),
          )
          .orderBy(asc(versionClinica.version)),
      ])
    : [[], []];

  const { busqueda: _b, ...identidad } = p;
  const datos = {
    formato: FORMATO_EXPORTACION,
    generado: new Date().toISOString(),
    generadoPor: ctx.usuario.nombre,
    aviso: "Historia clínica informatizada. Documento confidencial (Ley 29733).",
    paciente: {
      ...identidad,
      nombreCompleto: nombreCompleto(p),
      edadAnios: calcularEdad(p.fechaNac).anios,
    },
    responsables,
    antecedentes,
    atenciones: atenciones.map(({ a, profesional }) => {
      const { busqueda: _x, ...resto } = a;
      return {
        ...resto,
        profesional,
        diagnosticos: dxs.filter((d) => d.atencionId === a.id),
        versiones: versiones
          .filter((v) => v.v.entidadId === a.id)
          .map(({ v, autor }) => {
            const { busqueda: _y, ...rv } = v;
            return { ...rv, autor };
          }),
      };
    }),
    adjuntos: adjuntos.map((x) => ({
      id: x.id,
      categoria: x.categoria,
      descripcion: x.descripcion,
      nombreOriginal: x.nombreOriginal,
      mime: x.mime,
      tamano: x.tamano,
      sha256: x.sha256,
      creadoEn: x.creadoEn,
      retiradoEn: x.retiradoEn,
      motivoRetiro: x.motivoRetiro,
    })),
  };
  await auditarCtx(ctx, {
    accion: "EXPORTAR",
    entidad: "paciente",
    entidadId: id,
    pacienteId: id,
    detalle: { formato: "json", atenciones: atenciones.length, adjuntos: adjuntos.length },
  });
  return datos;
}
