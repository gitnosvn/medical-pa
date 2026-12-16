/**
 * Crea un usuario con contraseña temporal y segundo factor TOTP.
 * Uso (dentro de Docker):
 *   docker compose run --rm init npx tsx scripts/usuario-crear.ts \
 *     --usuario dra.demo --nombre "Dra. Demo Ficticia" --roles PROFESIONAL,ADMIN --colegiatura 000000
 * Las credenciales se muestran UNA vez en la terminal; no se guardan en ningún archivo.
 */
import QRCode from "qrcode";
import { createDb } from "../src/db/client";
import { crearUsuarioBase } from "../src/server/datos/administracion";

const args = process.argv.slice(2);
const valor = (k: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const usuario = valor("usuario");
const nombre = valor("nombre");
const roles = valor("roles")
  ?.split(",")
  .map((r) => r.trim().toUpperCase());
if (!usuario || !nombre || !roles?.length) {
  console.error(
    "Uso: usuario-crear --usuario <u> --nombre <n> --roles PROFESIONAL,ADMIN [--colegiatura <c>] [--rne <r>] [--colegio CMP] [--especialidad <e>]",
  );
  process.exit(2);
}
const url = process.env.DATABASE_URL_ADMIN;
if (!url) throw new Error("DATABASE_URL_ADMIN no definida");
const db = createDb(url, { max: 1 });
try {
  const c = await crearUsuarioBase(db, {
    usuario,
    nombre,
    roles,
    colegiatura: valor("colegiatura") ?? "",
    colegio: valor("colegio") ?? "CMP",
    rne: valor("rne") ?? "",
    especialidad: valor("especialidad") ?? "",
    email: "",
  });
  console.log(`\nUsuario creado: ${c.usuario}`);
  console.log(`Contraseña temporal (se pedirá cambiarla al entrar): ${c.passwordTemporal}`);
  console.log("\nEscanea este código con tu app de autenticación (o introduce el secreto):");
  console.log(await QRCode.toString(c.uriTotp, { type: "terminal", small: true }));
  console.log(`Secreto TOTP: ${c.secretoTotp}\n`);
} finally {
  await db.$client.end();
}
