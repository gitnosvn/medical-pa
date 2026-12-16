import {
  PanelCitas,
  PanelCuenta,
  PanelDocumentos,
  PanelEstudios,
  PanelRecetas,
} from "@/components/clinico/paneles";

export function PestanaCitas({ pacienteId }: { pacienteId: string }) {
  return <PanelCitas pacienteId={pacienteId} />;
}

export function PestanaRecetas({ pacienteId }: { pacienteId: string }) {
  return <PanelRecetas pacienteId={pacienteId} />;
}

export function PestanaEstudios({ pacienteId }: { pacienteId: string }) {
  return <PanelEstudios pacienteId={pacienteId} />;
}

export function PestanaDocumentos({ pacienteId, menor }: { pacienteId: string; menor: boolean }) {
  return <PanelDocumentos pacienteId={pacienteId} menor={menor} />;
}

export function PestanaCuenta({ pacienteId }: { pacienteId: string }) {
  return <PanelCuenta pacienteId={pacienteId} />;
}
