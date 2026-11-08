/**
 * Recuperación de acceso desde la terminal del servidor (cuando ningún
 * administrador puede entrar). Desbloquea la cuenta, asigna una contraseña
 * temporal (se pedirá cambiarla al entrar), cierra sus sesiones y revoca sus
 * dispositivos de confianza (pedirán de nuevo el código TOTP).
 * Por defecto conserva el TOTP; con --nuevo-totp genera uno nuevo.
 *
 * Uso:
 *   npm run usuario:restablecer -- --usuario <u> [--nuevo-totp]
 * La contraseña se muestra UNA vez y no se guarda en ningún archivo.
 */
import { eq, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { createDb } from "../src/db/client";
import { sesion, usuario } from "../src/db/schema";
import { revocarDispositivos } from "../src/server/auth/dispositivo";
import { generarPasswordTemporal, hashPassword } from "../src/server/auth/password";
import { cifrarSecretoTotp, generarSecretoTotp, uriTotp } from "../src/server/auth/totp";
import { auditar } from "../src/server/contexto";

const args = process.argv.slice(2);
const i = args.indexOf("--usuario");
const nombre = i >= 0 ? args[i + 1] : undefined;
const nuevoTotp = args.includes("--nuevo-totp");
if (!nombre) {
  console.error("Uso: usuario-restablecer --usuario <u> [--nuevo-totp]");
  process.exit(2);
}
const url = process.env.DATABASE_URL_ADMIN;
if (!url) throw new Error("DATABASE_URL_ADMIN no definida");
const db = createDb(url, { max: 1 });
try {
  const [u] = await db.select().from(usuario).where(eq(usuario.usuario, nombre));
  if (!u) throw new Error(`No existe el usuario «${nombre}».`);
  const passwordTemporal = generarPasswordTemporal();
  const secreto = nuevoTotp ? generarSecretoTotp() : null;
  await db
    .update(usuario)
    .set({
      passwordHash: await hashPassword(passwordTemporal),
      debeCambiarPassword: true,
      intentosFallidos: 0,
      bloqueadoHasta: null,
      activo: true,
      ...(secreto
        ? { totpSecretoCifrado: cifrarSecretoTotp(u.id, secreto), totpUltimoEpoch: null }
        : {}),
      actualizadoEn: sql`now()`,
    })
    .where(eq(usuario.id, u.id));
  await db.delete(sesion).where(eq(sesion.usuarioId, u.id));
  await revocarDispositivos(db, u.id, "restablecer_acceso_cli", "terminal");
  await auditar(db, null, "terminal", {
    accion: "USUARIO_RESTABLECER",
    entidad: "usuario",
    entidadId: u.id,
    detalle: { via: "cli", nuevoTotp, desbloqueo: true },
  });
  console.log(
    `\nAcceso restablecido: ${u.usuario} (desbloqueado, sesiones cerradas, dispositivos revocados).`,
  );
  console.log(`Contraseña temporal (se pedirá cambiarla al entrar): ${passwordTemporal}`);
  if (secreto) {
    console.log("\nNuevo TOTP. Escanea el código o introduce el secreto:");
    console.log(
      await QRCode.toString(uriTotp(u.usuario, secreto), { type: "terminal", small: true }),
    );
    console.log(`Secreto TOTP: ${secreto}\n`);
  } else {
    console.log("El TOTP no cambia: sigue usando el mismo código de 6 dígitos.\n");
  }
} finally {
  await db.$client.end();
}
