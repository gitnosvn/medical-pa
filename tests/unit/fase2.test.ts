import { describe, expect, it } from "vitest";
import { analizarCsvMedicamentos } from "@/db/medicamentos";
import {
  desfaseMinutos,
  esFechaIso,
  esHora,
  fechaLarga,
  inicioSemana,
  instanteALocal,
  localAInstante,
  rangoDias,
  sumarDias,
} from "@/lib/agenda-fechas";
import { detectarAlergias } from "@/server/clinico/alergias";
import { marcadoresDesconocidos, renderizar } from "@/server/datos/documentos";
import { textoPdf } from "@/server/pdf/base";
import { telefonoInternacional } from "@/server/recordatorios/adaptadores";

describe("fechas de la agenda (America/Lima, UTC−5 sin horario de verano)", () => {
  it("convierte hora local de Lima a UTC y viceversa", () => {
    const i = localAInstante("2026-11-09", "10:30");
    expect(i.toISOString()).toBe("2026-11-09T15:30:00.000Z");
    expect(instanteALocal(i)).toEqual({ fecha: "2026-11-09", hora: "10:30" });
    // Cerca de medianoche, el día local no cambia por la conversión.
    expect(instanteALocal(localAInstante("2026-11-09", "23:50"))).toEqual({
      fecha: "2026-11-09",
      hora: "23:50",
    });
    expect(desfaseMinutos(new Date("2026-07-01T12:00:00Z"))).toBe(-300);
  });

  it("rango de días, semana (lunes) y suma de días con cambio de mes y año", () => {
    const { desde, hasta } = rangoDias("2026-11-09", 7);
    expect(desde.toISOString()).toBe("2026-11-09T05:00:00.000Z");
    expect(hasta.toISOString()).toBe("2026-11-16T05:00:00.000Z");
    expect(inicioSemana("2026-11-08")).toBe("2026-11-02"); // domingo → lunes anterior
    expect(inicioSemana("2026-11-09")).toBe("2026-11-09");
    expect(sumarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(sumarDias("2028-03-01", -1)).toBe("2028-02-29");
  });

  it("valida fechas y horas", () => {
    expect(esFechaIso("2026-02-30")).toBe(true); // formato; Date.parse lo acepta
    expect(esFechaIso("2026-13-01")).toBe(false);
    expect(esHora("23:59")).toBe(true);
    expect(esHora("24:00")).toBe(false);
    expect(() => localAInstante("2026-11-09", "7:00")).toThrow();
    expect(fechaLarga("2026-11-09")).toBe("lunes, 9 de noviembre");
  });
});

describe("catálogo de medicamentos (CSV)", () => {
  it("analiza filas válidas e informa errores por línea sin abortar", () => {
    const { filas, informe } = analizarCsvMedicamentos(
      [
        "dci;nombre_comercial;concentracion;forma;presentacion;via;grupos",
        "Amoxicilina;;500 mg;Cápsula;Caja x 100;Oral;penicilina",
        "Ibuprofeno;Marca Demo;400 mg;Tableta;;Oral;aine|AINE",
        "X;;1 mg;Tableta;;;",
        "Paracetamol;;;Tableta;;;",
        "Amoxicilina;;500 mg;Cápsula;;;",
        "Otro;;1 mg;Tableta;;;grupo malo!",
      ].join("\n"),
    );
    expect(filas).toHaveLength(2);
    expect(filas[1]).toMatchObject({
      nombreComercial: "Marca Demo",
      gruposAlergia: ["aine", "aine"],
    });
    expect(informe.errores.map((e) => e.linea)).toEqual([4, 5, 6, 7]);
  });
});

describe("plantillas de documentos", () => {
  it("sustituye marcadores y deja visibles los desconocidos", () => {
    expect(
      renderizar("Hola {{ paciente.nombre }}, hoy {{hoy}} {{x.y}}", {
        "paciente.nombre": "Ana",
        hoy: "09/11/2026",
      }),
    ).toBe("Hola Ana, hoy 09/11/2026 [x.y]");
  });
  it("detecta marcadores no admitidos según el tipo", () => {
    expect(marcadoresDesconocidos("{{campo.dias}} {{paciente.nhc}}", "DESCANSO_MEDICO")).toEqual(
      [],
    );
    expect(marcadoresDesconocidos("{{campo.dias}}", "JUSTIFICANTE")).toEqual(["campo.dias"]);
    expect(marcadoresDesconocidos("{{campo.riesgos}}", "CONSENTIMIENTO")).toEqual([]);
  });
});

describe("aviso de alergias", () => {
  const alergias = [{ id: "1", descripcion: "Penicilina (urticaria generalizada)" }];
  it("avisa por grupo (amoxicilina → penicilina) y no por medicamentos sin relación", () => {
    const avisos = detectarAlergias(alergias, [
      { orden: 1, texto: "Amoxicilina 500 mg", dci: "Amoxicilina", grupos: ["penicilina"] },
      { orden: 2, texto: "Paracetamol 500 mg", dci: "Paracetamol", grupos: [] },
    ]);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ orden: 1, motivo: "grupo penicilina" });
  });
  it("avisa con texto libre que coincide con la alergia", () => {
    expect(
      detectarAlergias(alergias, [{ orden: 1, texto: "Penicilina benzatínica 1 200 000 UI" }]),
    ).toHaveLength(1);
  });
  it("sin alergias, sin avisos", () => {
    expect(
      detectarAlergias([], [{ orden: 1, texto: "Amoxicilina", grupos: ["penicilina"] }]),
    ).toEqual([]);
  });
});

describe("otros", () => {
  it("teléfonos peruanos para WhatsApp", () => {
    expect(telefonoInternacional("999 000 111")).toBe("51999000111");
    expect(telefonoInternacional("+51 999-000-111")).toBe("51999000111");
    expect(telefonoInternacional("+34 600 000 000")).toBe("34600000000");
    expect(telefonoInternacional("01 4000000")).toBeNull();
  });
  it("texto para PDF con fuentes estándar (WinAnsi)", () => {
    expect(textoPdf("SatO₂ ≥ 95 % ñ é")).toBe("SatO2 >= 95 % ñ é");
    expect(textoPdf("emoji 😀")).toBe("emoji ??");
  });
});
