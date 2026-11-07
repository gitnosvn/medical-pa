import type { Metadata } from "next";
import { Boton } from "@/components/ui/boton";
import { AvisoClinico, EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui/basicos";
import { Campo } from "@/components/ui/campo";
import { CargaArchivo } from "@/components/ui/carga-archivo";
import { TablaResponsive, type Columna } from "@/components/ui/tabla-responsive";
import { edadTexto, fechaCorta, soles } from "@/lib/formato";

export const metadata: Metadata = { title: "Sistema de diseño" };

/** Filas de demostración, inventadas y no persistidas. */
interface FilaDemo {
  nhc: string;
  nombre: string;
  documento: string;
  nacimiento: string;
  saldo: number;
  estado: "Al día" | "Pendiente";
}

const FILAS: FilaDemo[] = [
  {
    nhc: "HC-00001",
    nombre: "María José Huamán Quispe",
    documento: "DNI 99000001",
    nacimiento: "1985-03-14",
    saldo: 0,
    estado: "Al día",
  },
  {
    nhc: "HC-00002",
    nombre: "José Luis Ñañez Ríos",
    documento: "DNI 99000002",
    nacimiento: "1972-11-02",
    saldo: 15000,
    estado: "Pendiente",
  },
  {
    nhc: "HC-00007",
    nombre: "Lucía Chávez Torres",
    documento: "DNI 99000007",
    nacimiento: "2021-12-01",
    saldo: 4550,
    estado: "Pendiente",
  },
];

const COLUMNAS: Columna<FilaDemo>[] = [
  { clave: "nombre", titulo: "Paciente", celda: (f) => f.nombre, principal: true },
  { clave: "nhc", titulo: "N.º historia", celda: (f) => f.nhc },
  { clave: "doc", titulo: "Documento", celda: (f) => f.documento },
  {
    clave: "edad",
    titulo: "Edad",
    celda: (f) => `${edadTexto(f.nacimiento)} (${fechaCorta(f.nacimiento)})`,
  },
  { clave: "saldo", titulo: "Saldo", celda: (f) => soles(f.saldo), alinear: "der" },
  {
    clave: "estado",
    titulo: "Estado",
    celda: (f) => <Insignia tono={f.estado === "Al día" ? "exito" : "aviso"}>{f.estado}</Insignia>,
  },
];

export default function SistemaDisenoPage() {
  return (
    <>
      <EncabezadoPagina
        titulo="Sistema de diseño"
        descripcion="Componentes base. Todos los datos de esta página son ficticios."
      />
      <div className="flex flex-col gap-4">
        <AvisoClinico titulo="Alergias">
          Penicilina (ejemplo ficticio). Este aviso permanece visible en la ficha y la atención.
        </AvisoClinico>

        <Tarjeta titulo="Botones">
          <div className="flex flex-wrap gap-2">
            <Boton>Guardar</Boton>
            <Boton variante="secundario">Cancelar</Boton>
            <Boton variante="fantasma">Ver más</Boton>
            <Boton variante="peligro">Anular</Boton>
            <Boton disabled>Deshabilitado</Boton>
          </div>
        </Tarjeta>

        <Tarjeta titulo="Formulario">
          <form
            className="grid grid-cols-1 gap-4 md:grid-cols-2"
            aria-label="Formulario de ejemplo"
          >
            <Campo etiqueta="Nombres" name="nombres" autoComplete="off" required />
            <Campo
              etiqueta="N.º de documento (DNI)"
              tipo="documento"
              name="documento"
              ayuda="8 dígitos. Si falta, se asigna uno provisional."
            />
            <Campo etiqueta="Teléfono" tipo="telefono" name="telefono" />
            <Campo etiqueta="Correo" tipo="email" name="email" />
            <Campo etiqueta="Importe (S/)" tipo="importe" name="importe" />
            <Campo etiqueta="Fecha de nacimiento" tipo="fecha" name="fecha" />
            <Campo
              etiqueta="Campo con error"
              name="error"
              error="Este campo es obligatorio"
              className="md:col-span-2"
            />
            <div className="md:col-span-2">
              <CargaArchivo etiqueta="Adjuntar estudio" />
            </div>
          </form>
        </Tarjeta>

        <section aria-labelledby="titulo-tabla">
          <h2 id="titulo-tabla" className="mb-2 text-lg font-semibold">
            Tabla que se convierte en tarjetas
          </h2>
          <TablaResponsive
            titulo="Pacientes de ejemplo"
            filas={FILAS}
            columnas={COLUMNAS}
            claveFila={(f) => f.nhc}
            accion={(f) => (
              <Boton variante="secundario" aria-label={`Abrir ${f.nombre}`}>
                Abrir
              </Boton>
            )}
          />
        </section>
      </div>
    </>
  );
}
