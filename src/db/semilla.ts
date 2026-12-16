/**
 * Datos 100 % FICTICIOS. Los documentos usan el prefijo 99 (rango no emitido
 * a la fecha) y los teléfonos el bloque 900 000 xxx, y todos los registros
 * llevan ficticio = true. No contienen ni derivan de datos reales.
 */
import { sql } from "drizzle-orm";
import { sembrarEconomia } from "./economia-semilla";
import { sembrarMedicamentos } from "./medicamentos";
import { asegurarPlantillasBase } from "./plantillas";
import type { Db } from "./client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analizarCsv, importarCie10 } from "./cie10";
import { antecedente, configuracion, paciente, responsable } from "./schema";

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

const RESPONSABLES: Record<
  string,
  { nombre: string; numeroDocumento: string; parentesco: string }
> = {
  "HC-00006": {
    nombre: "Patricia Salazar Rojas",
    numeroDocumento: "99000101",
    parentesco: "Madre",
  },
  "HC-00007": { nombre: "Jorge Chávez Mendoza", numeroDocumento: "99000102", parentesco: "Padre" },
};

const ANTECEDENTES: {
  nhc: string;
  tipo: (typeof antecedente.$inferInsert)["tipo"];
  descripcion: string;
  severidad?: "LEVE" | "MODERADA" | "GRAVE";
}[] = [
  {
    nhc: "HC-00001",
    tipo: "ALERGIA",
    descripcion: "Penicilina (urticaria generalizada)",
    severidad: "GRAVE",
  },
  { nhc: "HC-00001", tipo: "PATOLOGICO", descripcion: "Asma bronquial en la infancia" },
  { nhc: "HC-00004", tipo: "PATOLOGICO", descripcion: "Diabetes mellitus tipo 2 desde 2015" },
  { nhc: "HC-00004", tipo: "MEDICACION_HABITUAL", descripcion: "Metformina 850 mg cada 12 horas" },
  {
    nhc: "HC-00005",
    tipo: "RIESGO",
    descripcion: "Riesgo de caídas (usa bastón)",
    severidad: "MODERADA",
  },
  {
    nhc: "HC-00005",
    tipo: "ALERGIA",
    descripcion: "Ácido acetilsalicílico",
    severidad: "MODERADA",
  },
  { nhc: "HC-00012", tipo: "QUIRURGICO", descripcion: "Colecistectomía laparoscópica (2010)" },
];

/** Carga el CIE-10 de prueba (no es un catálogo oficial; ver docs/pendientes-legales.md). */
export { sembrarMedicamentos };

export async function sembrarCie10(database: Db): Promise<number> {
  const ruta = join(process.cwd(), "datos-prueba", "cie10-prueba.csv");
  const { filas, informe } = analizarCsv(readFileSync(ruta, "utf8"));
  await importarCie10(database, filas, "datos de prueba (no oficial)", informe);
  return filas.length;
}

/** Requiere el rol propietario (ajusta secuencias). */
export async function sembrar(database: Db): Promise<{ pacientes: number; cie10: number }> {
  await database
    .insert(configuracion)
    .values({
      id: 1,
      nombreConsultorio: "Consultorio Demostración (datos ficticios)",
      prefijoNhc: "HC-",
    })
    .onConflictDoNothing();
  const cie = await sembrarCie10(database);
  await sembrarMedicamentos(database);
  await asegurarPlantillasBase(database);
  await sembrarEconomia(database);
  const insertados = await database
    .insert(paciente)
    .values(PACIENTES_FICTICIOS)
    .onConflictDoNothing()
    .returning({ id: paciente.id, nhc: paciente.nhc });
  const porNhc = new Map(insertados.map((p) => [p.nhc, p.id]));
  for (const [nhc, r] of Object.entries(RESPONSABLES)) {
    const id = porNhc.get(nhc);
    if (id)
      await database.insert(responsable).values({ pacienteId: id, tipoDocumento: "DNI", ...r });
  }
  for (const a of ANTECEDENTES) {
    const id = porNhc.get(a.nhc);
    if (id) {
      await database.insert(antecedente).values({
        pacienteId: id,
        tipo: a.tipo,
        descripcion: a.descripcion,
        severidad: a.severidad ?? null,
      });
    }
  }
  await database.execute(
    sql`SELECT setval('paciente_nhc_seq', GREATEST((SELECT count(*) FROM paciente), 1))`,
  );
  const [row] = await database.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM paciente WHERE ficticio`,
  );
  return { pacientes: row?.n ?? 0, cie10: cie };
}
