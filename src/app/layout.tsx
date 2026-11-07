import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Consultorio", template: "%s · Consultorio" },
  description: "Historia clínica informatizada del consultorio (uso privado).",
  robots: { index: false, follow: false },
  formatDetection: { telephone: false, email: false, address: false },
  appleWebApp: { capable: true, title: "Consultorio", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // habilita env(safe-area-inset-*) en iPhone
  interactiveWidget: "resizes-content", // el teclado virtual redimensiona el contenido
  themeColor: "#0b5f73",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-PE">
      <body>{children}</body>
    </html>
  );
}
