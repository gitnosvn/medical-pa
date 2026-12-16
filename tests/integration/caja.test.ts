import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hoyISO } from "@/lib/formato";
import { sumarDias } from "@/lib/agenda-fechas";
import { ErrorPermiso, ErrorValidacion } from "@/server/contexto";
import {
  aceptarPresupuesto,
  anularCobro,
  anularComprobante,
  anularPago,
  cajaDelDia,
  cambiarEstadoPresupuesto,
  crearCobro,
  crearPresupuesto,
  listarCobros,
  obtenerCobro,
  obtenerPresupuesto,
  registrarComprobante,
  registrarPago,
  saldoPaciente,
} from "@/server/datos/caja";
import {
  reporteComprobantes,
  reporteIngresos,
  reportePorActo,
  reportePorCobrar,
  resumenPeriodo,
  aCsv,
} from "@/server/datos/reportes";
import { crearTarifa, listarActos, listarAseguradoras, precioActo } from "@/server/datos/tarifas";
import { errorBd, idPaciente, prepararEntorno, ultimosEventos, type Entorno } from "./entorno";

let e: Entorno;
let pac: string;
let pac2: string;
let actos: Record<string, string>;
let aseg: string;
const hoy = hoyISO();

beforeAll(async () => {
  e = await prepararEntorno();
  pac = await idPaciente(e.admin, "HC-00002");
  pac2 = await idPaciente(e.admin, "HC-00003");
  actos = Object.fromEntries(
    (await listarActos(e.ctx("profesional"))).map((a) => [a.codigo, a.id]),
  );
  aseg = (await listarAseguradoras(e.ctx("profesional")))[0]!.id;
});
afterAll(async () => {
  await e?.cerrar();
});

const cobrar = (
  lineas: Record<string, unknown>[],
  extra: Record<string, unknown> = {},
  quien: "profesional" | "asistente" = "asistente",
) => crearCobro(e.ctx(quien), { pacienteId: pac, lineas, ...extra });

describe("tarifas", () => {
  it("precio particular y por aseguradora (con respaldo particular)", async () => {
    expect(await precioActo({ db: e.app }, actos.CONS!, null, hoy)).toBe(8000);
    expect(await precioActo({ db: e.app }, actos.CONS!, aseg, hoy)).toBe(6000);
    expect(await precioActo({ db: e.app }, actos.CERT!, aseg, hoy)).toBe(3000); // sin tarifa propia → particular
  });

  it("una tarifa nueva cierra la anterior; no se solapan ni se editan", async () => {
    const desde = sumarDias(hoy, 10);
    await crearTarifa(e.ctx("profesional"), {
      actoId: actos.CUR,
      importe: "45.50",
      vigenteDesde: desde,
    });
    expect(await precioActo({ db: e.app }, actos.CUR!, null, hoy)).toBe(4000);
    expect(await precioActo({ db: e.app }, actos.CUR!, null, desde)).toBe(4550);
    await expect(
      crearTarifa(e.ctx("profesional"), {
        actoId: actos.CUR,
        importe: "50",
        vigenteDesde: sumarDias(hoy, 5),
      }),
    ).rejects.toThrow(/vigente/);
    expect(
      await errorBd(
        e.admin.execute(sql`UPDATE tarifa SET importe = 1 WHERE acto_id = ${actos.CUR}`),
      ),
    ).toMatch(/no se editan/);
  });
});

describe("cobros, pagos y saldos", () => {
  it("cobro con varias líneas: precio de tarifa, cantidad y descuento; total calculado", async () => {
    const id = await cobrar([
      { actoId: actos.CONS, concepto: "Consulta médica", cantidad: 1 },
      { actoId: actos.CUR, concepto: "Curación", cantidad: 2, descuento: "10" },
      { concepto: "Material", cantidad: 3, precioUnitario: "2.50" },
    ]);
    const c = await obtenerCobro(e.ctx("asistente"), id);
    expect(c.lineas.map((l) => l.importe)).toEqual([8000, 7000, 750]);
    expect(c).toMatchObject({ total: 15750, pagado: 0, saldo: 15750, estado: "VIGENTE" });
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({ accion: "COBRO_CREAR" });
  });

  it("valida líneas sin tarifa ni precio y descuentos mayores que el importe", async () => {
    await expect(cobrar([{ concepto: "Algo", cantidad: 1 }])).rejects.toThrow(ErrorValidacion);
    await expect(
      cobrar([{ concepto: "Algo", cantidad: 1, precioUnitario: "10", descuento: "11" }]),
    ).rejects.toThrow(/Revisa/);
    await expect(cobrar([])).rejects.toThrow(ErrorValidacion);
  });

  it("pagos parciales en varios medios; no se puede pagar de más (ni por la base)", async () => {
    const id = await cobrar([{ actoId: actos.CONS, concepto: "Consulta", cantidad: 1 }]);
    await registrarPago(e.ctx("asistente"), id, { importe: "30", medio: "EFECTIVO" });
    await registrarPago(e.ctx("asistente"), id, {
      importe: "20.50",
      medio: "YAPE_PLIN",
      referencia: "op 123",
    });
    expect((await obtenerCobro(e.ctx("asistente"), id)).saldo).toBe(2950);
    await expect(
      registrarPago(e.ctx("asistente"), id, { importe: "29.51", medio: "TARJETA" }),
    ).rejects.toThrow(/supera el saldo/);
    // Directamente en la base, tampoco.
    const [u] = await e.admin.$client<{ id: string }[]>`SELECT id FROM usuario LIMIT 1`;
    expect(
      await errorBd(
        e.admin.execute(
          sql`INSERT INTO pago (cobro_id, fecha, importe, medio, registrado_por) VALUES (${id}, ${hoy}, 5000, 'EFECTIVO', ${u!.id})`,
        ),
      ),
    ).toMatch(/supera el saldo/);
    await registrarPago(e.ctx("asistente"), id, { importe: "29.50", medio: "TARJETA" });
    expect((await obtenerCobro(e.ctx("asistente"), id)).saldo).toBe(0);
  });

  it("anular un pago repone el saldo; un cobro con pagos vigentes no se anula", async () => {
    const id = await cobrar([{ actoId: actos.CTRL, concepto: "Control", cantidad: 1 }]);
    const pagoId = await registrarPago(e.ctx("asistente"), id, {
      importe: "50",
      medio: "EFECTIVO",
    });
    await expect(anularCobro(e.ctx("profesional"), id, "Error de registro")).rejects.toThrow(
      /pagos vigentes/,
    );
    // El asistente no anula.
    await expect(anularPago(e.ctx("asistente"), pagoId, "Error de registro")).rejects.toThrow(
      ErrorPermiso,
    );
    await anularPago(e.ctx("profesional"), pagoId, "Pago registrado por error");
    expect((await obtenerCobro(e.ctx("asistente"), id)).saldo).toBe(5000);
    await anularCobro(e.ctx("profesional"), id, "Cobro duplicado");
    const c = await obtenerCobro(e.ctx("asistente"), id);
    expect(c).toMatchObject({ estado: "ANULADO", saldo: 0 });
    await expect(
      registrarPago(e.ctx("asistente"), id, { importe: "1", medio: "EFECTIVO" }),
    ).rejects.toThrow(/anulado/);
  });

  it("nada se borra ni se modifica en la base: cobros, líneas y pagos", async () => {
    const id = await cobrar([{ actoId: actos.CERT, concepto: "Certificado", cantidad: 1 }]);
    const pagoId = await registrarPago(e.ctx("asistente"), id, {
      importe: "10",
      medio: "EFECTIVO",
    });
    expect(await errorBd(e.admin.execute(sql`DELETE FROM cobro WHERE id = ${id}`))).toMatch(
      /no admite DELETE/,
    );
    expect(
      await errorBd(e.admin.execute(sql`UPDATE cobro SET total = 1 WHERE id = ${id}`)),
    ).toMatch(/no admite esa modificación/);
    expect(
      await errorBd(
        e.admin.execute(sql`UPDATE cobro_linea SET importe = 1 WHERE cobro_id = ${id}`),
      ),
    ).toMatch(/no admite UPDATE/);
    expect(await errorBd(e.admin.execute(sql`DELETE FROM pago WHERE id = ${pagoId}`))).toMatch(
      /no admite DELETE/,
    );
    expect(
      await errorBd(e.admin.execute(sql`UPDATE pago SET importe = 1 WHERE id = ${pagoId}`)),
    ).toMatch(/solo admite su anulación/);
  });

  it("el total debe cuadrar con las líneas al confirmar (restricción diferida)", async () => {
    const [u] = await e.admin.$client<{ id: string }[]>`SELECT id FROM usuario LIMIT 1`;
    const r = await errorBd(
      e.admin.transaction(async (tx) => {
        await tx.execute(
          sql`INSERT INTO cobro (numero, paciente_id, fecha, total, creado_por) VALUES (999999, ${pac}, ${hoy}, 1000, ${u!.id})`,
        );
      }),
    );
    expect(r).toMatch(/no coincide con la suma de sus líneas/);
  });

  it("cobro a aseguradora: tarifa propia y saldo separado del paciente", async () => {
    await expect(
      cobrar([{ actoId: actos.CONS, concepto: "Consulta", cantidad: 1 }], {
        pagador: "ASEGURADORA",
      }),
    ).rejects.toThrow(ErrorValidacion);
    const id = await cobrar([{ actoId: actos.CONS, concepto: "Consulta", cantidad: 1 }], {
      pacienteId: pac2,
      pagador: "ASEGURADORA",
      aseguradoraId: aseg,
    });
    expect((await obtenerCobro(e.ctx("asistente"), id)).total).toBe(6000);
    const s = await saldoPaciente(e.ctx("asistente"), pac2);
    expect(s).toMatchObject({ saldoPaciente: 0, saldoAseguradoras: 6000 });
  });

  it("LOS SALDOS CUADRAN: 40 operaciones aleatorias reproducibles", async () => {
    // Generador pseudoaleatorio con semilla fija (reproducible).
    let semilla = 20261108;
    const azar = (n: number) => {
      semilla = (semilla * 1103515245 + 12345) % 2 ** 31;
      return semilla % n;
    };
    const pacienteId = await idPaciente(e.admin, "HC-00010");
    const esperado = { total: 0, pagado: 0 };
    const cobros: {
      id: string;
      total: number;
      pagado: number;
      pagos: { id: string; importe: number }[];
    }[] = [];
    for (let i = 0; i < 40; i++) {
      const op = cobros.length === 0 ? 0 : azar(4);
      if (op === 0) {
        const lineas = Array.from({ length: 1 + azar(3) }, () => ({
          concepto: "Servicio",
          cantidad: 1 + azar(3),
          precioUnitario: String((500 + azar(20000)) / 100),
        }));
        const id = await crearCobro(e.ctx("asistente"), { pacienteId, lineas });
        const total = (await obtenerCobro(e.ctx("asistente"), id)).total;
        cobros.push({ id, total, pagado: 0, pagos: [] });
        esperado.total += total;
      } else if (op <= 2) {
        const c = cobros[azar(cobros.length)]!;
        const saldo = c.total - c.pagado;
        if (saldo === 0) continue;
        const importe = 1 + azar(saldo);
        const pagoId = await registrarPago(e.ctx("asistente"), c.id, {
          importe: (importe / 100).toFixed(2),
          medio: (["EFECTIVO", "TARJETA", "YAPE_PLIN", "TRANSFERENCIA"] as const)[azar(4)],
        });
        c.pagado += importe;
        c.pagos.push({ id: pagoId, importe });
        esperado.pagado += importe;
      } else {
        const c = cobros[azar(cobros.length)]!;
        const p = c.pagos.pop();
        if (!p) continue;
        await anularPago(e.ctx("profesional"), p.id, "Anulación de prueba");
        c.pagado -= p.importe;
        esperado.pagado -= p.importe;
      }
    }
    const s = await saldoPaciente(e.ctx("asistente"), pacienteId);
    expect(s.total).toBe(esperado.total);
    expect(s.pagado).toBe(esperado.pagado);
    expect(s.saldoPaciente).toBe(esperado.total - esperado.pagado);
    // Cada cobro cuadra y la suma de saldos individuales coincide con el saldo del paciente.
    const lista = await listarCobros(e.ctx("asistente"), { pacienteId });
    for (const c of cobros) {
      const f = lista.find((x) => x.id === c.id)!;
      expect([f.total, f.pagado, f.saldo]).toEqual([c.total, c.pagado, c.total - c.pagado]);
    }
    expect(lista.reduce((a, c) => a + c.saldo, 0)).toBe(s.saldoPaciente);
  });
});

describe("comprobantes externos", () => {
  it("se vinculan al cobro, sin duplicados de tipo+serie+número; se anulan con motivo", async () => {
    const id = await cobrar([{ actoId: actos.CONS, concepto: "Consulta", cantidad: 1 }]);
    const datos = {
      tipo: "RECIBO_HONORARIOS_ELECTRONICO",
      serie: "e001",
      numero: "000123",
      fechaEmision: hoy,
      importe: "80",
    };
    const k = await registrarComprobante(e.ctx("asistente"), id, datos);
    const c = await obtenerCobro(e.ctx("asistente"), id);
    expect(c.comprobantes[0]).toMatchObject({ serie: "E001", numero: "123", importe: 8000 });
    expect(c.comprobantes).toHaveLength(1);
    await expect(
      registrarComprobante(e.ctx("asistente"), id, { ...datos, numero: "123" }),
    ).rejects.toThrow(/ya está registrado/);
    await expect(
      registrarComprobante(e.ctx("asistente"), id, { ...datos, numero: "124", importe: "81" }),
    ).rejects.toThrow(ErrorValidacion);
    await anularComprobante(e.ctx("profesional"), k, "Emitido con error en SUNAT");
    const rep = await reporteComprobantes(e.ctx("profesional"), hoy, hoy);
    expect(rep.find((r) => r.serie === "E001" && r.numero === "123")?.anulado).toBe(true);
  });
});

describe("presupuestos", () => {
  it("crear con vigencia, aceptar → cobro con las mismas líneas; no se modifica después", async () => {
    const id = await crearPresupuesto(e.ctx("asistente"), {
      pacienteId: pac,
      vigenteHasta: sumarDias(hoy, 30),
      lineas: [
        { actoId: actos.PROC, concepto: "Procedimiento menor", cantidad: 1 },
        { actoId: actos.CTRL, concepto: "Control", cantidad: 2, descuento: "20" },
      ],
    });
    const p = await obtenerPresupuesto(e.ctx("asistente"), id);
    expect(p.total).toBe(15000 + 10000 - 2000);
    const cobroId = await aceptarPresupuesto(e.ctx("asistente"), id);
    const c = await obtenerCobro(e.ctx("asistente"), cobroId);
    expect(c.total).toBe(p.total);
    expect(c.lineas.map((l) => [l.concepto, l.cantidad, l.importe])).toEqual(
      p.lineas.map((l) => [l.concepto, l.cantidad, l.importe]),
    );
    expect((await obtenerPresupuesto(e.ctx("asistente"), id)).estado).toBe("ACEPTADO");
    await expect(aceptarPresupuesto(e.ctx("asistente"), id)).rejects.toThrow(/ya no está vigente/);
    expect(
      await errorBd(e.admin.execute(sql`UPDATE presupuesto SET total = 1 WHERE id = ${id}`)),
    ).toMatch(/ya no está vigente/);
  });

  it("rechazar con motivo; la vigencia no puede estar vencida al crearlo", async () => {
    await expect(
      crearPresupuesto(e.ctx("asistente"), {
        pacienteId: pac,
        vigenteHasta: sumarDias(hoy, -1),
        lineas: [{ actoId: actos.CONS, concepto: "Consulta", cantidad: 1 }],
      }),
    ).rejects.toThrow(ErrorValidacion);
    const id = await crearPresupuesto(e.ctx("asistente"), {
      pacienteId: pac,
      vigenteHasta: hoy,
      lineas: [{ actoId: actos.CONS, concepto: "Consulta", cantidad: 1 }],
    });
    await cambiarEstadoPresupuesto(e.ctx("asistente"), id, "RECHAZADO", "El paciente no acepta");
    expect((await obtenerPresupuesto(e.ctx("asistente"), id)).estado).toBe("RECHAZADO");
  });
});

describe("caja del día y reportes cuadran con los registros", () => {
  it("caja del día, ingresos, por acto, por cobrar y resumen son coherentes entre sí", async () => {
    const caja = await cajaDelDia(e.ctx("asistente"), hoy);
    const sumaMedios = Object.values(caja.porMedio).reduce((a, b) => a + b, 0);
    expect(sumaMedios).toBe(caja.total);
    const validos = caja.pagos.filter((p) => !p.anuladoEn).reduce((a, p) => a + p.importe, 0);
    expect(validos).toBe(caja.total);

    const ingresos = await reporteIngresos(e.ctx("profesional"), hoy, hoy);
    expect(ingresos[0]?.total).toBe(caja.total);
    expect(
      ingresos[0]!.efectivo +
        ingresos[0]!.tarjeta +
        ingresos[0]!.yapePlin +
        ingresos[0]!.transferencia +
        ingresos[0]!.otro,
    ).toBe(caja.total);

    const resumen = await resumenPeriodo(e.ctx("profesional"), hoy, hoy);
    expect(resumen.facturado).toBe(resumen.cobrado + resumen.pendiente);
    const porActo = await reportePorActo(e.ctx("profesional"), hoy, hoy);
    expect(porActo.reduce((a, f) => a + f.importe, 0)).toBe(resumen.facturado);
    const porCobrar = await reportePorCobrar(e.ctx("profesional"), hoy);
    expect(porCobrar.reduce((a, f) => a + f.saldo, 0)).toBe(resumen.pendiente);
    for (const f of porCobrar) expect(f.d0_30 + f.d31_60 + f.d61_90 + f.d90).toBe(f.saldo);
    // Todos los pagos de hoy corresponden a cobros de hoy en esta base de prueba.
    expect(resumen.cobrado).toBe(caja.total);
  });

  it("permisos: el asistente cobra pero no ve reportes; el admin no ve la caja", async () => {
    await expect(reporteIngresos(e.ctx("asistente"), hoy, hoy)).rejects.toThrow(ErrorPermiso);
    await expect(cajaDelDia(e.ctx("admin"), hoy)).rejects.toThrow(ErrorPermiso);
    await expect(crearCobro(e.ctx("admin"), { pacienteId: pac, lineas: [] })).rejects.toThrow(
      ErrorPermiso,
    );
  });

  it("CSV seguro para hojas de cálculo", () => {
    const csv = aCsv(
      ["a", "b"],
      [
        ["=1+1", 'x;"y"'],
        [null, 2],
      ],
    );
    expect(csv).toBe('﻿a;b\r\n\'=1+1;"x;""y"""\r\n;2\r\n');
  });
});
