import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErrorPermiso, ErrorValidacion } from "@/server/contexto";
import {
  consultarAuditoria,
  crearUsuario,
  guardarConfiguracion,
  listarIncidentes,
} from "@/server/datos/administracion";
import {
  agregarDiagnostico,
  corregirAtencion,
  crearBorrador,
  firmarAtencion,
  guardarBorrador,
  obtenerAtencion,
} from "@/server/datos/atenciones";
import { buscarGlobal } from "@/server/datos/busqueda-global";
import { exportarPaciente } from "@/server/datos/exportar";
import { crearAntecedente, crearPaciente, obtenerFicha } from "@/server/datos/pacientes";
import { idPaciente, prepararEntorno, ultimosEventos, type Entorno } from "./entorno";

let e: Entorno;
let pacienteId: string;
let atencionId: string;

beforeAll(async () => {
  e = await prepararEntorno();
  pacienteId = await idPaciente(e.admin, "HC-00001");
  const prof = e.ctx("profesional");
  atencionId = await crearBorrador(prof, pacienteId);
  await guardarBorrador(prof, atencionId, {
    tipo: "CONSULTA",
    motivo: "Odinofagia y fiebre",
    examenFisico: "Amígdalas hipertróficas con exudado",
  });
  await agregarDiagnostico(prof, atencionId, { cie10: "J03.9", tipo: "P" });
  await firmarAtencion(prof, atencionId);
});
afterAll(async () => {
  await e?.cerrar();
});

describe("Asistente: sin texto clínico por defecto", () => {
  it("ve identidad y alertas, pero no antecedentes clínicos ni contenido de atenciones", async () => {
    const f = await obtenerFicha(e.ctx("asistente"), pacienteId);
    expect(f.paciente.nhc).toBe("HC-00001");
    expect(f.alertas.map((a) => a.descripcion)).toContain("Penicilina (urticaria generalizada)");
    expect(f.antecedentes).toBeNull();
    const at = f.linea.find((x) => x.tipo === "atencion");
    expect(at?.restringido).toBe(true);
    expect(at?.detalle).toBeNull();
    expect(JSON.stringify(f)).not.toContain("Odinofagia");
  });

  it("no puede abrir una atención y el intento queda auditado como DENEGADO", async () => {
    await expect(obtenerAtencion(e.ctx("asistente"), atencionId)).rejects.toBeInstanceOf(
      ErrorPermiso,
    );
    const [ev] = await ultimosEventos(e.admin, 1);
    expect(ev).toMatchObject({
      accion: "ATENCION_LEER",
      resultado: "DENEGADO",
      usuario_id: e.usuarios.asistente.usuarioId,
    });
  });

  it("la búsqueda global no devuelve coincidencias clínicas", async () => {
    const r = await buscarGlobal(e.ctx("asistente"), "amigdalitis");
    expect(r.clinicos).toEqual([]);
    expect(r.clinicoRestringido).toBe(true);
    const porNombre = await buscarGlobal(e.ctx("asistente"), "Huaman");
    expect(porNombre.pacientes.length).toBeGreaterThan(0);
  });

  it("puede registrar alergias pero no antecedentes clínicos", async () => {
    await expect(
      crearAntecedente(e.ctx("asistente"), pacienteId, { tipo: "ALERGIA", descripcion: "Látex" }),
    ).resolves.toBeTypeOf("string");
    await expect(
      crearAntecedente(e.ctx("asistente"), pacienteId, {
        tipo: "PATOLOGICO",
        descripcion: "Gastritis",
      }),
    ).rejects.toBeInstanceOf(ErrorPermiso);
  });

  it("no puede crear atenciones, firmar, corregir ni exportar", async () => {
    const asis = e.ctx("asistente");
    await expect(crearBorrador(asis, pacienteId)).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(firmarAtencion(asis, atencionId)).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(
      corregirAtencion(asis, atencionId, {
        motivo: "x".repeat(20),
        contenido: {},
        diagnosticos: [],
      }),
    ).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(exportarPaciente(asis, pacienteId)).rejects.toBeInstanceOf(ErrorPermiso);
  });

  it("puede registrar pacientes", async () => {
    const id = await crearPaciente(e.ctx("asistente"), {
      tipoDocumento: "DNI",
      numeroDocumento: "99000200",
      nombres: "Nueva",
      apellido1: "Admisión",
      sexo: "F",
      fechaNac: "1990-02-02",
    });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("con la opción configurable activada, puede leer texto clínico", async () => {
    const asis = e.ctx("asistente", { asistenteVeClinico: true });
    const f = await obtenerFicha(asis, pacienteId);
    expect(f.antecedentes).not.toBeNull();
    await expect(obtenerAtencion(asis, atencionId)).resolves.toMatchObject({ id: atencionId });
    // Pero sigue sin poder escribir clínica.
    await expect(crearBorrador(asis, pacienteId)).rejects.toBeInstanceOf(ErrorPermiso);
  });
});

describe("Profesional", () => {
  it("lee la atención, que queda auditada como lectura", async () => {
    const at = await obtenerAtencion(e.ctx("profesional"), atencionId);
    expect(at.contenido.motivo).toBe("Odinofagia y fiebre");
    expect((await ultimosEventos(e.admin, 1))[0]).toMatchObject({
      accion: "ATENCION_LEER",
      resultado: "OK",
    });
  });

  it("encuentra por diagnóstico y por texto clínico", async () => {
    const prof = e.ctx("profesional");
    const porDx = await buscarGlobal(prof, "J03");
    expect(
      porDx.clinicos.some((c) => c.origen === "diagnostico" && c.atencionId === atencionId),
    ).toBe(true);
    const porTexto = await buscarGlobal(prof, "exudado");
    expect(
      porTexto.clinicos.some((c) => c.origen === "atencion" && c.fragmento.includes("«exudado»")),
    ).toBe(true);
    const porMedicamento = await buscarGlobal(prof, "metformina");
    expect(porMedicamento.clinicos.some((c) => c.origen === "antecedente")).toBe(true);
  });

  it("no administra usuarios, auditoría, incidentes ni configuración", async () => {
    const prof = e.ctx("profesional");
    await expect(consultarAuditoria(prof)).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(listarIncidentes(prof)).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(
      crearUsuario(prof, { usuario: "intruso", nombre: "Intruso", roles: ["ADMIN"] }),
    ).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(guardarConfiguracion(prof, {})).rejects.toBeInstanceOf(ErrorPermiso);
  });
});

describe("Administrador", () => {
  it("gestiona auditoría pero no accede a la historia clínica", async () => {
    const adm = e.ctx("admin");
    await expect(consultarAuditoria(adm)).resolves.toBeInstanceOf(Array);
    await expect(obtenerFicha(adm, pacienteId)).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(obtenerAtencion(adm, atencionId)).rejects.toBeInstanceOf(ErrorPermiso);
  });

  it("no puede dejar el sistema sin administrador ni desactivarse a sí mismo", async () => {
    const { cambiarActivoUsuario } = await import("@/server/datos/administracion");
    const adm = e.ctx("admin");
    await expect(
      cambiarActivoUsuario(adm, e.usuarios.admin.usuarioId, false, "prueba de bloqueo"),
    ).rejects.toBeInstanceOf(ErrorValidacion);
  });
});
