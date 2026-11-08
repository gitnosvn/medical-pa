import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hoyISO } from "@/lib/formato";
import { detectarAlergias } from "@/server/clinico/alergias";
import { ErrorPermiso, ErrorValidacion } from "@/server/contexto";
import { subirAdjunto } from "@/server/datos/adjuntos";
import {
  consentimientosPaciente,
  crearConsentimiento,
  documentosPaciente,
  emitirDocumento,
  guardarPlantilla,
  marcadoresDesconocidos,
  obtenerDocumento,
  plantillasVigentes,
  prepararDocumento,
  renderizar,
  revocarConsentimiento,
  anularDocumento,
} from "@/server/datos/documentos";
import {
  anularEstudio,
  estudiosPaciente,
  obtenerEstudio,
  registrarResultado,
  solicitarEstudio,
} from "@/server/datos/estudios";
import { buscarMedicamentos } from "@/server/datos/medicamentos";
import {
  anularReceta,
  aplicarPlantillaReceta,
  crearReceta,
  emitirReceta,
  guardarPlantillaReceta,
  guardarReceta,
  obtenerReceta,
  recetasPaciente,
} from "@/server/datos/recetas";
import { errorBd, idPaciente, prepararEntorno, ultimosEventos, type Entorno } from "./entorno";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

let e: Entorno;
let alergico: string; // HC-00001: alergia a penicilina
let adulto: string;
let menor: string; // HC-00006, con responsable

beforeAll(async () => {
  e = await prepararEntorno();
  alergico = await idPaciente(e.admin, "HC-00001");
  adulto = await idPaciente(e.admin, "HC-00004");
  menor = await idPaciente(e.admin, "HC-00006");
});
afterAll(async () => {
  await e?.cerrar();
});

const linea = (medicamentoTexto: string, medicamentoId?: string) => ({
  medicamentoId: medicamentoId ?? "",
  medicamentoTexto,
  dosis: "1 tableta",
  frecuencia: "cada 8 horas",
  via: "Oral",
  duracion: "5 días",
  cantidad: "15",
  indicaciones: "",
});

describe("catálogo de medicamentos", () => {
  it("busca sin tildes y por prefijo; el asistente no puede", async () => {
    const r = await buscarMedicamentos(e.ctx("profesional"), "nitrofurantoina");
    expect(r[0]).toMatchObject({ dci: "Nitrofurantoína", concentracion: "100 mg" });
    expect((await buscarMedicamentos(e.ctx("profesional"), "amoxi")).length).toBeGreaterThanOrEqual(
      2,
    );
    await expect(buscarMedicamentos(e.ctx("asistente"), "amoxi")).rejects.toThrow(ErrorPermiso);
  });
});

describe("recetas", () => {
  it("borrador → guardar líneas → emitir con número correlativo y sello", async () => {
    const [para] = await buscarMedicamentos(e.ctx("profesional"), "paracetamol 500");
    const id = await crearReceta(e.ctx("profesional"), { pacienteId: adulto });
    await expect(emitirReceta(e.ctx("profesional"), id)).rejects.toThrow(/al menos un medicamento/);
    await guardarReceta(e.ctx("profesional"), id, {
      indicacionesGenerales: "Abundantes líquidos",
      lineas: [linea("Paracetamol 500 mg · Tableta", para!.id)],
    });
    const n1 = await emitirReceta(e.ctx("profesional"), id);
    const r = await obtenerReceta(e.ctx("profesional"), id);
    expect(r).toMatchObject({ estado: "EMITIDA", numero: n1, colegiatura: "000001" });
    expect(r.selloHash).toMatch(/^[0-9a-f]{64}$/);
    const id2 = await crearReceta(e.ctx("profesional"), { pacienteId: adulto });
    await guardarReceta(e.ctx("profesional"), id2, { lineas: [linea("Loratadina 10 mg")] });
    expect(await emitirReceta(e.ctx("profesional"), id2)).toBe(n1 + 1);
  });

  it("una receta emitida es inmutable en la base (contenido y líneas)", async () => {
    const [r] = await recetasPaciente(e.ctx("profesional"), adulto);
    expect(
      await errorBd(
        e.admin.execute(sql`UPDATE receta SET indicaciones_generales = 'x' WHERE id = ${r!.id}`),
      ),
    ).toMatch(/inmutable/);
    expect(
      await errorBd(
        e.admin.execute(sql`UPDATE receta_linea SET dosis = 'x' WHERE receta_id = ${r!.id}`),
      ),
    ).toMatch(/inmutables/);
    expect(await errorBd(e.admin.execute(sql`DELETE FROM receta WHERE id = ${r!.id}`))).toMatch(
      /No se eliminan/,
    );
  });

  it("avisa de alergias y exige confirmación justificada para emitir", async () => {
    const [amox] = await buscarMedicamentos(e.ctx("profesional"), "amoxicilina 500");
    const id = await crearReceta(e.ctx("profesional"), { pacienteId: alergico });
    await guardarReceta(e.ctx("profesional"), id, {
      lineas: [linea("Amoxicilina 500 mg · Cápsula", amox!.id)],
    });
    const err = await emitirReceta(e.ctx("profesional"), id).catch((x) => x);
    expect(err).toBeInstanceOf(ErrorValidacion);
    expect((err as ErrorValidacion).campos.alergias).toMatch(/Penicilina/);
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({
      accion: "RECETA_AVISO_ALERGIA",
      resultado: "DENEGADO",
    });
    await expect(
      emitirReceta(e.ctx("profesional"), id, { confirmarAlergias: true, justificacion: "" }),
    ).rejects.toThrow(ErrorValidacion);
    await emitirReceta(e.ctx("profesional"), id, {
      confirmarAlergias: "on",
      justificacion: "Prueba de tolerancia supervisada (dato ficticio)",
    });
    const r = await obtenerReceta(e.ctx("profesional"), id);
    expect(r.alergiasConfirmadas).toMatchObject({
      justificacion: expect.stringMatching(/tolerancia/),
    });
  });

  it("anular exige motivo y deja la receta anulada", async () => {
    const [r] = await recetasPaciente(e.ctx("profesional"), adulto);
    await expect(anularReceta(e.ctx("profesional"), r!.id, "")).rejects.toThrow(ErrorValidacion);
    await anularReceta(e.ctx("profesional"), r!.id, "Dosis equivocada");
    expect((await obtenerReceta(e.ctx("profesional"), r!.id)).estado).toBe("ANULADA");
  });

  it("plantillas: guardar desde una receta y aplicarla a un borrador", async () => {
    const [r] = await recetasPaciente(e.ctx("profesional"), adulto);
    const pid = await guardarPlantillaReceta(e.ctx("profesional"), r!.id, "Alergia estacional");
    const id = await crearReceta(e.ctx("profesional"), { pacienteId: adulto });
    await aplicarPlantillaReceta(e.ctx("profesional"), id, pid);
    expect((await obtenerReceta(e.ctx("profesional"), id)).lineas.length).toBeGreaterThan(0);
  });

  it("el asistente no lee ni emite recetas", async () => {
    await expect(recetasPaciente(e.ctx("asistente"), adulto)).rejects.toThrow(ErrorPermiso);
    await expect(crearReceta(e.ctx("asistente"), { pacienteId: adulto })).rejects.toThrow(
      ErrorPermiso,
    );
  });

  it("detección de alergias por grupo, principio activo y texto libre", () => {
    const alergias = [
      { id: "a", descripcion: "Sulfonamidas (exantema)" },
      { id: "b", descripcion: "AINEs: broncoespasmo" },
    ];
    const avisos = detectarAlergias(alergias, [
      {
        orden: 1,
        texto: "Sulfametoxazol + trimetoprima",
        dci: "Sulfametoxazol + trimetoprima",
        grupos: ["sulfonamida"],
      },
      { orden: 2, texto: "Ibuprofeno 400 mg", dci: "Ibuprofeno", grupos: ["aine"] },
      { orden: 3, texto: "Paracetamol 500 mg", dci: "Paracetamol", grupos: [] },
    ]);
    expect(avisos.map((a) => [a.orden, a.alergiaId])).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
  });
});

describe("estudios", () => {
  it("solicitar → adjuntar archivos → registrar resultado; anular solo pendientes", async () => {
    const id = await solicitarEstudio(e.ctx("profesional"), {
      pacienteId: adulto,
      tipo: "LABORATORIO",
      descripcion: "Hemoglobina glicosilada",
      indicacion: "Control de diabetes",
    });
    await subirAdjunto(e.ctx("asistente"), {
      pacienteId: adulto,
      estudioId: id,
      categoria: "ADMINISTRATIVO",
      nombre: "hba1c.pdf",
      datos: PDF,
    });
    await registrarResultado(e.ctx("profesional"), id, {
      fechaResultado: hoyISO(),
      informe: "HbA1c 6.8 % (dato ficticio)",
      responsable: "Laboratorio Demo",
    });
    const est = await obtenerEstudio(e.ctx("profesional"), id);
    expect(est.estado).toBe("RESULTADO");
    expect(est.archivos).toHaveLength(1);
    // El archivo de un estudio siempre es clínico, aunque se pida otra categoría.
    expect(est.archivos[0]?.categoria).toBe("CLINICO");
    await expect(anularEstudio(e.ctx("profesional"), id, "Ya no es necesario")).rejects.toThrow(
      /pendientes/,
    );
    const lista = await estudiosPaciente(e.ctx("profesional"), adulto);
    expect(lista.find((x) => x.id === id)?.archivos).toBe(1);
    expect(await errorBd(e.admin.execute(sql`DELETE FROM estudio WHERE id = ${id}`))).toMatch(
      /no admite DELETE/,
    );
  });

  it("el asistente no registra resultados ni solicita estudios", async () => {
    await expect(
      solicitarEstudio(e.ctx("asistente"), {
        pacienteId: adulto,
        tipo: "IMAGEN",
        descripcion: "Rx tórax",
      }),
    ).rejects.toThrow(ErrorPermiso);
  });
});

describe("documentos y plantillas", () => {
  it("prepara el texto con los datos del paciente y lo emite sellado", async () => {
    const [pl] = await plantillasVigentes(e.ctx("profesional"), "DESCANSO_MEDICO");
    const p = await prepararDocumento(e.ctx("profesional"), {
      pacienteId: adulto,
      plantillaId: pl!.id,
      campos: { dias: "3", desde: "2026-11-09", hasta: "2026-11-11" },
    });
    expect(p.cuerpo).toMatch(/descanso médico por 3 día\(s\), del 09\/11\/2026 al 11\/11\/2026/);
    expect(p.cuerpo).toMatch(/HC-00004/);
    const id = await emitirDocumento(e.ctx("profesional"), {
      pacienteId: adulto,
      plantillaId: pl!.id,
      titulo: p.titulo,
      cuerpo: p.cuerpo,
    });
    const d = await obtenerDocumento(e.ctx("profesional"), id);
    expect(d.selloHash).toMatch(/^[0-9a-f]{64}$/);
    expect(d.plantillaVersion).toBe(1);
    expect(
      await errorBd(
        e.admin.execute(sql`UPDATE documento SET cuerpo = 'alterado' WHERE id = ${id}`),
      ),
    ).toMatch(/inmutable/);
    await anularDocumento(e.ctx("profesional"), id, "Fechas incorrectas");
    expect((await obtenerDocumento(e.ctx("profesional"), id)).anuladoEn).not.toBeNull();
  });

  it("rechaza emitir con marcadores sin completar", async () => {
    const [pl] = await plantillasVigentes(e.ctx("profesional"), "CONSTANCIA");
    await expect(
      emitirDocumento(e.ctx("profesional"), {
        pacienteId: adulto,
        plantillaId: pl!.id,
        titulo: "Constancia",
        cuerpo: "Texto con {{paciente.nombre}} sin completar",
      }),
    ).rejects.toThrow(/marcadores/);
  });

  it("el asistente emite justificantes pero no documentos clínicos, y solo ve los administrativos", async () => {
    const [just] = await plantillasVigentes(e.ctx("asistente"), "JUSTIFICANTE");
    const p = await prepararDocumento(e.ctx("asistente"), {
      pacienteId: adulto,
      plantillaId: just!.id,
      campos: { hora_llegada: "09:00", hora_salida: "09:40" },
    });
    await emitirDocumento(e.ctx("asistente"), {
      pacienteId: adulto,
      plantillaId: just!.id,
      titulo: p.titulo,
      cuerpo: p.cuerpo,
    });
    const [desc] = await plantillasVigentes(e.ctx("asistente"), "DESCANSO_MEDICO");
    await expect(
      prepararDocumento(e.ctx("asistente"), { pacienteId: adulto, plantillaId: desc!.id }),
    ).rejects.toThrow(ErrorPermiso);
    const visibles = await documentosPaciente(e.ctx("asistente"), adulto);
    expect(visibles.length).toBeGreaterThan(0);
    expect(visibles.every((d) => d.tipo === "JUSTIFICANTE")).toBe(true);
  });

  it("las plantillas se versionan (no se editan) y validan los marcadores", async () => {
    await expect(
      guardarPlantilla(e.ctx("profesional"), {
        tipo: "CONSTANCIA",
        nombre: "Constancia de atención",
        titulo: "Constancia",
        cuerpo: "Hola {{paciente.apodo}}, esto es una prueba.",
      }),
    ).rejects.toThrow(/marcadores no admitidos/);
    const v = await guardarPlantilla(e.ctx("profesional"), {
      tipo: "CONSTANCIA",
      nombre: "Constancia de atención",
      titulo: "Constancia de atención",
      cuerpo: "Se hace constar que {{paciente.nombre}} es paciente. {{campo.detalle}}",
    });
    expect(v).toBe(2);
    const [vig] = await plantillasVigentes(e.ctx("profesional"), "CONSTANCIA");
    expect(vig?.version).toBe(2);
    expect(
      await errorBd(
        e.admin.execute(sql`UPDATE plantilla_documento SET cuerpo = 'x' WHERE tipo = 'CONSTANCIA'`),
      ),
    ).toMatch(/no se editan/);
    expect(marcadoresDesconocidos("{{hoy}} {{campo.dias}}", "DESCANSO_MEDICO")).toEqual([]);
    expect(renderizar("{{a.b}} y {{hoy}}", { hoy: "hoy" })).toBe("[a.b] y hoy");
  });
});

describe("consentimientos", () => {
  it("en un menor debe firmar un responsable registrado", async () => {
    const [pl] = await plantillasVigentes(e.ctx("profesional"), "CONSENTIMIENTO");
    const base = {
      pacienteId: menor,
      plantillaId: pl!.id,
      procedimiento: "Drenaje de absceso",
      riesgos: "Dolor, sangrado, infección",
    };
    await expect(
      crearConsentimiento(e.ctx("profesional"), { ...base, firmante: "PACIENTE" }),
    ).rejects.toThrow(/menor de edad/);
    const [r] = await e.admin.$client<{ id: string; nombre: string }[]>`
      SELECT id, nombre FROM responsable WHERE paciente_id = ${menor} LIMIT 1`;
    const id = await crearConsentimiento(e.ctx("profesional"), { ...base, firmante: r!.id });
    const [c] = await consentimientosPaciente(e.ctx("profesional"), menor);
    expect(c).toMatchObject({ id, estado: "PENDIENTE_FIRMA", firmante: r!.nombre });
    const doc = await obtenerDocumento(e.ctx("profesional"), c!.documentoId);
    expect(doc.cuerpo).toMatch(/Drenaje de absceso/);
    expect(doc.cuerpo).toMatch(/en calidad de/);
  });

  it("al cargar el escaneado firmado pasa a FIRMADO; luego se puede revocar", async () => {
    const [c] = await consentimientosPaciente(e.ctx("asistente"), menor);
    // El asistente ve el consentimiento pero no su contenido clínico.
    expect(c?.procedimiento).toBeNull();
    await subirAdjunto(e.ctx("asistente"), {
      pacienteId: menor,
      consentimientoId: c!.id,
      categoria: "ADMINISTRATIVO",
      nombre: "consentimiento-firmado.pdf",
      datos: PDF,
    });
    const [c2] = await consentimientosPaciente(e.ctx("profesional"), menor);
    expect(c2?.estado).toBe("FIRMADO");
    expect(c2?.firmadoEn).not.toBeNull();
    await revocarConsentimiento(e.ctx("asistente"), c!.id, "El responsable lo revoca");
    const [c3] = await consentimientosPaciente(e.ctx("profesional"), menor);
    expect(c3?.estado).toBe("REVOCADO");
  });
});

describe("borrador de atención con documentos emitidos", () => {
  it("no se puede descartar si tiene una receta emitida; sin ella, sí", async () => {
    const { crearBorrador, descartarBorrador } = await import("@/server/datos/atenciones");
    const atencionId = await crearBorrador(e.ctx("profesional"), adulto);
    const id = await crearReceta(e.ctx("profesional"), { pacienteId: adulto, atencionId });
    await guardarReceta(e.ctx("profesional"), id, { lineas: [linea("Cetirizina 10 mg")] });
    await emitirReceta(e.ctx("profesional"), id);
    await expect(
      descartarBorrador(e.ctx("profesional"), atencionId, "Prueba de descarte"),
    ).rejects.toThrow(/emitidos/);
    const otra = await crearBorrador(e.ctx("profesional"), adulto);
    const borradorReceta = await crearReceta(e.ctx("profesional"), {
      pacienteId: adulto,
      atencionId: otra,
    });
    await descartarBorrador(e.ctx("profesional"), otra, "Prueba de descarte");
    // La receta en borrador queda sin atención, no se pierde.
    expect((await obtenerReceta(e.ctx("profesional"), borradorReceta)).atencionId).toBeNull();
  });
});

describe("PDF para imprimir", () => {
  it("genera receta, documento, orden de estudio e historia completa; respeta permisos", async () => {
    const pdf = await import("@/server/pdf/documentos");
    const [r] = await recetasPaciente(e.ctx("profesional"), alergico);
    const [est] = await estudiosPaciente(e.ctx("profesional"), adulto);
    const [doc] = await documentosPaciente(e.ctx("profesional"), adulto);
    for (const a of [
      await pdf.pdfReceta(e.ctx("profesional"), r!.id),
      await pdf.pdfEstudio(e.ctx("profesional"), est!.id),
      await pdf.pdfDocumento(e.ctx("profesional"), doc!.id),
      await pdf.pdfPaciente(e.ctx("profesional"), adulto),
    ]) {
      expect(a.datos.subarray(0, 5).toString()).toBe("%PDF-");
      expect(a.datos.length).toBeGreaterThan(1000);
    }
    await expect(pdf.pdfReceta(e.ctx("asistente"), r!.id)).rejects.toThrow(ErrorPermiso);
    await expect(pdf.pdfPaciente(e.ctx("asistente"), adulto)).rejects.toThrow(ErrorPermiso);
    // El justificante (administrativo) sí lo imprime el asistente.
    const just = (await documentosPaciente(e.ctx("asistente"), adulto))[0]!;
    expect((await pdf.pdfDocumento(e.ctx("asistente"), just.id)).datos.length).toBeGreaterThan(
      1000,
    );
    expect((await ultimosEventos(e.admin, 3)).map((x) => x.accion)).toContain("EXPORTAR");
  });
});
