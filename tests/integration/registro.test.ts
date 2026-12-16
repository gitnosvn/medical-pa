import { generate } from "otplib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  iniciarSesion,
  validarSesion,
  verificarSegundoFactor,
  type OpcionesAcceso,
} from "@/server/auth/acceso";
import { actualizarUsuario, listarUsuarios } from "@/server/datos/administracion";
import { crearReceta, emitirReceta, guardarReceta, obtenerReceta } from "@/server/datos/recetas";
import { permisosDe } from "@/server/permisos";
import { idPaciente, prepararEntorno, type Entorno } from "./entorno";

const OP: OpcionesAcceso = {
  maxIntentos: 5,
  bloqueoMinutos: 15,
  inactividadMinutos: 15,
  maxHoras: 12,
  dispositivoDias: 0,
};

let e: Entorno;
beforeAll(async () => {
  e = await prepararEntorno();
});
afterAll(async () => {
  await e?.cerrar();
});

describe("registro profesional (CMP…-RNE…)", () => {
  it("el administrador edita la colegiatura y el RNE (sin cambiar el usuario)", async () => {
    const u = e.usuarios.profesional;
    await actualizarUsuario(e.ctx("admin"), u.usuarioId, {
      nombre: u.nombre,
      roles: ["PROFESIONAL"],
      colegiatura: "35132",
      colegio: "cmp",
      rne: "28290",
      especialidad: "Medicina interna",
      email: "",
    });
    const fila = (await listarUsuarios(e.ctx("admin"))).find((x) => x.id === u.usuarioId)!;
    expect(fila).toMatchObject({
      usuario: u.usuario,
      colegiatura: "35132",
      colegio: "CMP",
      rne: "28290",
    });
  });

  it("la sesión compone el registro y la receta emitida lo guarda sellado", async () => {
    const u = e.usuarios.profesional;
    const r = await iniciarSesion(
      e.app,
      { usuario: u.usuario, password: u.passwordTemporal, origen: null, agente: null },
      OP,
    );
    if (!r.ok || !r.pendienteMfa) throw new Error("login");
    const v = await verificarSegundoFactor(
      e.app,
      r.token,
      await generate({ secret: u.secretoTotp }),
      null,
      OP,
    );
    expect(v.ok).toBe(true);
    const s = await validarSesion(e.app, r.token, null, OP);
    expect(s?.colegiatura).toBe("CMP35132-RNE28290");

    // Contexto equivalente al de la app (sesión real).
    const ctx = {
      db: e.app,
      usuario: {
        id: s!.id,
        nombre: s!.nombre,
        usuario: s!.usuario,
        roles: s!.roles,
        colegiatura: s!.colegiatura,
      },
      permisos: permisosDe(s!.roles),
      origen: null,
    };
    const id = await crearReceta(ctx, { pacienteId: await idPaciente(e.admin, "HC-00004") });
    await guardarReceta(ctx, id, {
      lineas: [
        {
          medicamentoTexto: "Paracetamol 500 mg",
          dosis: "1 tableta",
          frecuencia: "cada 8 horas",
          duracion: "3 días",
        },
      ],
    });
    await emitirReceta(ctx, id);
    expect((await obtenerReceta(ctx, id)).colegiatura).toBe("CMP35132-RNE28290");

    // El PDF muestra el registro completo (sin la palabra «Colegiatura»).
    const { pdfReceta } = await import("@/server/pdf/documentos");
    const pdf = (await pdfReceta(ctx, id)).datos.toString("latin1");
    expect(pdf).not.toContain("Colegiatura");
  });
});
