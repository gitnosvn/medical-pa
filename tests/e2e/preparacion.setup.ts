import { mkdirSync, writeFileSync } from "node:fs";
import { test as setup } from "@playwright/test";
import { crearUsuarioBase } from "@/server/datos/administracion";
import {
  agregarDiagnostico,
  crearBorrador,
  firmarAtencion,
  guardarBorrador,
} from "@/server/datos/atenciones";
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

    const datos: DatosE2E = {
      usuarios,
      pacientes: {
        adulto,
        menor: await idPaciente(e.admin, "HC-00007"),
        asistente: await idPaciente(e.admin, "HC-00009"),
      },
      atenciones: { firmada, borrador },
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
