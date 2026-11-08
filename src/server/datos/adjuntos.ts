import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { adjunto, atencion, consentimiento, estudio, paciente } from "@/db/schema";
import { guardarObjeto, leerObjeto } from "../almacen";
import { detectarTipo, nombreSeguro, type TipoAdmitido } from "../archivos";
import { auditarCtx, ErrorNoEncontrado, ErrorValidacion, exigir, type Contexto } from "../contexto";
import { cifrarBuffer, descifrarBuffer, firmar, sha256, verificarFirma } from "../cripto";

const maxBytes = () => Number(process.env.ADJUNTO_MAX_MB ?? 20) * 1024 * 1024;
const segundosEnlace = () => Number(process.env.ADJUNTO_ENLACE_SEGUNDOS ?? 120);
const contexto = (id: string) => `adjunto:${id}`;

export interface NuevoAdjunto {
  pacienteId: string;
  atencionId?: string | null;
  /** Archivo de resultado de un estudio. */
  estudioId?: string | null;
  /** Consentimiento firmado escaneado: lo marca como FIRMADO. */
  consentimientoId?: string | null;
  categoria: "CLINICO" | "ADMINISTRATIVO";
  descripcion?: string | null;
  nombre: string;
  datos: Buffer;
}

/**
 * Valida tipo real, tamaño y hash; cifra con AES-256-GCM (clave derivada por
 * adjunto) y guarda el objeto. La base solo conserva metadatos.
 */
export async function subirAdjunto(ctx: Contexto, a: NuevoAdjunto): Promise<string> {
  await exigir(ctx, "adjunto.subir", { accion: "ADJUNTO_SUBIR", pacienteId: a.pacienteId });
  if (a.datos.length === 0) throw new ErrorValidacion("El archivo está vacío.");
  if (a.datos.length > maxBytes()) {
    throw new ErrorValidacion(
      `El archivo supera el máximo de ${process.env.ADJUNTO_MAX_MB ?? 20} MB.`,
    );
  }
  const mime = detectarTipo(a.datos);
  if (!mime) {
    await auditarCtx(ctx, {
      accion: "ADJUNTO_RECHAZADO",
      pacienteId: a.pacienteId,
      resultado: "DENEGADO",
      detalle: { motivo: "tipo_no_admitido", tamano: a.datos.length },
    });
    throw new ErrorValidacion("Tipo de archivo no admitido. Usa JPEG, PNG, WEBP, HEIC o PDF.");
  }
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, a.pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");
  if (a.atencionId) {
    const [at] = await ctx.db
      .select({ pacienteId: atencion.pacienteId })
      .from(atencion)
      .where(eq(atencion.id, a.atencionId));
    if (at?.pacienteId !== a.pacienteId)
      throw new ErrorValidacion("La atención no corresponde al paciente.");
  }
  if (a.estudioId) {
    const [e] = await ctx.db
      .select({ pacienteId: estudio.pacienteId, estado: estudio.estado })
      .from(estudio)
      .where(eq(estudio.id, a.estudioId));
    if (e?.pacienteId !== a.pacienteId)
      throw new ErrorValidacion("El estudio no corresponde al paciente.");
    if (e.estado === "ANULADO") throw new ErrorValidacion("El estudio está anulado.");
  }
  if (a.consentimientoId) {
    await exigir(ctx, "consentimiento.registrar", {
      accion: "CONSENTIMIENTO_FIRMA",
      entidad: "consentimiento",
      entidadId: a.consentimientoId,
      pacienteId: a.pacienteId,
    });
    const [c] = await ctx.db
      .select({ pacienteId: consentimiento.pacienteId, estado: consentimiento.estado })
      .from(consentimiento)
      .where(eq(consentimiento.id, a.consentimientoId));
    if (c?.pacienteId !== a.pacienteId)
      throw new ErrorValidacion("El consentimiento no corresponde al paciente.");
    if (c.estado === "REVOCADO") throw new ErrorValidacion("El consentimiento fue revocado.");
  }
  const id = randomUUID();
  const clave = `pacientes/${a.pacienteId}/${id}`;
  const hash = sha256(a.datos);
  await guardarObjeto(clave, cifrarBuffer(a.datos, contexto(id)));
  await ctx.db.insert(adjunto).values({
    id,
    pacienteId: a.pacienteId,
    atencionId: a.atencionId ?? null,
    estudioId: a.estudioId ?? null,
    consentimientoId: a.consentimientoId ?? null,
    // Resultados y consentimientos firmados son información clínica.
    categoria: a.estudioId || a.consentimientoId ? "CLINICO" : a.categoria,
    descripcion: a.descripcion?.trim().slice(0, 300) || null,
    nombreOriginal: nombreSeguro(a.nombre),
    mime,
    tamano: a.datos.length,
    sha256: hash,
    claveObjeto: clave,
    subidoPor: ctx.usuario.id,
  });
  await auditarCtx(ctx, {
    accion: "ADJUNTO_SUBIR",
    entidad: "adjunto",
    entidadId: id,
    pacienteId: a.pacienteId,
    detalle: {
      mime,
      tamano: a.datos.length,
      sha256: hash,
      categoria: a.categoria,
      ...(a.estudioId ? { estudioId: a.estudioId } : {}),
      ...(a.consentimientoId ? { consentimientoId: a.consentimientoId } : {}),
    },
  });
  if (a.consentimientoId) {
    const r = await ctx.db
      .update(consentimiento)
      .set({
        estado: "FIRMADO",
        firmadoEn: sql`now()`,
        registradoPor: ctx.usuario.id,
        actualizadoEn: sql`now()`,
      })
      .where(
        and(
          eq(consentimiento.id, a.consentimientoId),
          eq(consentimiento.estado, "PENDIENTE_FIRMA"),
        ),
      )
      .returning({ id: consentimiento.id });
    if (r.length) {
      await auditarCtx(ctx, {
        accion: "CONSENTIMIENTO_FIRMADO",
        entidad: "consentimiento",
        entidadId: a.consentimientoId,
        pacienteId: a.pacienteId,
        detalle: { adjuntoId: id },
      });
    }
  }
  return id;
}

async function cargarVisible(ctx: Contexto, id: string, accion: string) {
  const [a] = await ctx.db
    .select()
    .from(adjunto)
    .where(and(eq(adjunto.id, id), isNull(adjunto.retiradoEn)))
    .limit(1);
  if (!a) throw new ErrorNoEncontrado("Adjunto");
  await exigir(ctx, "paciente.leer", {
    accion,
    entidad: "adjunto",
    entidadId: id,
    pacienteId: a.pacienteId,
  });
  if (a.categoria === "CLINICO") {
    await exigir(ctx, "clinico.leer", {
      accion,
      entidad: "adjunto",
      entidadId: id,
      pacienteId: a.pacienteId,
    });
  }
  return a;
}

/** Enlace temporal firmado, ligado al usuario y con caducidad corta. */
export async function enlaceTemporal(
  ctx: Contexto,
  id: string,
  ahora = Date.now(),
): Promise<string> {
  await cargarVisible(ctx, id, "ADJUNTO_ENLACE");
  const exp = Math.floor(ahora / 1000) + segundosEnlace();
  const f = firmar(`${id}|${ctx.usuario.id}|${exp}`);
  return `/api/adjuntos/${id}?exp=${exp}&f=${encodeURIComponent(f)}`;
}

export interface ArchivoDescargado {
  datos: Buffer;
  mime: TipoAdmitido;
  nombre: string;
}

/**
 * Descarga: exige sesión, firma válida del mismo usuario, enlace vigente y
 * permisos; descifra y comprueba el SHA-256 antes de entregar.
 */
export async function descargarAdjunto(
  ctx: Contexto,
  id: string,
  exp: number,
  f: string,
  ahora = Date.now(),
): Promise<ArchivoDescargado> {
  if (
    !Number.isFinite(exp) ||
    exp < Math.floor(ahora / 1000) ||
    !verificarFirma(`${id}|${ctx.usuario.id}|${exp}`, f)
  ) {
    await auditarCtx(ctx, {
      accion: "ADJUNTO_DESCARGAR",
      entidad: "adjunto",
      entidadId: id,
      resultado: "DENEGADO",
      detalle: { motivo: "enlace_invalido_o_caducado" },
    });
    throw new ErrorValidacion("El enlace no es válido o caducó.");
  }
  const a = await cargarVisible(ctx, id, "ADJUNTO_DESCARGAR");
  const datos = descifrarBuffer(await leerObjeto(a.claveObjeto), contexto(id));
  if (sha256(datos) !== a.sha256) {
    await auditarCtx(ctx, {
      accion: "ADJUNTO_INTEGRIDAD",
      entidad: "adjunto",
      entidadId: id,
      pacienteId: a.pacienteId,
      resultado: "ERROR",
    });
    throw new Error("El adjunto no supera la verificación de integridad.");
  }
  await auditarCtx(ctx, {
    accion: "ADJUNTO_DESCARGAR",
    entidad: "adjunto",
    entidadId: id,
    pacienteId: a.pacienteId,
  });
  return { datos, mime: a.mime as TipoAdmitido, nombre: a.nombreOriginal };
}

/** Retiro lógico con motivo (acción destructiva auditada; el objeto se conserva). */
export async function retirarAdjunto(ctx: Contexto, id: string, motivo: string): Promise<string> {
  const a = await cargarVisible(ctx, id, "ADJUNTO_RETIRAR");
  await exigir(ctx, "adjunto.retirar", {
    accion: "ADJUNTO_RETIRAR",
    entidad: "adjunto",
    entidadId: id,
    pacienteId: a.pacienteId,
  });
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(adjunto)
    .set({
      retiradoEn: new Date(),
      retiradoPor: ctx.usuario.id,
      motivoRetiro: motivo.trim().slice(0, 300),
    })
    .where(eq(adjunto.id, id));
  await auditarCtx(ctx, {
    accion: "ADJUNTO_RETIRAR",
    entidad: "adjunto",
    entidadId: id,
    pacienteId: a.pacienteId,
    detalle: { motivo: motivo.trim().slice(0, 300) },
  });
  return a.pacienteId;
}
