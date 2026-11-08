/**
 * Copia automática diaria a la hora COPIAS_HORA (America/Lima, HH:MM).
 * Corre como servicio "copias" en Docker Compose. Si COPIAS_HORA está vacía,
 * queda inactivo (las copias se lanzan a mano con `npm run copias:ahora`).
 */
import { spawnSync } from "node:child_process";
import { msHastaProxima } from "../../src/server/copias/comun";

const hora = process.env.COPIAS_HORA ?? "";
const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hora);

if (!m) {
  console.log("COPIAS_HORA vacía o no válida: programador inactivo.");
  setInterval(() => {}, 1 << 30);
} else {
  const [h, min] = [Number(m[1]), Number(m[2])];
  const ciclo = () => {
    const espera = msHastaProxima(h, min);
    console.log(
      `Próxima copia en ${Math.round(espera / 60000)} min (a las ${hora}, hora de Lima).`,
    );
    setTimeout(() => {
      const r = spawnSync("npx", ["tsx", "scripts/copias/respaldar.ts"], { stdio: "inherit" });
      if (r.status !== 0)
        console.error("La copia programada falló; quedó registrada en la auditoría.");
      ciclo();
    }, espera);
  };
  ciclo();
}
