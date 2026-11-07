/**
 * Datos 100 % FICTICIOS. Los documentos usan el prefijo 99 (rango no emitido
 * a la fecha) y los teléfonos el bloque 900 000 xxx, y todos los registros
 * llevan ficticio = true. No contienen ni derivan de datos reales.
 */
import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { configuracion, paciente } from "./schema";

type NuevoPaciente = typeof paciente.$inferInsert;

type Base = Pick<NuevoPaciente, "nombres" | "apellido1" | "apellido2" | "sexo" | "fechaNac">;

const BASE: Base[] = [
  {
    nombres: "María José",
    apellido1: "Huamán",
    apellido2: "Quispe",
    sexo: "F",
    fechaNac: "1985-03-14",
  },
  {
    nombres: "José Luis",
    apellido1: "Ñañez",
    apellido2: "Ríos",
    sexo: "M",
    fechaNac: "1972-11-02",
  },
  {
    nombres: "Ana Lucía",
    apellido1: "Pérez",
    apellido2: "Cárdenas",
    sexo: "F",
    fechaNac: "1999-07-21",
  },
  {
    nombres: "Óscar",
    apellido1: "Mamani",
    apellido2: "Condori",
    sexo: "M",
    fechaNac: "1960-01-30",
  },
  {
    nombres: "Rosa Elvira",
    apellido1: "Gutiérrez",
    apellido2: "Paredes",
    sexo: "F",
    fechaNac: "1948-05-09",
  },
  {
    nombres: "Mateo",
    apellido1: "Fernández",
    apellido2: "Salazar",
    sexo: "M",
    fechaNac: "2016-09-18",
  },
  { nombres: "Lucía", apellido1: "Chávez", apellido2: "Torres", sexo: "F", fechaNac: "2021-12-01" },
  {
    nombres: "Julián Andrés",
    apellido1: "Vásquez",
    apellido2: null,
    sexo: "M",
    fechaNac: "1991-04-27",
  },
  {
    nombres: "Carmen",
    apellido1: "Rodríguez",
    apellido2: "Ayala",
    sexo: "F",
    fechaNac: "1979-08-15",
  },
  { nombres: "Iñaki", apellido1: "Zúñiga", apellido2: "Loayza", sexo: "M", fechaNac: "1988-02-11" },
  {
    nombres: "Valeria",
    apellido1: "Quispe",
    apellido2: "Huamán",
    sexo: "F",
    fechaNac: "2003-10-05",
  },
  { nombres: "Raúl", apellido1: "Sánchez", apellido2: "Tello", sexo: "M", fechaNac: "1955-06-23" },
];

export const PACIENTES_FICTICIOS: NuevoPaciente[] = BASE.map((p, i): NuevoPaciente => {
  const n = String(i + 1).padStart(3, "0");
  const menor = Number(p.fechaNac.slice(0, 4)) >= 2015;
  return {
    ...p,
    nhc: `HC-${String(i + 1).padStart(5, "0")}`,
    tipoDocumento: "DNI",
    numeroDocumento: `99000${n}`,
    telefono: menor ? null : `900000${n}`,
    email: menor ? null : `paciente${n}@ejemplo.test`,
    domicilio: `Av. Ficticia ${100 + i}, Lima`,
    ficticio: true,
  };
});

// Un caso sin documento: número provisional.
PACIENTES_FICTICIOS.push({
  nhc: "HC-00013",
  tipoDocumento: "OTRO",
  numeroDocumento: "PROV-0001",
  documentoProvisional: true,
  nombres: "Paciente",
  apellido1: "Sin Documento",
  sexo: "X",
  fechaNac: "1990-01-01",
  ficticio: true,
});

export async function sembrar(database: Db): Promise<{ pacientes: number }> {
  await database
    .insert(configuracion)
    .values({ id: 1, nombreConsultorio: "Consultorio Demostración (datos ficticios)" })
    .onConflictDoNothing();
  await database.insert(paciente).values(PACIENTES_FICTICIOS).onConflictDoNothing();
  const [row] = await database.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM paciente WHERE ficticio`,
  );
  return { pacientes: row?.n ?? 0 };
}
