import { NextResponse, type NextRequest } from "next/server";

/**
 * Content-Security-Policy con nonce por petición (scripts) y cabeceras
 * dependientes de la petición. Las demás cabeceras están en next.config.ts.
 */
export function construirCsp(nonce: string, dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Estilos: 'unsafe-inline' para atributos style de React/Next (riesgo bajo; ver docs/decisiones.md).
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join("; ");
}

/** Rutas accesibles sin sesión. */
const PUBLICAS = ["/login", "/login/codigo"];

export function proxy(request: NextRequest) {
  // Filtro rápido: sin cookie de sesión no se entra a la app. La validación
  // real (firma, inactividad, permisos) la hace el servidor en cada página.
  const { pathname } = request.nextUrl;
  const tieneCookie = request.cookies.has("__Host-sesion") || request.cookies.has("sesion");
  const pendiente = request.cookies.has("__Host-sesion-mfa") || request.cookies.has("sesion-mfa");
  const publica = PUBLICAS.includes(pathname);
  const cuenta = pathname.startsWith("/cuenta/");
  if (!publica && !tieneCookie && !(cuenta && pendiente)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = construirCsp(nonce, process.env.NODE_ENV === "development");
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|icon.svg).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
