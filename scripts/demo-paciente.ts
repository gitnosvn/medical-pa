/**
 * Crea UN paciente ficticio de demostración con historia completa: antecedentes,
 * alertas, atenciones firmadas (una con corrección), un borrador y adjuntos
 * cifrados. Usa las funciones reales del sistema (sellos, cifrado y auditoría).
 *
 * Solo con APP_DEMO_MODE=true. Uso (desde el host, con el entorno en marcha):
 *   npm run demo:paciente -- --usuario <usuario-profesional>
 */
import { deflateSync } from "node:zlib";
import { and, eq, sql } from "drizzle-orm";
import { registroProfesional } from "../src/lib/registro";
import { createDb } from "../src/db/client";
import { atencion, paciente, usuario } from "../src/db/schema";
import type { Contexto } from "../src/server/contexto";
import { subirAdjunto } from "../src/server/datos/adjuntos";
import {
  agregarDiagnostico,
  corregirAtencion,
  crearBorrador,
  firmarAtencion,
  guardarBorrador,
} from "../src/server/datos/atenciones";
import { crearAntecedente, crearPaciente } from "../src/server/datos/pacientes";
import { permisosDe, type Rol } from "../src/server/permisos";

const DOCUMENTO = "99000014";

if (process.env.APP_DEMO_MODE !== "true") {
  throw new Error("El paciente de demostración solo se crea con APP_DEMO_MODE=true.");
}
const args = process.argv.slice(2);
const i = args.indexOf("--usuario");
const nombreUsuario = i >= 0 ? args[i + 1] : undefined;
if (!nombreUsuario) {
  console.error("Uso: demo-paciente --usuario <usuario-profesional>");
  process.exit(2);
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL no definida");
const db = createDb(url, { max: 1 });

// ---------- archivos ficticios válidos (PDF y PNG reales) ----------

function pdfTexto(titulo: string, lineas: string[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const flujo = [
    "BT /F1 16 Tf 50 790 Td",
    `(${esc(titulo)}) Tj`,
    "/F1 11 Tf 0 -28 Td",
    ...lineas.flatMap((l) => [`(${esc(l)}) Tj`, "0 -16 Td"]),
    "ET",
  ].join("\n");
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(flujo, "latin1")} >>\nstream\n${flujo}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let salida = "%PDF-1.4\n";
  const offsets: number[] = [];
  objetos.forEach((o, n) => {
    offsets.push(Buffer.byteLength(salida, "latin1"));
    salida += `${n + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(salida, "latin1");
  salida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  salida += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  salida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(salida, "latin1");
}

const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (const x of b) c = TABLA_CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function bloque(tipo: string, datos: Buffer): Buffer {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, "ascii"), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([largo, cuerpo, crc]);
}

/** Imagen tipo trazado de ECG (dibujada; no es un ECG real). */
function pngTrazado(ancho = 640, alto = 240): Buffer {
  const px = Buffer.alloc((ancho * 3 + 1) * alto);
  const pintar = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= ancho || y >= alto) return;
    const o = y * (ancho * 3 + 1) + 1 + x * 3;
    px[o] = r;
    px[o + 1] = g;
    px[o + 2] = b;
  };
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const linea = x % 40 === 0 || y % 40 === 0;
      const fina = x % 8 === 0 || y % 8 === 0;
      if (linea) pintar(x, y, 240, 160, 160);
      else if (fina) pintar(x, y, 252, 222, 222);
      else pintar(x, y, 255, 250, 250);
    }
  }
  const base = alto / 2 + 30;
  const onda = (x: number) => {
    const t = x % 160;
    if (t > 20 && t < 40) return -12 * Math.sin(((t - 20) / 20) * Math.PI); // P
    if (t >= 52 && t < 56) return 10; // Q
    if (t >= 56 && t < 64) return -100 + Math.abs(t - 60) * 25; // R
    if (t >= 64 && t < 68) return 18; // S
    if (t > 90 && t < 120) return -22 * Math.sin(((t - 90) / 30) * Math.PI); // T
    return 0;
  };
  let previo = base + onda(0);
  for (let x = 1; x < ancho; x++) {
    const y = base + onda(x);
    for (let k = Math.min(previo, y); k <= Math.max(previo, y); k++) {
      pintar(x, Math.round(k), 30, 30, 30);
      pintar(x, Math.round(k) + 1, 30, 30, 30);
    }
    previo = y;
  }
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(ancho, 0);
  cabecera.writeUInt32BE(alto, 4);
  cabecera[8] = 8;
  cabecera[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloque("IHDR", cabecera),
    bloque("IDAT", deflateSync(px)),
    bloque("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- historia ----------

const haceDias = (d: number, hora = 10) => {
  const f = new Date();
  f.setDate(f.getDate() - d);
  f.setHours(hora, 0, 0, 0);
  return f;
};

try {
  const [u] = await db.select().from(usuario).where(eq(usuario.usuario, nombreUsuario));
  if (!u) throw new Error(`No existe el usuario «${nombreUsuario}».`);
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
    origen: "script:demo-paciente",
  };

  const [existe] = await db
    .select({ nhc: paciente.nhc })
    .from(paciente)
    .where(and(eq(paciente.tipoDocumento, "DNI"), eq(paciente.numeroDocumento, DOCUMENTO)));
  if (existe) {
    console.log(`El paciente de demostración ya existe (${existe.nhc}). No se crea otro.`);
    process.exit(0);
  }

  const pacienteId = await crearPaciente(ctx, {
    tipoDocumento: "DNI",
    numeroDocumento: DOCUMENTO,
    nombres: "Rosa Elena",
    apellido1: "Demostración",
    apellido2: "Ficticia",
    sexo: "F",
    fechaNac: "1968-04-12",
    telefono: "999 000 014",
    email: "rosa.demo@ejemplo.invalid",
    domicilio: "Av. Ficticia 123, Lima",
    estadoCivil: "Casada",
    instruccion: "Superior",
    ocupacion: "Docente",
    grupoSanguineo: "O",
    factorRh: "+",
    seguro: "Particular",
  });
  await db.update(paciente).set({ ficticio: true }).where(eq(paciente.id, pacienteId));

  for (const a of [
    { tipo: "ALERGIA", descripcion: "Sulfonamidas (exantema y edema facial)", severidad: "GRAVE" },
    { tipo: "ALERGIA", descripcion: "Látex (dermatitis de contacto)", severidad: "LEVE" },
    { tipo: "RIESGO", descripcion: "Anticoagulación oral: riesgo de sangrado" },
    { tipo: "PATOLOGICO", descripcion: "Hipertensión arterial desde 2015" },
    { tipo: "PATOLOGICO", descripcion: "Diabetes mellitus tipo 2 desde 2019" },
    { tipo: "QUIRURGICO", descripcion: "Histerectomía (2012)", fecha: "2012-06-01" },
    { tipo: "FAMILIAR", descripcion: "Padre con infarto de miocardio a los 60 años" },
    { tipo: "MEDICACION_HABITUAL", descripcion: "Losartán 50 mg c/24 h; metformina 850 mg c/12 h" },
    { tipo: "HABITO", descripcion: "No fuma. Actividad física 2 veces por semana" },
  ]) {
    await crearAntecedente(ctx, pacienteId, a);
  }

  const atenciones = [
    {
      dias: 180,
      tipo: "CONSULTA" as const,
      contenido: {
        motivo: "Cefalea y mareos ocasionales",
        tiempoEnfermedad: "3 semanas",
        anamnesis:
          "Refiere cefalea occipital vespertina y mareos al levantarse. Abandonó el losartán hace un mes.",
        funcionesBiologicas: "Apetito, sed, sueño, orina y deposiciones conservados.",
        signosVitales: {
          paSistolica: 158,
          paDiastolica: 96,
          fc: 82,
          fr: 16,
          temperatura: 36.6,
          saturacion: 97,
          peso: 74,
          talla: 158,
        },
        examenFisico: "Lúcida, orientada. Ruidos cardiacos rítmicos, sin soplos. Sin focalización.",
        plan: "Reiniciar losartán. Perfil lipídico y glucosa en ayunas.",
        indicaciones: "Losartán 50 mg cada 24 h. Dieta hiposódica. Control de presión en casa.",
        proximaCita: "",
      },
      dx: [
        { cie10: "I10", tipo: "R" as const },
        { cie10: "R51", tipo: "P" as const },
      ],
    },
    {
      dias: 120,
      tipo: "CONTROL" as const,
      contenido: {
        motivo: "Control de presión arterial y resultados de laboratorio",
        tiempoEnfermedad: "",
        anamnesis: "Asintomática. Adherente al tratamiento. Trae resultados de laboratorio.",
        funcionesBiologicas: "Conservadas.",
        signosVitales: { paSistolica: 132, paDiastolica: 84, fc: 76, saturacion: 98, peso: 73 },
        examenFisico: "Sin hallazgos relevantes.",
        plan: "Continuar tratamiento. Iniciar atorvastatina por LDL elevado.",
        indicaciones: "Atorvastatina 20 mg por la noche. Control en 2 meses.",
        proximaCita: "",
      },
      dx: [
        { cie10: "I10", tipo: "R" as const },
        { cie10: "E78.5", tipo: "D" as const },
      ],
    },
    {
      dias: 45,
      tipo: "CONSULTA" as const,
      contenido: {
        motivo: "Ardor al orinar",
        tiempoEnfermedad: "4 días",
        anamnesis: "Disuria y polaquiuria sin fiebre. Niega dolor lumbar.",
        funcionesBiologicas: "Orina: aumento de la frecuencia.",
        signosVitales: { paSistolica: 128, paDiastolica: 80, fc: 80, temperatura: 37.1 },
        examenFisico: "Puño-percusión lumbar negativa. Dolor leve suprapúbico.",
        plan: "Urocultivo. Tratamiento empírico evitando sulfonamidas (alergia).",
        indicaciones: "Nitrofurantoína 100 mg cada 12 h por 5 días. Abundantes líquidos.",
        proximaCita: "",
      },
      dx: [
        { cie10: "N39.0", tipo: "P" as const },
        { cie10: "E11.9", tipo: "R" as const },
      ],
    },
  ];

  const ids: string[] = [];
  for (const a of atenciones) {
    const id = await crearBorrador(ctx, pacienteId, a.tipo);
    await guardarBorrador(ctx, id, { tipo: a.tipo, ...a.contenido });
    for (const d of a.dx) await agregarDiagnostico(ctx, id, d);
    // Fecha de la atención en el pasado (solo posible mientras es borrador).
    await db
      .update(atencion)
      .set({ fechaHora: haceDias(a.dias) })
      .where(eq(atencion.id, id));
    await firmarAtencion(ctx, id);
    ids.push(id);
  }

  // Corrección de la tercera atención: añade el resultado del urocultivo.
  const tercera = atenciones[2]!;
  await corregirAtencion(ctx, ids[2]!, {
    motivo: "Se añade el resultado del urocultivo recibido después de la firma.",
    contenido: {
      tipo: tercera.tipo,
      ...tercera.contenido,
      plan: `${tercera.contenido.plan}\nUrocultivo: E. coli sensible a nitrofurantoína.`,
    },
    diagnosticos: [
      { cie10: "N39.0", tipo: "D" },
      { cie10: "E11.9", tipo: "R" },
    ],
  });

  // Borrador de hoy, pendiente de firma (aparece en «Hoy»).
  const borrador = await crearBorrador(ctx, pacienteId, "CONTROL");
  await guardarBorrador(ctx, borrador, {
    tipo: "CONTROL",
    motivo: "Control de diabetes y presión arterial",
    anamnesis: "Trae hemoglobina glicosilada. Refiere buena adherencia.",
    signosVitales: { paSistolica: 126, paDiastolica: 78, fc: 74, peso: 71.5, talla: 158 },
  });
  await agregarDiagnostico(ctx, borrador, { cie10: "E11.9", tipo: "R" });

  const adjuntos = [
    {
      atencionId: ids[1],
      categoria: "CLINICO" as const,
      nombre: "laboratorio-perfil-lipidico.pdf",
      descripcion: "Perfil lipídico y glucosa (ficticio)",
      datos: pdfTexto("Laboratorio Demo - RESULTADO FICTICIO", [
        "Paciente: Rosa Elena Demostracion Ficticia",
        "Glucosa en ayunas: 118 mg/dL (70-100)",
        "Colesterol total: 236 mg/dL (<200)",
        "LDL: 158 mg/dL (<100)",
        "HDL: 44 mg/dL (>50)",
        "Trigliceridos: 170 mg/dL (<150)",
        "",
        "Documento ficticio generado para pruebas. No es un resultado real.",
      ]),
    },
    {
      atencionId: ids[0],
      categoria: "CLINICO" as const,
      nombre: "electrocardiograma.png",
      descripcion: "Trazado de ECG (imagen ficticia)",
      datos: pngTrazado(),
    },
    {
      atencionId: ids[2],
      categoria: "CLINICO" as const,
      nombre: "urocultivo.pdf",
      descripcion: "Urocultivo (ficticio)",
      datos: pdfTexto("Laboratorio Demo - UROCULTIVO FICTICIO", [
        "Germen aislado: Escherichia coli > 100 000 UFC/mL",
        "Nitrofurantoina: sensible",
        "Ciprofloxacino: resistente",
        "Trimetoprima-sulfametoxazol: resistente",
        "",
        "Documento ficticio generado para pruebas. No es un resultado real.",
      ]),
    },
    {
      atencionId: null,
      categoria: "ADMINISTRATIVO" as const,
      nombre: "consentimiento-datos.pdf",
      descripcion: "Consentimiento de tratamiento de datos (ficticio)",
      datos: pdfTexto("Consentimiento - EJEMPLO FICTICIO", [
        "La paciente autoriza el tratamiento de sus datos personales",
        "para fines de atencion en el consultorio.",
        "",
        "Documento ficticio sin validez legal.",
      ]),
    },
  ];
  for (const a of adjuntos) await subirAdjunto(ctx, { pacienteId, ...a });

  const [p] = await db
    .select({ nhc: paciente.nhc })
    .from(paciente)
    .where(eq(paciente.id, pacienteId));
  const [n] = await db.execute<{ a: number }>(
    sql`SELECT count(*)::int AS a FROM atencion WHERE paciente_id = ${pacienteId}`,
  );
  console.log(
    `Paciente ficticio creado: ${p?.nhc} — Rosa Elena Demostración Ficticia (DNI ${DOCUMENTO}).\n` +
      `  ${n?.a} atenciones (3 firmadas, 1 con corrección, 1 borrador de hoy), ` +
      `9 antecedentes y ${adjuntos.length} adjuntos cifrados.\n` +
      `  Autor: ${u.usuario}. Ábrelo desde la búsqueda global con «rosa» o «${p?.nhc}».`,
  );
} finally {
  await db.$client.end();
}
