import { and, asc, eq, inArray } from "drizzle-orm";
import {
  adjunto,
  antecedente,
  atencion,
  cita,
  consentimiento,
  diagnostico,
  documento,
  estudio,
  paciente,
  receta,
  recetaLinea,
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
 * citas, recetas, estudios, documentos, consentimientos y metadatos de adjuntos
 * (con su SHA-256). Sirve también de base para la versión PDF. Queda auditada.
 */
export async function exportarPaciente(
  ctx: Contexto,
  id: string,
  formato: "json" | "pdf" = "json",
) {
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
  const [citas, recetas, estudios, documentos, consentimientos] = await Promise.all([
    ctx.db.select().from(cita).where(eq(cita.pacienteId, id)).orderBy(asc(cita.inicio)),
    ctx.db.select().from(receta).where(eq(receta.pacienteId, id)).orderBy(asc(receta.creadoEn)),
    ctx.db
      .select()
      .from(estudio)
      .where(eq(estudio.pacienteId, id))
      .orderBy(asc(estudio.fechaSolicitud)),
    ctx.db
      .select()
      .from(documento)
      .where(eq(documento.pacienteId, id))
      .orderBy(asc(documento.emitidoEn)),
    ctx.db
      .select()
      .from(consentimiento)
      .where(eq(consentimiento.pacienteId, id))
      .orderBy(asc(consentimiento.creadoEn)),
  ]);
  const idsRecetas = recetas.map((r) => r.id);
  const lineasRecetas = idsRecetas.length
    ? await ctx.db
        .select()
        .from(recetaLinea)
        .where(inArray(recetaLinea.recetaId, idsRecetas))
        .orderBy(asc(recetaLinea.orden))
    : [];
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
    citas: citas.map((c) => ({
      id: c.id,
      inicio: c.inicio,
      fin: c.fin,
      estado: c.estado,
      motivo: c.motivo,
      motivoCancelacion: c.motivoCancelacion,
      atencionId: c.atencionId,
    })),
    recetas: recetas.map((r) => ({
      ...r,
      lineas: lineasRecetas.filter((l) => l.recetaId === r.id),
    })),
    estudios,
    documentos,
    consentimientos,
    adjuntos: adjuntos.map((x) => ({
      id: x.id,
      categoria: x.categoria,
      descripcion: x.descripcion,
      nombreOriginal: x.nombreOriginal,
      mime: x.mime,
      tamano: x.tamano,
      sha256: x.sha256,
      creadoEn: x.creadoEn,
      estudioId: x.estudioId,
      consentimientoId: x.consentimientoId,
      retiradoEn: x.retiradoEn,
      motivoRetiro: x.motivoRetiro,
    })),
  };
  await auditarCtx(ctx, {
    accion: "EXPORTAR",
    entidad: "paciente",
    entidadId: id,
    pacienteId: id,
    detalle: { formato, atenciones: atenciones.length, adjuntos: adjuntos.length },
  });
  return datos;
}
