import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { horaLocal, instanteALocal } from "@/lib/agenda-fechas";
import { ErrorPermiso } from "@/server/contexto";
import {
  admitirSinCita,
  atenderCita,
  crearCita,
  listarCitas,
  obtenerCita,
} from "@/server/datos/agenda";
import { firmarAtencion, guardarBorrador, agregarDiagnostico } from "@/server/datos/atenciones";
import { crearReceta, recetasPaciente } from "@/server/datos/recetas";
import { idPaciente, prepararEntorno, type Entorno } from "./entorno";

let e: Entorno;
let pacA: string;
let pacB: string;
let pacC: string;
beforeAll(async () => {
  e = await prepararEntorno();
  pacA = await idPaciente(e.admin, "HC-00005");
  pacB = await idPaciente(e.admin, "HC-00006");
  pacC = await idPaciente(e.admin, "HC-00007");
});
afterAll(async () => {
  await e?.cerrar();
});

const prof = () => e.usuarios.profesional.usuarioId;

describe("admisión sin cita (pacientes que llegan sin reserva)", () => {
  it("el asistente admite: queda «Llegó», sin reserva, auditado y sin recordatorios", async () => {
    const id = await admitirSinCita(e.ctx("asistente"), {
      pacienteId: pacA,
      profesionalId: prof(),
      motivo: "Dolor de garganta",
    });
    const c = await obtenerCita(e.ctx("asistente"), id);
    expect(c).toMatchObject({ estado: "EN_ESPERA", sinReserva: true, motivo: "Dolor de garganta" });
    expect(c.llegadaEn).not.toBeNull();
    expect(c.recordatorios).toHaveLength(0);
    const [ev] = await e.admin.$client<{ resultado: string; paciente_id: string }[]>`
      SELECT resultado, paciente_id FROM auditoria
      WHERE accion = 'ADMISION_SIN_CITA' AND entidad_id = ${id}`;
    expect(ev).toMatchObject({ resultado: "OK", paciente_id: pacA });
  });

  it("no bloquea horario: convive con citas reservadas del mismo profesional", async () => {
    // Cita reservada justo ahora para otro paciente.
    const ahora = instanteALocal(new Date());
    const reservada = await crearCita(e.ctx("asistente"), {
      pacienteId: pacC,
      profesionalId: prof(),
      fecha: ahora.fecha,
      hora: ahora.hora,
      duracion: 60,
    });
    const id = await admitirSinCita(e.ctx("asistente"), {
      pacienteId: pacB,
      profesionalId: prof(),
    });
    const hoy = await listarCitas(e.ctx("asistente"), {
      desde: new Date(Date.now() - 86_400_000),
      hasta: new Date(Date.now() + 86_400_000),
    });
    expect(hoy.map((c) => c.id)).toEqual(expect.arrayContaining([reservada, id]));
    // La restricción de solapes sigue vigente para las reservas.
    await expect(
      crearCita(e.ctx("asistente"), {
        pacienteId: pacA,
        profesionalId: prof(),
        fecha: ahora.fecha,
        hora: ahora.hora,
        duracion: 30,
      }),
    ).rejects.toThrow(/se cruza/);
  });

  it("evita duplicados: ya en el consultorio o con cita reservada hoy", async () => {
    await expect(
      admitirSinCita(e.ctx("asistente"), { pacienteId: pacA, profesionalId: prof() }),
    ).rejects.toThrow(/ya está en el consultorio/);
    const reservada = await obtenerCita(
      e.ctx("asistente"),
      (
        await listarCitas(e.ctx("asistente"), {
          desde: new Date(Date.now() - 86_400_000),
          hasta: new Date(Date.now() + 86_400_000),
        })
      ).find((c) => c.pacienteId === pacC)!.id,
    );
    await expect(
      admitirSinCita(e.ctx("asistente"), { pacienteId: pacC, profesionalId: prof() }),
    ).rejects.toThrow(`tiene cita hoy a las ${horaLocal(reservada.inicio)}`);
  });

  it("el profesional atiende al admitido; al firmar queda atendida; la receta va a la atención", async () => {
    const [c] = (
      await listarCitas(e.ctx("profesional"), {
        desde: new Date(Date.now() - 86_400_000),
        hasta: new Date(Date.now() + 86_400_000),
      })
    ).filter((x) => x.pacienteId === pacA && x.sinReserva);
    const atencionId = await atenderCita(e.ctx("profesional"), c!.id);
    await guardarBorrador(e.ctx("profesional"), atencionId, { motivo: "Odinofagia" });
    await agregarDiagnostico(e.ctx("profesional"), atencionId, { cie10: "J02.9", tipo: "P" });
    const recetaId = await crearReceta(e.ctx("profesional"), { pacienteId: pacA, atencionId });
    const recetas = await recetasPaciente(e.ctx("profesional"), pacA, atencionId);
    expect(recetas).toEqual([
      expect.objectContaining({ id: recetaId, estado: "BORRADOR", profesionalId: prof() }),
    ]);
    await firmarAtencion(e.ctx("profesional"), atencionId);
    expect((await obtenerCita(e.ctx("profesional"), c!.id)).estado).toBe("ATENDIDA");
  });

  it("valida profesional y permisos (el administrador no admite)", async () => {
    await expect(
      admitirSinCita(e.ctx("asistente"), {
        pacienteId: pacB,
        profesionalId: e.usuarios.asistente.usuarioId,
      }),
    ).rejects.toThrow(/Revisa los campos/);
    await expect(
      admitirSinCita(e.ctx("admin"), { pacienteId: pacB, profesionalId: prof() }),
    ).rejects.toThrow(ErrorPermiso);
  });
});
