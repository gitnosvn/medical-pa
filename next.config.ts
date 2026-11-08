import type { NextConfig } from "next";

/**
 * Cabeceras de seguridad estáticas. La CSP con nonce se genera por petición
 * en src/proxy.ts. Aquí van las cabeceras que no dependen de la petición.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    // La cámara se habilita para el propio origen (carga de adjuntos desde el dispositivo).
    value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  // Solo en `next dev`: permite abrir el servidor de desarrollo por un túnel de Cloudflare.
  allowedDevOrigins: ["*.trycloudflare.com", "192.168.18.128"],
  // Imagen Docker: salida autónoma. Local/e2e: `next start` normal.
  output: process.env.BUILD_STANDALONE === "1" ? "standalone" : undefined,
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: true,
  serverExternalPackages: ["postgres", "pdfmake", "nodemailer"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // Ninguna respuesta dinámica debe quedar en cachés compartidas o públicas.
        source: "/((?!_next/static|favicon.ico|icon.svg).*)",
        headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }],
      },
    ];
  },
};

export default nextConfig;
