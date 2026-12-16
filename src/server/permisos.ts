/**
 * Autorización por roles, aplicada en el servidor. La interfaz solo oculta lo
 * que el servidor ya prohíbe; nunca es la única barrera.
 */
export type Rol = "PROFESIONAL" | "ASISTENTE" | "ADMIN";

export const PERMISOS = [
  "paciente.leer", // identidad, contacto, responsables
  "paciente.editar",
  "alertas.leer", // alergias y riesgos (seguridad del paciente)
  "alertas.escribir", // registrar alergias y riesgos (también en admisión)
  "clinico.leer", // antecedentes completos, atenciones, diagnósticos, adjuntos clínicos
  "clinico.escribir", // crear/editar borradores, antecedentes
  "atencion.firmar", // firmar y corregir (requiere colegiatura)
  "adjunto.subir",
  "adjunto.retirar",
  "paciente.exportar",
  "auditoria.leer",
  "usuarios.gestionar",
  "config.gestionar",
  "incidentes.gestionar",
  // Fase 2
  "agenda.leer", // citas y lista de espera (sin datos clínicos)
  "agenda.gestionar", // crear, mover, cancelar citas; lista de espera
  "receta.emitir", // recetas (requiere colegiatura)
  "estudio.solicitar",
  "estudio.resultado", // registrar el resultado de un estudio
  "documento.emitir", // documentos clínicos y consentimientos
  "documento.administrativo", // justificante de asistencia (sin datos clínicos)
  "consentimiento.registrar", // registrar la firma (carga del escaneado)
  "medicamentos.gestionar",
  "plantillas.gestionar",
  // Fase 3
  "caja.leer", // cobros, pagos, saldos y presupuestos (datos económicos, no clínicos)
  "caja.cobrar", // crear cobros y presupuestos, registrar pagos y comprobantes
  "caja.anular", // anular cobros, pagos y comprobantes (con motivo)
  "tarifas.gestionar", // actos, tarifas y aseguradoras
  "reportes.leer", // reportes económicos
] as const;

export type Permiso = (typeof PERMISOS)[number];

const POR_ROL: Record<Rol, Permiso[]> = {
  PROFESIONAL: [
    "paciente.leer",
    "paciente.editar",
    "alertas.leer",
    "alertas.escribir",
    "clinico.leer",
    "clinico.escribir",
    "atencion.firmar",
    "adjunto.subir",
    "adjunto.retirar",
    "paciente.exportar",
    "agenda.leer",
    "agenda.gestionar",
    "receta.emitir",
    "estudio.solicitar",
    "estudio.resultado",
    "documento.emitir",
    "documento.administrativo",
    "consentimiento.registrar",
    "medicamentos.gestionar",
    "plantillas.gestionar",
    "caja.leer",
    "caja.cobrar",
    "caja.anular",
    "tarifas.gestionar",
    "reportes.leer",
  ],
  ASISTENTE: [
    "paciente.leer",
    "paciente.editar",
    "alertas.leer",
    "alertas.escribir",
    "adjunto.subir",
    "agenda.leer",
    "agenda.gestionar",
    "documento.administrativo",
    "consentimiento.registrar",
    "caja.leer",
    "caja.cobrar",
  ],
  ADMIN: [
    "auditoria.leer",
    "usuarios.gestionar",
    "config.gestionar",
    "incidentes.gestionar",
    "medicamentos.gestionar",
    "tarifas.gestionar",
  ],
};

export interface OpcionesPermisos {
  /** configuracion.asistente_ve_clinico: lectura clínica para el Asistente. */
  asistenteVeClinico?: boolean;
}

export function permisosDe(roles: readonly Rol[], opciones: OpcionesPermisos = {}): Set<Permiso> {
  const p = new Set<Permiso>();
  for (const r of roles) for (const x of POR_ROL[r]) p.add(x);
  if (opciones.asistenteVeClinico && roles.includes("ASISTENTE")) p.add("clinico.leer");
  return p;
}

export const ETIQUETA_ROL: Record<Rol, string> = {
  PROFESIONAL: "Profesional",
  ASISTENTE: "Asistente",
  ADMIN: "Administrador",
};
