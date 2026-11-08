import { createDb } from "../src/db/client";
import { sembrar } from "../src/db/semilla";

const url = process.env.DATABASE_URL_ADMIN;
if (!url) throw new Error("DATABASE_URL_ADMIN no definida");
if (process.env.APP_DEMO_MODE !== "true") {
  throw new Error("La semilla ficticia solo se ejecuta con APP_DEMO_MODE=true.");
}
const database = createDb(url, { max: 1 });
try {
  const r = await sembrar(database);
  console.log(
    `Semilla ficticia aplicada: ${r.pacientes} pacientes ficticios, ${r.cie10} códigos CIE-10 de prueba.`,
  );
} finally {
  await database.$client.end();
}
