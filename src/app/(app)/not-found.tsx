import { EnlaceBoton } from "@/components/ui/boton";

export default function NoEncontrado() {
  return (
    <div className="mx-auto max-w-lg py-10 text-center">
      <h1 className="mb-2 text-2xl font-semibold">No encontrado</h1>
      <p className="mb-6 text-texto-suave">El registro no existe o ya no está disponible.</p>
      <EnlaceBoton href="/pacientes">Ir a Pacientes</EnlaceBoton>
    </div>
  );
}
