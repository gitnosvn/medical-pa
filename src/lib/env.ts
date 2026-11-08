import { z } from "zod";

const boolFromString = z
  .enum(["true", "false", "1", "0", ""])
  .default("false")
  .transform((v) => v === "true" || v === "1");

const placeholder = (v: string) => !v.startsWith("cambiar");

/** Esquema de configuración del servidor. Falla al arrancar si algo es inválido. */
export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url(),
  APP_LOCALE: z.string().default("es-PE"),
  APP_TIMEZONE: z.string().default("America/Lima"),
  APP_CURRENCY: z.string().length(3).default("PEN"),
  APP_DEMO_MODE: boolFromString,

  DATABASE_URL: z.string().startsWith("postgres"),

  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1),
  S3_BUCKET: z.string().min(3),
  S3_ACCESS_KEY: z.string().min(3),
  S3_SECRET_KEY: z.string().min(8),
  S3_FORCE_PATH_STYLE: boolFromString,

  SESSION_SECRET: z.string().min(32),
  DATA_ENCRYPTION_KEY: z.string().min(1),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).default(15),
  SESSION_MAX_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  MFA_DISPOSITIVO_DIAS: z.coerce.number().int().min(0).max(730).default(365),

  ADJUNTO_MAX_MB: z.coerce.number().int().min(1).max(100).default(20),
  ADJUNTO_ENLACE_SEGUNDOS: z.coerce.number().int().min(10).max(900).default(120),

  RETENTION_YEARS: z.coerce
    .number()
    .int()
    .min(20, "La retención mínima configurable es de 20 años")
    .default(20),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Valida variables. En producción, además, rechaza los marcadores "cambiar-*"
 * de .env.example y exige una clave de cifrado de 32 bytes.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const env = envSchema.parse(source);
  if (env.NODE_ENV === "production") {
    const secrets = {
      SESSION_SECRET: env.SESSION_SECRET,
      DATA_ENCRYPTION_KEY: env.DATA_ENCRYPTION_KEY,
      S3_SECRET_KEY: env.S3_SECRET_KEY,
    };
    for (const [k, v] of Object.entries(secrets)) {
      if (!placeholder(v)) throw new Error(`${k} conserva el valor de ejemplo`);
    }
    if (Buffer.from(env.DATA_ENCRYPTION_KEY, "base64").length !== 32) {
      throw new Error("DATA_ENCRYPTION_KEY debe ser base64 de 32 bytes");
    }
  }
  return env;
}

let cached: Env | undefined;

/** Configuración validada (perezosa, para no fallar durante `next build`). */
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
