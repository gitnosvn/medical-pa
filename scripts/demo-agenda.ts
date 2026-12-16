/**
 * Datos ficticios de la Fase 2 para ver la operación diaria en desarrollo:
 * catálogo de medicamentos de prueba, plantillas base, citas de hoy y mañana,
 * lista de espera y, para el paciente HC-00014 (si existe), una receta emitida,
 * un estudio y un justificante. Idempotente en lo posible (no duplica citas que
 * se solapan: las omite).
 *
 * Solo con APP_DEMO_MODE=true. Uso:
 *   npm run demo:agenda -- --usuario <usuario-profesional>
 */
import { and, eq, sql } from "drizzle-orm";
import { registroProfesional } from "../src/lib/registro";
import { createDb } from "../src/db/client";
import { sembrarEconomia } from "../src/db/economia-semilla";
import { sembrarMedicamentos } from "../src/db/medicamentos";
import { asegurarPlantillasBase } from "../src/db/plantillas";
import { paciente, usuario } from "../src/db/schema";
import { sumarDias } from "../src/lib/agenda-fechas";
import { hoyISO } from "../src/lib/formato";
import type { Contexto } from "../src/server/contexto";
import { agregarEspera, cambiarEstadoCita, crearCita } from "../src/server/datos/agenda";
import { crearCobro, registrarComprobante, registrarPago } from "../src/server/datos/caja";
import { listarActos } from "../src/server/datos/tarifas";
import {
  emitirDocumento,
  plantillasVigentes,
  prepararDocumento,
} from "../src/server/datos/documentos";
import { solicitarEstudio } from "../src/server/datos/estudios";
import { crearReceta, emitirReceta, guardarReceta } from "../src/server/datos/recetas";
import { permisosDe, type Rol } from "../src/server/permisos";

if (process.env.APP_DEMO_MODE !== "true") {
  throw new Error("Los datos de demostración solo se crean con APP_DEMO_MODE=true.");
}
const args = process.argv.slice(2);
const i = args.indexOf("--usuario");
const nombreUsuario = i >= 0 ? args[i + 1] : undefined;
if (!nombreUsuario) {
  console.error("Uso: demo-agenda --usuario <usuario-profesional>");
  process.exit(2);
}
const admin = createDb(process.env.DATABASE_URL_ADMIN!, { max: 1 });
const db = createDb(process.env.DATABASE_URL!, { max: 1 });

try {
  const meds = await sembrarMedicamentos(admin);
  const plantillas = await asegurarPlantillasBase(admin);
  await sembrarEconomia(admin);
  console.log(`Catálogo de prueba: ${meds} medicamentos. Plantillas nuevas: ${plantillas}.`);

  const [u] = await db.select().from(usuario).where(eq(usuario.usuario, nombreUsuario));
  if (!u || !u.roles.includes("PROFESIONAL"))
    throw new Error(`«${nombreUsuario}» no es un profesional.`);
  const roles = u.roles as Rol[];
  const ctx: Contexto = {
    db,
    usuario: {
      id: u.id,
      nombre: u.nombre,
      usuario: u.usuario,
      roles,
      colegiatura: registroProfesional(u),
    },
    permisos: permisosDe(roles),
    origen: "script:demo-agenda",
  };
  const porNhc = async (nhc: string) =>
    (
      await db
        .select({ id: paciente.id })
        .from(paciente)
        .where(and(eq(paciente.nhc, nhc), eq(paciente.ficticio, true)))
    )[0]?.id;

  const hoy = hoyISO();
  const plan: [string, string, string, string][] = [
    ["HC-00014", hoy, "09:00", "Control de diabetes"],
    ["HC-00002", hoy, "09:30", "Control de presión"],
    ["HC-00003", hoy, "10:00", "Primera consulta"],
    ["HC-00008", hoy, "10:30", "Resultados"],
    ["HC-00010", sumarDias(hoy, 1), "09:00", "Control"],
    ["HC-00012", sumarDias(hoy, 2), "11:00", "Control post operatorio"],
  ];
  const creadas: string[] = [];
  for (const [nhc, fecha, hora, motivo] of plan) {
    const id = await porNhc(nhc);
    if (!id) continue;
    try {
      creadas.push(
        await crearCita(ctx, {
          pacienteId: id,
          profesionalId: u.id,
          fecha,
          hora,
          duracion: 30,
          motivo,
        }),
      );
    } catch (e) {
      console.log(`  (omitida ${nhc} ${fecha} ${hora}: ${e instanceof Error ? e.message : e})`);
    }
  }
  if (creadas[1]) await cambiarEstadoCita(ctx, creadas[1], "EN_ESPERA");
  if (creadas[0]) await cambiarEstadoCita(ctx, creadas[0], "CONFIRMADA");
  const espera = await porNhc("HC-00009");
  if (espera) {
    const [ya] = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM lista_espera WHERE paciente_id = ${espera} AND estado = 'PENDIENTE'`,
    );
    if (!ya?.n) {
      await agregarEspera(ctx, {
        pacienteId: espera,
        motivo: "Desea adelantar su control",
        prioridad: "ALTA",
        preferencia: "mañanas",
      });
    }
  }

  const rosa = await porNhc("HC-00014");
  if (rosa && u.colegiatura) {
    const [ya] = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM receta WHERE paciente_id = ${rosa}`,
    );
    if (!ya?.n) {
      const r = await crearReceta(ctx, { pacienteId: rosa });
      await guardarReceta(ctx, r, {
        indicacionesGenerales: "Control de glucosa en casa. Dieta baja en azúcares.",
        lineas: [
          {
            medicamentoTexto: "Metformina 850 mg · Tableta",
            dosis: "1 tableta",
            frecuencia: "cada 12 horas",
            via: "Oral",
            duracion: "30 días",
            cantidad: "60",
          },
          {
            medicamentoTexto: "Losartán 50 mg · Tableta",
            dosis: "1 tableta",
            frecuencia: "cada 24 horas",
            via: "Oral",
            duracion: "30 días",
            cantidad: "30",
          },
        ],
      });
      await emitirReceta(ctx, r);
      await solicitarEstudio(ctx, {
        pacienteId: rosa,
        tipo: "LABORATORIO",
        descripcion: "Hemoglobina glicosilada (HbA1c)",
        indicacion: "Control de diabetes tipo 2",
      });
      const [just] = await plantillasVigentes(ctx, "JUSTIFICANTE");
      if (just) {
        const p = await prepararDocumento(ctx, {
          pacienteId: rosa,
          plantillaId: just.id,
          campos: { hora_llegada: "09:00", hora_salida: "09:40" },
        });
        await emitirDocumento(ctx, {
          pacienteId: rosa,
          plantillaId: just.id,
          titulo: p.titulo,
          cuerpo: p.cuerpo,
        });
      }
      console.log("HC-00014: receta emitida, estudio solicitado y justificante.");
    }
  }
  // Fase 3: cobros de ejemplo (uno pagado con comprobante y uno con saldo).
  const [cobrosPrevios] = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM cobro`,
  );
  if (!cobrosPrevios?.n) {
    const actos = Object.fromEntries((await listarActos(ctx)).map((a) => [a.codigo, a.id]));
    const rosaId = await porNhc("HC-00014");
    const otro = await porNhc("HC-00002");
    if (rosaId && actos.CONS) {
      const c1 = await crearCobro(ctx, {
        pacienteId: rosaId,
        lineas: [{ actoId: actos.CONS, concepto: "Consulta médica", cantidad: 1 }],
      });
      await registrarPago(ctx, c1, { importe: "80", medio: "YAPE_PLIN", referencia: "op 000123" });
      await registrarComprobante(ctx, c1, {
        tipo: "RECIBO_HONORARIOS_ELECTRONICO",
        serie: "E001",
        numero: "1",
        fechaEmision: hoy,
        importe: "80",
      });
    }
    if (otro && actos.CTRL && actos.CUR) {
      const c2 = await crearCobro(ctx, {
        pacienteId: otro,
        lineas: [
          { actoId: actos.CTRL, concepto: "Control", cantidad: 1 },
          { actoId: actos.CUR, concepto: "Curación", cantidad: 1 },
        ],
      });
      await registrarPago(ctx, c2, { importe: "50", medio: "EFECTIVO" });
    }
    console.log(
      "Caja: 2 cobros de ejemplo (uno pagado con comprobante, otro con saldo de S/ 40.00).",
    );
  }
  console.log(`Citas creadas: ${creadas.length} (hoy y próximos días). Lista de espera: 1.`);
} finally {
  await db.$client.end();
  await admin.$client.end();
}
