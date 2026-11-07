import { createDb } from "../src/db/client";
import { sembrar } from "../src/db/semilla";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL no definida");
if (process.env.NODE_ENV === "production" && process.env.APP_DEMO_MODE !== "true") {
  throw new Error("La semilla ficticia solo se ejecuta en modo demostración.");
}
const database = createDb(url, { max: 1 });
try {
  const r = await sembrar(database);
  console.log(`Semilla ficticia aplicada: ${r.pacientes} pacientes ficticios.`);
} finally {
  await database.$client.end();
}
