import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jsonCanonico } from "@/lib/json-canonico";
import { ErrorValidacion } from "@/server/contexto";
import { sha256 } from "@/server/cripto";
import {
  agregarDiagnostico,
  corregirAtencion,
  crearBorrador,
  descartarBorrador,
  firmarAtencion,
  guardarBorrador,
  obtenerAtencion,
  pendientesDeFirma,
  quitarDiagnostico,
} from "@/server/datos/atenciones";
import { exportarPaciente } from "@/server/datos/exportar";
import {
  actualizarPaciente,
  agregarResponsable,
  cambiarEstadoAntecedente,
  crearAntecedente,
  crearPaciente,
  eliminarResponsable,
  obtenerFicha,
} from "@/server/datos/pacientes";
import { idPaciente, prepararEntorno, ultimosEventos, type Entorno } from "./entorno";

let e: Entorno;
beforeAll(async () => {
  e = await prepararEntorno();
});
afterAll(async () => {
  await e?.cerrar();
});

const nuevo = {
  tipoDocumento: "DNI",
  numeroDocumento: "99000301",
  nombres: "Tomás",
  apellido1: "Prueba",
  apellido2: "Ficticia",
  sexo: "M",
  fechaNac: "1980-06-15",
  telefono: "900 111 222",
};

describe("pacientes", () => {
  it("asigna un número de historia consecutivo con el prefijo configurado", async () => {
    const id = await crearPaciente(e.ctx("profesional"), nuevo);
    const f = await obtenerFicha(e.ctx("profesional"), id);
    expect(f.paciente.nhc).toBe("HC-00014");
    expect(f.paciente.telefono).toBe("900111222");
    expect(f.edad).toMatch(/^\d+ años$/);
  });

  it("rechaza documento duplicado con mensaje claro", async () => {
    await expect(crearPaciente(e.ctx("profesional"), nuevo)).rejects.toMatchObject({
      campos: { numeroDocumento: expect.stringContaining("HC-00014") },
    });
  });

  it("valida el formato del DNI y la fecha de nacimiento", async () => {
    await expect(
      crearPaciente(e.ctx("profesional"), { ...nuevo, numeroDocumento: "1234" }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
    await expect(
      crearPaciente(e.ctx("profesional"), {
        ...nuevo,
        numeroDocumento: "99000302",
        fechaNac: "2999-01-01",
      }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
  });

  it("asigna un número provisional cuando falta el documento", async () => {
    const id = await crearPaciente(e.ctx("asistente"), {
      ...nuevo,
      numeroDocumento: "",
      sinDocumento: true,
      nombres: "Sin",
      apellido1: "Papeles",
    });
    const f = await obtenerFicha(e.ctx("profesional"), id);
    expect(f.paciente.documentoProvisional).toBe(true);
    expect(f.paciente.numeroDocumento).toMatch(/^PROV-\d{5}$/);
  });

  it("exige responsable para menores de edad", async () => {
    const menor = {
      ...nuevo,
      numeroDocumento: "99000303",
      nombres: "Niña",
      fechaNac: "2020-03-03",
    };
    await expect(crearPaciente(e.ctx("asistente"), menor)).rejects.toMatchObject({
      campos: { "responsable.nombre": expect.any(String) },
    });
    const id = await crearPaciente(e.ctx("asistente"), {
      ...menor,
      responsable: {
        nombre: "Madre Ficticia",
        tipoDocumento: "DNI",
        numeroDocumento: "99000304",
        parentesco: "Madre",
      },
    });
    const f = await obtenerFicha(e.ctx("asistente"), id);
    expect(f.menor).toBe(true);
    expect(f.responsables).toHaveLength(1);
    // No se puede quitar el único responsable de un menor.
    await expect(
      eliminarResponsable(e.ctx("asistente"), f.responsables[0]!.id, "error de registro"),
    ).rejects.toBeInstanceOf(ErrorValidacion);
    await agregarResponsable(e.ctx("asistente"), id, {
      nombre: "Padre Ficticio",
      tipoDocumento: "DNI",
      numeroDocumento: "99000305",
      parentesco: "Padre",
    });
    await eliminarResponsable(e.ctx("asistente"), f.responsables[0]!.id, "registro duplicado");
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({
      accion: "RESPONSABLE_ELIMINAR",
      detalle: { motivo: "registro duplicado" },
    });
  });

  it("audita las ediciones con los nombres de campo, sin los valores", async () => {
    const id = await idPaciente(e.admin, "HC-00003");
    const f = await obtenerFicha(e.ctx("profesional"), id);
    await actualizarPaciente(e.ctx("asistente"), id, {
      ...f.paciente,
      telefono: "900 555 444",
      sinDocumento: false,
    });
    const [ev] = await ultimosEventos(e.admin, 1);
    expect(ev).toMatchObject({ accion: "PACIENTE_EDITAR", detalle: { campos: ["telefono"] } });
    expect(JSON.stringify(ev)).not.toContain("900555444");
  });

  it("los antecedentes cambian de estado pero nunca se borran", async () => {
    const id = await idPaciente(e.admin, "HC-00002");
    const a = await crearAntecedente(e.ctx("profesional"), id, {
      tipo: "ALERGIA",
      descripcion: "Sulfas",
      severidad: "MODERADA",
    });
    expect((await obtenerFicha(e.ctx("profesional"), id)).alertas.map((x) => x.id)).toContain(a);
    await cambiarEstadoAntecedente(e.ctx("profesional"), a, "RESUELTO");
    const f = await obtenerFicha(e.ctx("profesional"), id);
    expect(f.alertas.map((x) => x.id)).not.toContain(a);
    expect(f.antecedentes?.find((x) => x.id === a)?.estado).toBe("RESUELTO");
  });
});

describe("atención: borrador, firma, inmutabilidad y versiones", () => {
  let pacienteId: string;
  let id: string;

  beforeAll(async () => {
    pacienteId = await idPaciente(e.admin, "HC-00004");
    id = await crearBorrador(e.ctx("profesional"), pacienteId, "CONTROL");
  });

  it("guarda el borrador en el servidor y aparece en pendientes de firma", async () => {
    await guardarBorrador(e.ctx("profesional"), id, {
      tipo: "CONTROL",
      motivo: "Control de diabetes",
      signosVitales: { paSistolica: "130", paDiastolica: "85", peso: "82.5", talla: "170" },
      plan: "Continuar metformina",
    });
    const at = await obtenerAtencion(e.ctx("profesional"), id);
    expect(at.estado).toBe("BORRADOR");
    expect(at.contenido.signosVitales?.peso).toBe(82.5);
    expect((await pendientesDeFirma(e.ctx("profesional"))).map((p) => p.id)).toContain(id);
  });

  it("no firma sin motivo y diagnóstico CIE-10", async () => {
    await expect(firmarAtencion(e.ctx("profesional"), id)).rejects.toMatchObject({
      campos: { diagnosticos: expect.any(String) },
    });
  });

  it("valida el código CIE-10 contra el catálogo y el tipo P/D/R", async () => {
    await expect(
      agregarDiagnostico(e.ctx("profesional"), id, { cie10: "Z99.99", tipo: "D" }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
    await expect(
      agregarDiagnostico(e.ctx("profesional"), id, { cie10: "E11.9", tipo: "X" }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
    await agregarDiagnostico(e.ctx("profesional"), id, { cie10: "e11.9", tipo: "R" });
    await agregarDiagnostico(e.ctx("profesional"), id, { cie10: "E66.9", tipo: "P" });
    const at = await obtenerAtencion(e.ctx("profesional"), id);
    expect(at.contenido.diagnosticos.map((d) => `${d.cie10}:${d.tipo}`)).toEqual([
      "E11.9:R",
      "E66.9:P",
    ]);
    await quitarDiagnostico(e.ctx("profesional"), at.contenido.diagnosticos[1]!.id!);
  });

  it("firma con fecha, hora, profesional, colegiatura y un sello verificable", async () => {
    await firmarAtencion(e.ctx("profesional"), id);
    const at = await obtenerAtencion(e.ctx("profesional"), id);
    expect(at.estado).toBe("FIRMADA");
    expect(at.colegiaturaFirma).toBe("000001");
    expect(at.firmadaEn).toBeInstanceOf(Date);
    expect(at.versiones).toHaveLength(1);
    expect(at.versiones[0]).toMatchObject({
      version: 1,
      motivo: "Firma original",
      sello: at.firmaHash,
    });
    // El sello se puede recalcular a partir del contenido firmado.
    const esperado = sha256(
      jsonCanonico({
        atencionId: id,
        pacienteId,
        contenido: at.versiones[0]!.contenido,
        profesionalId: e.usuarios.profesional.usuarioId,
        colegiatura: "000001",
        firmadaEn: at.firmadaEn!.toISOString(),
      }),
    );
    expect(at.firmaHash).toBe(esperado);
  });

  it("una vez firmada no admite cambios por la aplicación", async () => {
    await expect(
      guardarBorrador(e.ctx("profesional"), id, { tipo: "CONTROL", motivo: "otro" }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
    await expect(
      agregarDiagnostico(e.ctx("profesional"), id, { cie10: "I10", tipo: "D" }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
    await expect(descartarBorrador(e.ctx("profesional"), id, "no debería")).rejects.toBeInstanceOf(
      ErrorValidacion,
    );
  });

  it("una corrección crea una versión nueva con autor, fecha, motivo y sello encadenado", async () => {
    const antes = await obtenerAtencion(e.ctx("profesional"), id);
    await expect(
      corregirAtencion(e.ctx("profesional"), id, {
        motivo: "corto",
        contenido: antes.contenido,
        diagnosticos: antes.contenido.diagnosticos,
      }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
    const v = await corregirAtencion(e.ctx("profesional"), id, {
      motivo: "Se omitió registrar la glicemia capilar",
      contenido: { ...antes.contenido, examenFisico: "Glicemia capilar 145 mg/dL" },
      diagnosticos: antes.contenido.diagnosticos,
    });
    expect(v).toBe(2);
    const despues = await obtenerAtencion(e.ctx("profesional"), id);
    expect(despues.contenido.examenFisico).toBe("Glicemia capilar 145 mg/dL");
    expect(despues.versiones.map((x) => x.version)).toEqual([2, 1]);
    expect(despues.versiones[0]).toMatchObject({
      autor: "Dra. Prueba Ficticia",
      motivo: "Se omitió registrar la glicemia capilar",
    });
    expect(despues.versiones[0]!.sello).not.toBe(despues.versiones[1]!.sello);
    // La versión original sigue intacta en la base.
    const [orig] = await e.admin.$client<{ examen_fisico: string | null; motivo: string }[]>`
      SELECT examen_fisico, motivo FROM atencion WHERE id = ${id}`;
    expect(orig?.examen_fisico).toBeNull();
    expect(despues.firmaHash).toBe(antes.firmaHash);
  });

  it("rechaza una corrección que no cambia nada", async () => {
    const at = await obtenerAtencion(e.ctx("profesional"), id);
    await expect(
      corregirAtencion(e.ctx("profesional"), id, {
        motivo: "Sin cambios reales en el contenido",
        contenido: at.contenido,
        diagnosticos: at.contenido.diagnosticos,
      }),
    ).rejects.toBeInstanceOf(ErrorValidacion);
  });

  it("la exportación estructurada incluye todas las versiones y queda auditada", async () => {
    const x = await exportarPaciente(e.ctx("profesional"), pacienteId);
    expect(x.formato).toBe("sistema-clinico/paciente/v1");
    const at = x.atenciones.find((a) => a.id === id)!;
    expect(at.versiones.map((v) => v.version)).toEqual([1, 2]);
    expect(at.diagnosticos.map((d) => d.cie10)).toEqual(["E11.9"]);
    expect(JSON.stringify(x)).not.toContain("busqueda");
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({
      accion: "EXPORTAR",
      paciente_id: pacienteId,
    });
  });

  it("descartar un borrador es posible, exige motivo y queda auditado", async () => {
    const b = await crearBorrador(e.ctx("profesional"), pacienteId);
    await expect(descartarBorrador(e.ctx("profesional"), b, "")).rejects.toBeInstanceOf(
      ErrorValidacion,
    );
    await descartarBorrador(e.ctx("profesional"), b, "abierto por error");
    const [r] = await e.admin.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM atencion WHERE id = ${b}`,
    );
    expect(r?.n).toBe(0);
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({ accion: "ATENCION_DESCARTAR" });
  });

  it("la ficha registra cada lectura de la historia", async () => {
    await obtenerFicha(e.ctx("profesional"), pacienteId);
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({
      accion: "HISTORIA_LEER",
      paciente_id: pacienteId,
    });
  });
});
