/**
 * Caja: cobros con líneas, pagos, comprobantes externos y presupuestos.
 * Importes en céntimos. El saldo nunca se guarda: se calcula (vista cobro_saldo).
 * La base de datos impide pagar de más, borrar y modificar lo registrado.
 */
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import {
  aseguradora,
  atencion,
  cita,
  cobro,
  cobroLinea,
  comprobanteExterno,
  pago,
  paciente,
  presupuesto,
  presupuestoLinea,
  usuario,
} from "@/db/schema";
import { esFechaIso } from "@/lib/agenda-fechas";
import { hoyISO, nombreCompleto } from "@/lib/formato";
import { auditarCtx, ErrorNoEncontrado, ErrorValidacion, exigir, type Contexto } from "../contexto";
import { validar } from "./pacientes";
import { codigoBd, importeEsquema, precioActo } from "./tarifas";

export type MedioPago = (typeof pago.$inferSelect)["medio"];
export type TipoComprobante = (typeof comprobanteExterno.$inferSelect)["tipo"];

export const ETIQUETA_MEDIO: Record<MedioPago, string> = {
  EFECTIVO: "Efectivo",
  TARJETA: "Tarjeta",
  YAPE_PLIN: "Yape / Plin",
  TRANSFERENCIA: "Transferencia",
  OTRO: "Otro",
};

export const ETIQUETA_COMPROBANTE: Record<TipoComprobante, string> = {
  RECIBO_HONORARIOS_ELECTRONICO: "Recibo por honorarios electrónico",
  BOLETA_ELECTRONICA: "Boleta de venta electrónica",
  FACTURA_ELECTRONICA: "Factura electrónica",
  OTRO: "Otro",
};

const fecha = z
  .string()
  .refine(esFechaIso, "Fecha no válida")
  .refine((f) => f <= hoyISO(), "La fecha es futura");

const uuidOpc = z
  .union([z.literal(""), z.uuid()])
  .transform((v) => v || null)
  .nullish();

export const lineaCobroEsquema = z.object({
  actoId: uuidOpc,
  concepto: z.string().trim().min(2, "Concepto obligatorio").max(200),
  cantidad: z.coerce.number().int("Cantidad entera").min(1, "Mínimo 1").max(999),
  /** Vacío con acto: se toma la tarifa vigente. */
  precioUnitario: z.union([z.literal(""), importeEsquema]).optional(),
  descuento: z.union([z.literal(""), importeEsquema]).optional(),
});

const baseCuentaEsquema = z.object({
  pacienteId: z.uuid({ message: "Elige un paciente" }),
  pagador: z.enum(["PACIENTE", "ASEGURADORA"]).default("PACIENTE"),
  aseguradoraId: uuidOpc,
  notas: z
    .string()
    .trim()
    .max(1000)
    .transform((v) => v || null)
    .nullish(),
  lineas: z.array(lineaCobroEsquema).min(1, "Agrega al menos una línea").max(50),
});

export const cobroEsquema = baseCuentaEsquema.extend({
  fecha: fecha.optional(),
  atencionId: uuidOpc,
  citaId: uuidOpc,
});

interface LineaCalculada {
  orden: number;
  actoId: string | null;
  concepto: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  importe: number;
}

/** Calcula importes (precio de tarifa si falta) y valida descuentos. */
async function calcularLineas(
  ctx: Contexto,
  lineas: z.output<typeof lineaCobroEsquema>[],
  aseguradoraId: string | null,
  dia: string,
): Promise<{ lineas: LineaCalculada[]; total: number }> {
  const res: LineaCalculada[] = [];
  for (const [i, l] of lineas.entries()) {
    let precio = typeof l.precioUnitario === "number" ? l.precioUnitario : null;
    if (precio === null && l.actoId) precio = await precioActo(ctx, l.actoId, aseguradoraId, dia);
    if (precio === null) {
      throw new ErrorValidacion("Revisa las líneas.", {
        [`lineas.${i}.precioUnitario`]: "Sin tarifa vigente: indica el precio",
      });
    }
    const descuento = typeof l.descuento === "number" ? l.descuento : 0;
    const bruto = l.cantidad * precio;
    if (descuento > bruto) {
      throw new ErrorValidacion("Revisa las líneas.", {
        [`lineas.${i}.descuento`]: "El descuento supera el importe",
      });
    }
    res.push({
      orden: i + 1,
      actoId: l.actoId ?? null,
      concepto: l.concepto,
      cantidad: l.cantidad,
      precioUnitario: precio,
      descuento,
      importe: bruto - descuento,
    });
  }
  return { lineas: res, total: res.reduce((s, l) => s + l.importe, 0) };
}

async function validarPagador(
  ctx: Contexto,
  pagador: string,
  aseguradoraId: string | null | undefined,
) {
  if (pagador === "ASEGURADORA") {
    if (!aseguradoraId) {
      throw new ErrorValidacion("Revisa los campos.", { aseguradoraId: "Elige la aseguradora" });
    }
    const [a] = await ctx.db
      .select({ activa: aseguradora.activa })
      .from(aseguradora)
      .where(eq(aseguradora.id, aseguradoraId));
    if (!a?.activa)
      throw new ErrorValidacion("Revisa los campos.", { aseguradoraId: "Aseguradora no válida" });
    return aseguradoraId;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Cobros
// ---------------------------------------------------------------------------

export async function crearCobro(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "caja.cobrar", { accion: "COBRO_CREAR" });
  const c = validar(cobroEsquema, entrada);
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, c.pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");
  if (c.atencionId) {
    const [a] = await ctx.db
      .select({ p: atencion.pacienteId })
      .from(atencion)
      .where(eq(atencion.id, c.atencionId));
    if (a?.p !== c.pacienteId) throw new ErrorNoEncontrado("Atención");
  }
  if (c.citaId) {
    const [a] = await ctx.db.select({ p: cita.pacienteId }).from(cita).where(eq(cita.id, c.citaId));
    if (a?.p !== c.pacienteId) throw new ErrorNoEncontrado("Cita");
  }
  const aseguradoraId = await validarPagador(ctx, c.pagador, c.aseguradoraId);
  const dia = c.fecha ?? hoyISO();
  const { lineas, total } = await calcularLineas(ctx, c.lineas, aseguradoraId, dia);
  const { id, numero } = await ctx.db.transaction(async (tx) => {
    const [n] = await tx.execute<{ n: string }>(sql`SELECT nextval('cobro_numero_seq')::text AS n`);
    const numero = Number(n!.n);
    const [f] = await tx
      .insert(cobro)
      .values({
        numero,
        pacienteId: c.pacienteId,
        atencionId: c.atencionId ?? null,
        citaId: c.citaId ?? null,
        pagador: c.pagador,
        aseguradoraId,
        fecha: dia,
        total,
        notas: c.notas ?? null,
        creadoPor: ctx.usuario.id,
      })
      .returning({ id: cobro.id });
    await tx.insert(cobroLinea).values(lineas.map((l) => ({ ...l, cobroId: f!.id })));
    return { id: f!.id, numero };
  });
  await auditarCtx(ctx, {
    accion: "COBRO_CREAR",
    entidad: "cobro",
    entidadId: id,
    pacienteId: c.pacienteId,
    detalle: { numero, total, lineas: lineas.length, pagador: c.pagador },
  });
  return id;
}

export async function anularCobro(ctx: Contexto, id: string, motivo: string) {
  const c = await cargarCobro(ctx, id);
  await exigir(ctx, "caja.anular", {
    accion: "COBRO_ANULAR",
    entidad: "cobro",
    entidadId: id,
    pacienteId: c.pacienteId,
  });
  if (c.estado === "ANULADO") throw new ErrorValidacion("El cobro ya está anulado.");
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  const vigentes = await ctx.db
    .select({ id: pago.id })
    .from(pago)
    .where(and(eq(pago.cobroId, id), isNull(pago.anuladoEn)));
  if (vigentes.length) throw new ErrorValidacion("El cobro tiene pagos vigentes: anúlalos antes.");
  await ctx.db
    .update(cobro)
    .set({
      estado: "ANULADO",
      anuladoEn: sql`now()`,
      anuladoPor: ctx.usuario.id,
      motivoAnulacion: motivo.trim().slice(0, 500),
      actualizadoEn: sql`now()`,
    })
    .where(eq(cobro.id, id));
  await auditarCtx(ctx, {
    accion: "COBRO_ANULAR",
    entidad: "cobro",
    entidadId: id,
    pacienteId: c.pacienteId,
    detalle: { numero: c.numero },
  });
}

async function cargarCobro(ctx: Contexto, id: string) {
  const [c] = await ctx.db.select().from(cobro).where(eq(cobro.id, id));
  if (!c) throw new ErrorNoEncontrado("Cobro");
  return c;
}

/** Pagado (pagos válidos) de cada cobro, como expresión SQL. */
const pagadoSql = sql<number>`(SELECT coalesce(sum(p.importe), 0)::int FROM pago p WHERE p.cobro_id = "cobro"."id" AND p.anulado_en IS NULL)`;

export interface CobroResumen {
  id: string;
  numero: number;
  fecha: string;
  pacienteId: string;
  paciente: string;
  nhc: string;
  pagador: "PACIENTE" | "ASEGURADORA";
  aseguradora: string | null;
  total: number;
  pagado: number;
  saldo: number;
  estado: "VIGENTE" | "ANULADO";
  comprobantes: number;
}

const columnasResumen = {
  id: cobro.id,
  numero: cobro.numero,
  fecha: cobro.fecha,
  pacienteId: paciente.id,
  nombres: paciente.nombres,
  apellido1: paciente.apellido1,
  apellido2: paciente.apellido2,
  nhc: paciente.nhc,
  pagador: cobro.pagador,
  aseguradora: aseguradora.nombre,
  total: cobro.total,
  pagado: pagadoSql,
  estado: cobro.estado,
  comprobantes: sql<number>`(SELECT count(*)::int FROM comprobante_externo ce WHERE ce.cobro_id = "cobro"."id" AND ce.anulado_en IS NULL)`,
};

function aResumen(f: {
  id: string;
  numero: number;
  fecha: string;
  pacienteId: string;
  nombres: string;
  apellido1: string;
  apellido2: string | null;
  nhc: string;
  pagador: "PACIENTE" | "ASEGURADORA";
  aseguradora: string | null;
  total: number;
  pagado: number;
  estado: "VIGENTE" | "ANULADO";
  comprobantes: number;
}): CobroResumen {
  const pagado = Number(f.pagado);
  return {
    id: f.id,
    numero: f.numero,
    fecha: f.fecha,
    pacienteId: f.pacienteId,
    paciente: nombreCompleto(f),
    nhc: f.nhc,
    pagador: f.pagador,
    aseguradora: f.aseguradora,
    total: f.total,
    pagado,
    saldo: f.estado === "ANULADO" ? 0 : f.total - pagado,
    estado: f.estado,
    comprobantes: Number(f.comprobantes),
  };
}

export async function listarCobros(
  ctx: Contexto,
  filtro: {
    desde?: string;
    hasta?: string;
    pacienteId?: string;
    soloPendientes?: boolean;
    limite?: number;
  } = {},
): Promise<CobroResumen[]> {
  await exigir(ctx, "caja.leer", { accion: "CAJA_LEER", pacienteId: filtro.pacienteId });
  const filas = await ctx.db
    .select(columnasResumen)
    .from(cobro)
    .innerJoin(paciente, eq(paciente.id, cobro.pacienteId))
    .leftJoin(aseguradora, eq(aseguradora.id, cobro.aseguradoraId))
    .where(
      and(
        filtro.desde ? gte(cobro.fecha, filtro.desde) : undefined,
        filtro.hasta ? lte(cobro.fecha, filtro.hasta) : undefined,
        filtro.pacienteId ? eq(cobro.pacienteId, filtro.pacienteId) : undefined,
        filtro.soloPendientes
          ? and(eq(cobro.estado, "VIGENTE"), sql`${cobro.total} > ${pagadoSql}`)
          : undefined,
      ),
    )
    .orderBy(desc(cobro.fecha), desc(cobro.numero))
    .limit(filtro.limite ?? 500);
  return filas.map(aResumen);
}

export async function obtenerCobro(ctx: Contexto, id: string) {
  await exigir(ctx, "caja.leer", { accion: "COBRO_LEER", entidad: "cobro", entidadId: id });
  const [f] = await ctx.db
    .select({
      ...columnasResumen,
      notas: cobro.notas,
      atencionId: cobro.atencionId,
      citaId: cobro.citaId,
      motivoAnulacion: cobro.motivoAnulacion,
      anuladoEn: cobro.anuladoEn,
      creadoPor: usuario.nombre,
      aseguradoraId: cobro.aseguradoraId,
      documento: sql<string>`${paciente.tipoDocumento} || ' ' || ${paciente.numeroDocumento}`,
    })
    .from(cobro)
    .innerJoin(paciente, eq(paciente.id, cobro.pacienteId))
    .innerJoin(usuario, eq(usuario.id, cobro.creadoPor))
    .leftJoin(aseguradora, eq(aseguradora.id, cobro.aseguradoraId))
    .where(eq(cobro.id, id));
  if (!f) throw new ErrorNoEncontrado("Cobro");
  const [lineas, pagos, comprobantes] = await Promise.all([
    ctx.db
      .select()
      .from(cobroLinea)
      .where(eq(cobroLinea.cobroId, id))
      .orderBy(asc(cobroLinea.orden)),
    ctx.db
      .select({ p: pago, usuario: usuario.nombre })
      .from(pago)
      .innerJoin(usuario, eq(usuario.id, pago.registradoPor))
      .where(eq(pago.cobroId, id))
      .orderBy(asc(pago.creadoEn)),
    ctx.db
      .select()
      .from(comprobanteExterno)
      .where(eq(comprobanteExterno.cobroId, id))
      .orderBy(asc(comprobanteExterno.creadoEn)),
  ]);
  return {
    ...aResumen(f),
    notas: f.notas,
    atencionId: f.atencionId,
    citaId: f.citaId,
    motivoAnulacion: f.motivoAnulacion,
    anuladoEn: f.anuladoEn,
    creadoPorNombre: f.creadoPor,
    documento: f.documento,
    lineas,
    pagos: pagos.map(({ p, usuario: u }) => ({ ...p, registradoPorNombre: u })),
    comprobantes,
  };
}

// ---------------------------------------------------------------------------
// Pagos
// ---------------------------------------------------------------------------

export const pagoEsquema = z.object({
  importe: importeEsquema.refine((n) => n > 0, "El importe debe ser mayor que cero"),
  medio: z.enum(["EFECTIVO", "TARJETA", "YAPE_PLIN", "TRANSFERENCIA", "OTRO"], {
    message: "Elige el medio de pago",
  }),
  fecha: fecha.optional(),
  referencia: z
    .string()
    .trim()
    .max(100)
    .transform((v) => v || null)
    .nullish(),
});

export async function registrarPago(
  ctx: Contexto,
  cobroId: string,
  entrada: unknown,
): Promise<string> {
  const c = await cargarCobro(ctx, cobroId);
  await exigir(ctx, "caja.cobrar", {
    accion: "PAGO_REGISTRAR",
    entidad: "cobro",
    entidadId: cobroId,
    pacienteId: c.pacienteId,
  });
  if (c.estado === "ANULADO") throw new ErrorValidacion("El cobro está anulado.");
  const p = validar(pagoEsquema, entrada);
  try {
    const [f] = await ctx.db
      .insert(pago)
      .values({
        cobroId,
        importe: p.importe,
        medio: p.medio,
        fecha: p.fecha ?? hoyISO(),
        referencia: p.referencia ?? null,
        registradoPor: ctx.usuario.id,
      })
      .returning({ id: pago.id });
    await auditarCtx(ctx, {
      accion: "PAGO_REGISTRAR",
      entidad: "pago",
      entidadId: f!.id,
      pacienteId: c.pacienteId,
      detalle: { cobro: c.numero, importe: p.importe, medio: p.medio },
    });
    return f!.id;
  } catch (e) {
    if (codigoBd(e) === "23514") {
      throw new ErrorValidacion("El pago supera el saldo pendiente.", {
        importe: "Mayor que el saldo",
      });
    }
    throw e;
  }
}

export async function anularPago(ctx: Contexto, id: string, motivo: string) {
  const [p] = await ctx.db
    .select({ p: pago, pacienteId: cobro.pacienteId, numero: cobro.numero })
    .from(pago)
    .innerJoin(cobro, eq(cobro.id, pago.cobroId))
    .where(eq(pago.id, id));
  if (!p) throw new ErrorNoEncontrado("Pago");
  await exigir(ctx, "caja.anular", {
    accion: "PAGO_ANULAR",
    entidad: "pago",
    entidadId: id,
    pacienteId: p.pacienteId,
  });
  if (p.p.anuladoEn) throw new ErrorValidacion("El pago ya está anulado.");
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(pago)
    .set({
      anuladoEn: sql`now()`,
      anuladoPor: ctx.usuario.id,
      motivoAnulacion: motivo.trim().slice(0, 500),
    })
    .where(eq(pago.id, id));
  await auditarCtx(ctx, {
    accion: "PAGO_ANULAR",
    entidad: "pago",
    entidadId: id,
    pacienteId: p.pacienteId,
    detalle: { cobro: p.numero, importe: p.p.importe },
  });
}

// ---------------------------------------------------------------------------
// Comprobantes externos (SUNAT)
// ---------------------------------------------------------------------------

export const comprobanteEsquema = z.object({
  tipo: z.enum([
    "RECIBO_HONORARIOS_ELECTRONICO",
    "BOLETA_ELECTRONICA",
    "FACTURA_ELECTRONICA",
    "OTRO",
  ]),
  serie: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,4}$/, "Serie: hasta 4 letras o números (ej.: E001)"),
  numero: z
    .string()
    .trim()
    .regex(/^\d{1,8}$/, "Número: hasta 8 dígitos")
    .transform((v) => String(Number(v))),
  fechaEmision: fecha,
  importe: importeEsquema.refine((n) => n > 0, "El importe debe ser mayor que cero"),
});

export async function registrarComprobante(
  ctx: Contexto,
  cobroId: string,
  entrada: unknown,
): Promise<string> {
  const c = await cargarCobro(ctx, cobroId);
  await exigir(ctx, "caja.cobrar", {
    accion: "COMPROBANTE_REGISTRAR",
    entidad: "cobro",
    entidadId: cobroId,
    pacienteId: c.pacienteId,
  });
  if (c.estado === "ANULADO") throw new ErrorValidacion("El cobro está anulado.");
  const k = validar(comprobanteEsquema, entrada);
  if (k.importe > c.total) {
    throw new ErrorValidacion("Revisa los campos.", { importe: "Mayor que el total del cobro" });
  }
  try {
    const [f] = await ctx.db
      .insert(comprobanteExterno)
      .values({ ...k, cobroId, registradoPor: ctx.usuario.id })
      .returning({ id: comprobanteExterno.id });
    await auditarCtx(ctx, {
      accion: "COMPROBANTE_REGISTRAR",
      entidad: "comprobante_externo",
      entidadId: f!.id,
      pacienteId: c.pacienteId,
      detalle: {
        cobro: c.numero,
        tipo: k.tipo,
        serie: k.serie,
        numero: k.numero,
        importe: k.importe,
      },
    });
    return f!.id;
  } catch (e) {
    if (codigoBd(e) === "23505") {
      throw new ErrorValidacion("Ese comprobante ya está registrado.", {
        numero: "Tipo, serie y número ya registrados",
      });
    }
    throw e;
  }
}

export async function anularComprobante(ctx: Contexto, id: string, motivo: string) {
  const [k] = await ctx.db
    .select({ k: comprobanteExterno, pacienteId: cobro.pacienteId })
    .from(comprobanteExterno)
    .innerJoin(cobro, eq(cobro.id, comprobanteExterno.cobroId))
    .where(eq(comprobanteExterno.id, id));
  if (!k) throw new ErrorNoEncontrado("Comprobante");
  await exigir(ctx, "caja.anular", {
    accion: "COMPROBANTE_ANULAR",
    entidad: "comprobante_externo",
    entidadId: id,
    pacienteId: k.pacienteId,
  });
  if (k.k.anuladoEn) throw new ErrorValidacion("Ya está anulado.");
  if (motivo.trim().length < 5)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(comprobanteExterno)
    .set({
      anuladoEn: sql`now()`,
      anuladoPor: ctx.usuario.id,
      motivoAnulacion: motivo.trim().slice(0, 500),
    })
    .where(eq(comprobanteExterno.id, id));
  await auditarCtx(ctx, {
    accion: "COMPROBANTE_ANULAR",
    entidad: "comprobante_externo",
    entidadId: id,
    pacienteId: k.pacienteId,
  });
}

// ---------------------------------------------------------------------------
// Saldos
// ---------------------------------------------------------------------------

export interface SaldoPaciente {
  total: number;
  pagado: number;
  /** Lo que debe el paciente (cobros a su cargo). */
  saldoPaciente: number;
  /** Pendiente de aseguradoras por atenciones de este paciente. */
  saldoAseguradoras: number;
  cobros: number;
}

/** Saldo de un paciente calculado desde cobros vigentes y pagos válidos. */
export async function saldoPaciente(ctx: Contexto, pacienteId: string): Promise<SaldoPaciente> {
  await exigir(ctx, "caja.leer", { accion: "CAJA_LEER", pacienteId });
  const [r] = await ctx.db.execute<{
    total: number;
    pagado: number;
    saldo_paciente: number;
    saldo_aseguradoras: number;
    cobros: number;
  }>(sql`
    SELECT coalesce(sum(s.total), 0)::int AS total,
           coalesce(sum(s.pagado), 0)::int AS pagado,
           coalesce(sum(s.saldo) FILTER (WHERE c.pagador = 'PACIENTE'), 0)::int AS saldo_paciente,
           coalesce(sum(s.saldo) FILTER (WHERE c.pagador = 'ASEGURADORA'), 0)::int AS saldo_aseguradoras,
           count(*)::int AS cobros
    FROM cobro c JOIN cobro_saldo s ON s.cobro_id = c.id
    WHERE c.paciente_id = ${pacienteId} AND c.estado = 'VIGENTE'`);
  return {
    total: Number(r?.total ?? 0),
    pagado: Number(r?.pagado ?? 0),
    saldoPaciente: Number(r?.saldo_paciente ?? 0),
    saldoAseguradoras: Number(r?.saldo_aseguradoras ?? 0),
    cobros: Number(r?.cobros ?? 0),
  };
}

/** Caja del día: pagos válidos por medio y totales. */
export async function cajaDelDia(ctx: Contexto, dia = hoyISO()) {
  await exigir(ctx, "caja.leer", { accion: "CAJA_LEER" });
  const pagos = await ctx.db
    .select({
      id: pago.id,
      importe: pago.importe,
      medio: pago.medio,
      referencia: pago.referencia,
      anuladoEn: pago.anuladoEn,
      creadoEn: pago.creadoEn,
      cobroId: cobro.id,
      numero: cobro.numero,
      nombres: paciente.nombres,
      apellido1: paciente.apellido1,
      apellido2: paciente.apellido2,
      registradoPor: usuario.nombre,
    })
    .from(pago)
    .innerJoin(cobro, eq(cobro.id, pago.cobroId))
    .innerJoin(paciente, eq(paciente.id, cobro.pacienteId))
    .innerJoin(usuario, eq(usuario.id, pago.registradoPor))
    .where(eq(pago.fecha, dia))
    .orderBy(asc(pago.creadoEn));
  const porMedio = Object.fromEntries(Object.keys(ETIQUETA_MEDIO).map((m) => [m, 0])) as Record<
    MedioPago,
    number
  >;
  let total = 0;
  for (const p of pagos) {
    if (p.anuladoEn) continue;
    porMedio[p.medio] += p.importe;
    total += p.importe;
  }
  return { dia, pagos: pagos.map((p) => ({ ...p, paciente: nombreCompleto(p) })), porMedio, total };
}

/** Cobros vigentes con saldo de un conjunto de pacientes (para Hoy). */
export async function resumenPendientes(ctx: Contexto) {
  await exigir(ctx, "caja.leer", { accion: "CAJA_LEER" });
  const [r] = await ctx.db.execute<{ n: number; saldo: number }>(sql`
    SELECT count(*)::int AS n, coalesce(sum(s.saldo), 0)::int AS saldo
    FROM cobro c JOIN cobro_saldo s ON s.cobro_id = c.id
    WHERE c.estado = 'VIGENTE' AND s.saldo > 0 AND c.pagador = 'PACIENTE'`);
  return { cobros: Number(r?.n ?? 0), saldo: Number(r?.saldo ?? 0) };
}

// ---------------------------------------------------------------------------
// Presupuestos
// ---------------------------------------------------------------------------

export const presupuestoEsquema = baseCuentaEsquema.extend({
  vigenteHasta: z.string().refine(esFechaIso, "Fecha no válida"),
});

export async function crearPresupuesto(ctx: Contexto, entrada: unknown): Promise<string> {
  await exigir(ctx, "caja.cobrar", { accion: "PRESUPUESTO_CREAR" });
  const e = validar(presupuestoEsquema, entrada);
  const dia = hoyISO();
  if (e.vigenteHasta < dia)
    throw new ErrorValidacion("Revisa los campos.", { vigenteHasta: "La vigencia ya venció" });
  const [p] = await ctx.db
    .select({ id: paciente.id })
    .from(paciente)
    .where(eq(paciente.id, e.pacienteId));
  if (!p) throw new ErrorNoEncontrado("Paciente");
  const aseguradoraId = await validarPagador(ctx, e.pagador, e.aseguradoraId);
  const { lineas, total } = await calcularLineas(ctx, e.lineas, aseguradoraId, dia);
  const { id, numero } = await ctx.db.transaction(async (tx) => {
    const [n] = await tx.execute<{ n: string }>(
      sql`SELECT nextval('presupuesto_numero_seq')::text AS n`,
    );
    const numero = Number(n!.n);
    const [f] = await tx
      .insert(presupuesto)
      .values({
        numero,
        pacienteId: e.pacienteId,
        pagador: e.pagador,
        aseguradoraId,
        fecha: dia,
        vigenteHasta: e.vigenteHasta,
        total,
        notas: e.notas ?? null,
        creadoPor: ctx.usuario.id,
      })
      .returning({ id: presupuesto.id });
    await tx.insert(presupuestoLinea).values(lineas.map((l) => ({ ...l, presupuestoId: f!.id })));
    return { id: f!.id, numero };
  });
  await auditarCtx(ctx, {
    accion: "PRESUPUESTO_CREAR",
    entidad: "presupuesto",
    entidadId: id,
    pacienteId: e.pacienteId,
    detalle: { numero, total },
  });
  return id;
}

async function cargarPresupuesto(ctx: Contexto, id: string) {
  const [p] = await ctx.db.select().from(presupuesto).where(eq(presupuesto.id, id));
  if (!p) throw new ErrorNoEncontrado("Presupuesto");
  return p;
}

export async function obtenerPresupuesto(ctx: Contexto, id: string) {
  await exigir(ctx, "caja.leer", {
    accion: "PRESUPUESTO_LEER",
    entidad: "presupuesto",
    entidadId: id,
  });
  const [f] = await ctx.db
    .select({
      p: presupuesto,
      paciente,
      aseguradora: aseguradora.nombre,
      creadoPor: usuario.nombre,
    })
    .from(presupuesto)
    .innerJoin(paciente, eq(paciente.id, presupuesto.pacienteId))
    .innerJoin(usuario, eq(usuario.id, presupuesto.creadoPor))
    .leftJoin(aseguradora, eq(aseguradora.id, presupuesto.aseguradoraId))
    .where(eq(presupuesto.id, id));
  if (!f) throw new ErrorNoEncontrado("Presupuesto");
  const lineas = await ctx.db
    .select()
    .from(presupuestoLinea)
    .where(eq(presupuestoLinea.presupuestoId, id))
    .orderBy(asc(presupuestoLinea.orden));
  const vencido = f.p.estado === "VIGENTE" && f.p.vigenteHasta < hoyISO();
  return {
    ...f.p,
    vencido,
    paciente: nombreCompleto(f.paciente),
    nhc: f.paciente.nhc,
    documento: `${f.paciente.tipoDocumento} ${f.paciente.numeroDocumento}`,
    aseguradora: f.aseguradora,
    creadoPorNombre: f.creadoPor,
    lineas,
  };
}

export async function cambiarEstadoPresupuesto(
  ctx: Contexto,
  id: string,
  estado: "RECHAZADO" | "ANULADO",
  motivo: string,
) {
  const p = await cargarPresupuesto(ctx, id);
  await exigir(ctx, estado === "ANULADO" ? "caja.anular" : "caja.cobrar", {
    accion: "PRESUPUESTO_ESTADO",
    entidad: "presupuesto",
    entidadId: id,
    pacienteId: p.pacienteId,
  });
  if (p.estado !== "VIGENTE") throw new ErrorValidacion("El presupuesto ya no está vigente.");
  if (motivo.trim().length < 3)
    throw new ErrorValidacion("Indica el motivo.", { motivo: "Motivo obligatorio" });
  await ctx.db
    .update(presupuesto)
    .set({ estado, motivoCambio: motivo.trim().slice(0, 500), actualizadoEn: sql`now()` })
    .where(eq(presupuesto.id, id));
  await auditarCtx(ctx, {
    accion: "PRESUPUESTO_ESTADO",
    entidad: "presupuesto",
    entidadId: id,
    pacienteId: p.pacienteId,
    detalle: { estado },
  });
}

/** Aceptar: crea un cobro con las mismas líneas y precios del presupuesto. */
export async function aceptarPresupuesto(ctx: Contexto, id: string): Promise<string> {
  const p = await cargarPresupuesto(ctx, id);
  await exigir(ctx, "caja.cobrar", {
    accion: "PRESUPUESTO_ACEPTAR",
    entidad: "presupuesto",
    entidadId: id,
    pacienteId: p.pacienteId,
  });
  if (p.estado !== "VIGENTE") throw new ErrorValidacion("El presupuesto ya no está vigente.");
  if (p.vigenteHasta < hoyISO())
    throw new ErrorValidacion("El presupuesto está vencido: crea uno nuevo.");
  const lineas = await ctx.db
    .select()
    .from(presupuestoLinea)
    .where(eq(presupuestoLinea.presupuestoId, id))
    .orderBy(asc(presupuestoLinea.orden));
  const cobroId = await crearCobro(ctx, {
    pacienteId: p.pacienteId,
    pagador: p.pagador,
    aseguradoraId: p.aseguradoraId ?? "",
    notas: `Presupuesto N.° ${p.numero}`,
    lineas: lineas.map((l) => ({
      actoId: l.actoId ?? "",
      concepto: l.concepto,
      cantidad: l.cantidad,
      precioUnitario: l.precioUnitario / 100,
      descuento: l.descuento / 100,
    })),
  });
  await ctx.db
    .update(presupuesto)
    .set({ estado: "ACEPTADO", cobroId, actualizadoEn: sql`now()` })
    .where(eq(presupuesto.id, id));
  await auditarCtx(ctx, {
    accion: "PRESUPUESTO_ACEPTAR",
    entidad: "presupuesto",
    entidadId: id,
    pacienteId: p.pacienteId,
    detalle: { cobroId },
  });
  return cobroId;
}

export async function presupuestosPaciente(ctx: Contexto, pacienteId: string) {
  await exigir(ctx, "caja.leer", { accion: "CAJA_LEER", pacienteId });
  const filas = await ctx.db
    .select()
    .from(presupuesto)
    .where(eq(presupuesto.pacienteId, pacienteId))
    .orderBy(desc(presupuesto.fecha), desc(presupuesto.numero));
  const hoy = hoyISO();
  return filas.map((p) => ({ ...p, vencido: p.estado === "VIGENTE" && p.vigenteHasta < hoy }));
}

export async function listarPresupuestos(ctx: Contexto, limite = 100) {
  await exigir(ctx, "caja.leer", { accion: "CAJA_LEER" });
  const filas = await ctx.db
    .select({
      p: presupuesto,
      nombres: paciente.nombres,
      apellido1: paciente.apellido1,
      apellido2: paciente.apellido2,
      nhc: paciente.nhc,
    })
    .from(presupuesto)
    .innerJoin(paciente, eq(paciente.id, presupuesto.pacienteId))
    .orderBy(desc(presupuesto.fecha), desc(presupuesto.numero))
    .limit(limite);
  const hoy = hoyISO();
  return filas.map((f) => ({
    ...f.p,
    paciente: nombreCompleto(f),
    nhc: f.nhc,
    vencido: f.p.estado === "VIGENTE" && f.p.vigenteHasta < hoy,
  }));
}

/** Para enlazar un cobro: ids de cobros de una lista de atenciones. */
export async function cobrosDeAtenciones(ctx: Contexto, atencionIds: string[]) {
  if (!atencionIds.length) return [];
  await exigir(ctx, "caja.leer", { accion: "CAJA_LEER" });
  return ctx.db
    .select({ id: cobro.id, numero: cobro.numero, atencionId: cobro.atencionId })
    .from(cobro)
    .where(inArray(cobro.atencionId, atencionIds));
}
