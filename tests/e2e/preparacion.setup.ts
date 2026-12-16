import { mkdirSync, writeFileSync } from "node:fs";
import { test as setup } from "@playwright/test";
import { crearUsuarioBase } from "@/server/datos/administracion";
import {
  agregarDiagnostico,
  crearBorrador,
  firmarAtencion,
  guardarBorrador,
} from "@/server/datos/atenciones";
import { sumarDias } from "@/lib/agenda-fechas";
import { hoyISO } from "@/lib/formato";
import { agregarEspera, cambiarEstadoCita, crearCita } from "@/server/datos/agenda";
import {
  crearCobro,
  crearPresupuesto,
  registrarComprobante,
  registrarPago,
} from "@/server/datos/caja";
import {
  crearConsentimiento,
  emitirDocumento,
  plantillasVigentes,
  prepararDocumento,
} from "@/server/datos/documentos";
import { solicitarEstudio } from "@/server/datos/estudios";
import { crearReceta, emitirReceta, guardarReceta } from "@/server/datos/recetas";
import { idPaciente, prepararEntorno } from "../integration/entorno";
import { DIR_AUTH, RUTA_DATOS, estado, iniciarSesion, type DatosE2E } from "./datos";

/**
 * Prepara la base de pruebas (recreada desde cero, solo datos ficticios),
 * crea usuarios con contraseña conocida y deja una sesión iniciada por rol.
 */
setup("preparar base, usuarios y sesiones", async ({ browser }) => {
  setup.setTimeout(120_000);
  mkdirSync(DIR_AUTH, { recursive: true });
  const e = await prepararEntorno();
  try {
    const password = "Prueba-E2E segura 2026";
    const usuarios: DatosE2E["usuarios"] = {};
    const crear = async (clave: string, roles: string[], colegiatura = "") => {
      const c = await crearUsuarioBase(
        e.admin,
        {
          usuario: `e2e.${clave}`,
          nombre: `E2E ${clave}`,
          roles,
          colegiatura,
          especialidad: "",
          email: "",
        },
        { ficticio: true, password },
      );
      usuarios[clave] = { usuario: c.usuario, password, secreto: c.secretoTotp };
    };
    await crear("profesional", ["PROFESIONAL"], "000777");
    await crear("asistente", ["ASISTENTE"]);
    await crear("admin", ["ADMIN"]);
    // Usuarios propios de cada perfil para las pruebas de acceso (evita reutilizar códigos TOTP).
    for (const p of ["iphone", "ipad-vertical", "ipad-horizontal", "computadora"]) {
      await crear(`acceso-${p}`, ["PROFESIONAL"], "000888");
      await crear(`bloqueo-${p}`, ["ASISTENTE"]);
      const temporal = await crearUsuarioBase(
        e.admin,
        {
          usuario: `e2e.nuevo-${p}`,
          nombre: `E2E nuevo ${p}`,
          roles: ["ASISTENTE"],
          colegiatura: "",
          especialidad: "",
          email: "",
        },
        { ficticio: true },
      );
      usuarios[`nuevo-${p}`] = {
        usuario: temporal.usuario,
        password: temporal.passwordTemporal,
        secreto: temporal.secretoTotp,
      };
    }

    // Atenciones de ejemplo (firmada y borrador) creadas con la profesional e2e.
    const [prof] = await e.admin.$client<
      { id: string }[]
    >`SELECT id FROM usuario WHERE usuario = 'e2e.profesional'`;
    const ctx = {
      ...e.ctx("profesional"),
      usuario: {
        id: prof!.id,
        nombre: "E2E profesional",
        usuario: "e2e.profesional",
        roles: ["PROFESIONAL" as const],
        colegiatura: "000777",
      },
    };
    const adulto = await idPaciente(e.admin, "HC-00001");
    const firmada = await crearBorrador(ctx, adulto);
    await guardarBorrador(ctx, firmada, {
      tipo: "CONSULTA",
      motivo: "Dolor de garganta y fiebre de dos días",
      examenFisico: "Faringe congestiva sin exudado",
      signosVitales: { temperatura: "38.2", fc: "96" },
      plan: "Paracetamol 500 mg cada 8 horas por 3 días",
    });
    await agregarDiagnostico(ctx, firmada, { cie10: "J02.9", tipo: "P" });
    await firmarAtencion(ctx, firmada);
    const borrador = await crearBorrador(ctx, await idPaciente(e.admin, "HC-00005"));
    await guardarBorrador(ctx, borrador, {
      tipo: "CONTROL",
      motivo: "Control de presión arterial",
    });

    // Fase 2: agenda, receta, estudio, documento y consentimiento de ejemplo.
    const menor = await idPaciente(e.admin, "HC-00007");
    const otro = await idPaciente(e.admin, "HC-00002");
    const citaHoy = await crearCita(ctx, {
      pacienteId: otro,
      profesionalId: prof!.id,
      fecha: hoyISO(),
      hora: "06:00",
      duracion: 20,
      motivo: "Control",
    });
    await cambiarEstadoCita(ctx, citaHoy, "EN_ESPERA");
    const citaManana = await crearCita(ctx, {
      pacienteId: adulto,
      profesionalId: prof!.id,
      fecha: sumarDias(hoyISO(), 1),
      hora: "06:00",
      duracion: 20,
      motivo: "Resultados",
    });
    await agregarEspera(ctx, { pacienteId: otro, motivo: "Primera consulta", prioridad: "ALTA" });
    const recetaEmitida = await crearReceta(ctx, { pacienteId: adulto, atencionId: firmada });
    await guardarReceta(ctx, recetaEmitida, {
      indicacionesGenerales: "Abundantes líquidos",
      lineas: [
        {
          medicamentoTexto: "Paracetamol 500 mg · Tableta",
          dosis: "1 tableta",
          frecuencia: "cada 8 horas",
          via: "Oral",
          duracion: "3 días",
        },
      ],
    });
    await emitirReceta(ctx, recetaEmitida);
    const recetaBorrador = await crearReceta(ctx, { pacienteId: adulto });
    await guardarReceta(ctx, recetaBorrador, {
      lineas: [
        {
          medicamentoTexto: "Loratadina 10 mg · Tableta",
          dosis: "1 tableta",
          frecuencia: "cada 24 horas",
          duracion: "7 días",
        },
      ],
    });
    const estudio = await solicitarEstudio(ctx, {
      pacienteId: adulto,
      atencionId: firmada,
      tipo: "LABORATORIO",
      descripcion: "Hemograma completo",
    });
    const [desc] = await plantillasVigentes(ctx, "DESCANSO_MEDICO");
    const prep = await prepararDocumento(ctx, {
      pacienteId: adulto,
      atencionId: firmada,
      plantillaId: desc!.id,
      campos: { dias: "2", desde: hoyISO(), hasta: sumarDias(hoyISO(), 1) },
    });
    const documento = await emitirDocumento(ctx, {
      pacienteId: adulto,
      atencionId: firmada,
      plantillaId: desc!.id,
      titulo: prep.titulo,
      cuerpo: prep.cuerpo,
    });
    const [cons] = await plantillasVigentes(ctx, "CONSENTIMIENTO");
    const [resp] = await e.admin.$client<{ id: string }[]>`
      SELECT id FROM responsable WHERE paciente_id = ${menor} LIMIT 1`;
    const consentimiento = await crearConsentimiento(ctx, {
      pacienteId: menor,
      plantillaId: cons!.id,
      procedimiento: "Retiro de puntos",
      riesgos: "Dolor leve, sangrado mínimo",
      firmante: resp!.id,
    });
    const [{ documento_id: documentoConsentimiento }] = (await e.admin.$client<
      { documento_id: string }[]
    >`SELECT documento_id FROM consentimiento WHERE id = ${consentimiento}`) as unknown as [
      { documento_id: string },
    ];

    // Fase 3: un cobro con pago parcial y comprobante, y un presupuesto vigente.
    const cobro = await crearCobro(ctx, {
      pacienteId: adulto,
      atencionId: firmada,
      lineas: [
        { concepto: "Consulta médica", cantidad: 1, precioUnitario: "80" },
        { concepto: "Curación", cantidad: 1, precioUnitario: "40", descuento: "5" },
      ],
    });
    await registrarPago(ctx, cobro, { importe: "60", medio: "EFECTIVO" });
    await registrarComprobante(ctx, cobro, {
      tipo: "RECIBO_HONORARIOS_ELECTRONICO",
      serie: "E001",
      numero: "1",
      fechaEmision: hoyISO(),
      importe: "115",
    });
    const presupuesto = await crearPresupuesto(ctx, {
      pacienteId: adulto,
      vigenteHasta: sumarDias(hoyISO(), 30),
      lineas: [{ concepto: "Procedimiento menor", cantidad: 1, precioUnitario: "150" }],
    });

    const datos: DatosE2E = {
      usuarios,
      pacientes: {
        adulto,
        menor,
        asistente: await idPaciente(e.admin, "HC-00009"),
        otro,
      },
      atenciones: { firmada, borrador },
      fase2: {
        citaHoy,
        citaManana,
        recetaEmitida,
        recetaBorrador,
        estudio,
        documento,
        documentoConsentimiento,
      },
      fase3: { cobro, presupuesto },
    };
    writeFileSync(RUTA_DATOS, JSON.stringify(datos, null, 2));

    for (const rol of ["profesional", "asistente", "admin"] as const) {
      const contexto = await browser.newContext();
      const page = await contexto.newPage();
      await iniciarSesion(page, usuarios[rol]!);
      await contexto.storageState({ path: estado(rol) });
      await contexto.close();
    }
  } finally {
    await e.cerrar();
  }
});
