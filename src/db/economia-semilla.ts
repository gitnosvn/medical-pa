import type { Db } from "./client";
import { acto, aseguradora, tarifa } from "./schema";

/** Actos, tarifas (en céntimos) y aseguradoras FICTICIAS para demostración y pruebas. */
export const ACTOS_PRUEBA = [
  { codigo: "CONS", nombre: "Consulta médica", importe: 8000 },
  { codigo: "CTRL", nombre: "Control", importe: 5000 },
  { codigo: "CERT", nombre: "Certificado médico", importe: 3000 },
  { codigo: "CUR", nombre: "Curación", importe: 4000 },
  { codigo: "PROC", nombre: "Procedimiento menor", importe: 15000 },
];

export async function sembrarEconomia(db: Db): Promise<void> {
  const actos = await db
    .insert(acto)
    .values(ACTOS_PRUEBA.map(({ codigo, nombre }) => ({ codigo, nombre })))
    .onConflictDoNothing()
    .returning({ id: acto.id, codigo: acto.codigo });
  if (!actos.length) return; // ya sembrado
  const aseg = await db
    .insert(aseguradora)
    .values([
      { nombre: "Aseguradora Ficticia Uno", ruc: "20999999991", ficticio: true },
      { nombre: "Convenio Demostración Dos", ficticio: true },
    ])
    .onConflictDoNothing()
    .returning({ id: aseguradora.id });
  const porCodigo = new Map(actos.map((a) => [a.codigo, a.id]));
  const desde = "2026-01-01";
  await db.insert(tarifa).values([
    ...ACTOS_PRUEBA.map((a) => ({
      actoId: porCodigo.get(a.codigo)!,
      importe: a.importe,
      vigenteDesde: desde,
    })),
    ...(aseg[0]
      ? [
          {
            actoId: porCodigo.get("CONS")!,
            aseguradoraId: aseg[0].id,
            importe: 6000,
            vigenteDesde: desde,
          },
          {
            actoId: porCodigo.get("CTRL")!,
            aseguradoraId: aseg[0].id,
            importe: 4000,
            vigenteDesde: desde,
          },
        ]
      : []),
  ]);
}
