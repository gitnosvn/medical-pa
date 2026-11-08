import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

/** Cliente del almacén compatible con S3 (Garage). Los objetos llegan ya cifrados. */
let cliente: S3Client | undefined;

function s3(): S3Client {
  cliente ??= new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION ?? "garage",
    forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? "true") === "true",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY ?? "",
      secretAccessKey: process.env.S3_SECRET_KEY ?? "",
    },
  });
  return cliente;
}

export const bucket = () => process.env.S3_BUCKET ?? "adjuntos";

/** Las claves llevan un UUID aleatorio por adjunto: no se reutilizan ni sobrescriben. */
export async function guardarObjeto(clave: string, datos: Buffer): Promise<void> {
  await s3().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: clave,
      Body: datos,
      ContentType: "application/octet-stream",
    }),
  );
}

export async function leerObjeto(clave: string): Promise<Buffer> {
  const r = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: clave }));
  if (!r.Body) throw new Error(`Objeto vacío: ${clave}`);
  return Buffer.from(await r.Body.transformToByteArray());
}

export async function existeObjeto(clave: string): Promise<boolean> {
  try {
    await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: clave }));
    return true;
  } catch {
    return false;
  }
}

export async function* listarObjetos(
  prefijo = "",
): AsyncGenerator<{ clave: string; tamano: number }> {
  let token: string | undefined;
  do {
    const r = await s3().send(
      new ListObjectsV2Command({ Bucket: bucket(), Prefix: prefijo, ContinuationToken: token }),
    );
    for (const o of r.Contents ?? []) if (o.Key) yield { clave: o.Key, tamano: o.Size ?? 0 };
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
}
