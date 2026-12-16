# Sistema clínico

Aplicación web **privada y no comercial** para la historia clínica informatizada de un consultorio en Perú (un profesional y, como máximo, una persona asistente).

> **Avisos**
>
> - Es una **historia clínica informatizada**. **No** es una historia clínica electrónica acreditada ante el RENHICE. Ver [docs/pendientes-legales.md](docs/pendientes-legales.md).
> - Por ahora solo hay **datos ficticios**. No se cargarán datos reales de pacientes sin autorización expresa.
> - La aplicación **no debe exponerse a internet público**. El único acceso previsto es por Tailscale.

Referencia funcional: `../analisis-clinic.md` (secciones 3, 4, 6.3, 7, 8 y 9). No se usa ni se copia nada del programa original.

## Requisitos

| Herramienta    | Versión               |
| -------------- | --------------------- |
| Node.js        | 24 LTS (≥ 24.11)      |
| Docker Engine  | ≥ 27, con Compose ≥ 2.30 |
| Git            | cualquiera reciente   |

## Arranque desde cero (un comando)

```bash
npm ci
npm run dev:up
```

`dev:up` hace lo siguiente:

1. Crea `.env` desde `.env.example` con secretos aleatorios, solo si `.env` no existe.
2. Construye las imágenes y levanta `db` (PostgreSQL), `almacen` (Garage, compatible con S3), `init`, `app` y `caddy`.
3. `init` prepara el bucket, aplica las migraciones, crea la base de pruebas y carga la semilla **ficticia** si `APP_DEMO_MODE=true`.
4. Espera a que la app esté sana y muestra la URL: <https://localhost:8443>. Usa un certificado de la CA interna de Caddy, que debes aceptar en el navegador.

**Primer acceso:** crea tu usuario con `npm run usuario:crear` (ver [docs/operacion.md](docs/operacion.md)), escanea el QR con una app de autenticación y entra en <https://localhost:8443>. La semilla de demostración no crea usuarios.

Otros comandos:

| Comando             | Uso                                                       |
| ------------------- | --------------------------------------------------------- |
| `npm run dev`       | Servidor de desarrollo de Next.js (requiere `db` en marcha) |
| `npm run dev:down`  | Detiene los servicios (conserva datos)                     |
| `npm run dev:reset` | **Borra los volúmenes** y vuelve a arrancar desde cero     |
| `npm run ci`        | CI local completo (tipos, lint, formato, unitarias, integración, compilación, e2e) |
| `npm run ci -- --sin-bd` | CI sin pruebas de integración (cuando Docker no está disponible) |
| `npm test`          | Pruebas unitarias (Vitest)                                 |
| `npm run test:int`  | Pruebas de integración contra PostgreSQL (`*_test`)        |
| `npm run test:e2e`  | Playwright en iPhone, iPad vertical, iPad horizontal y computadora |
| `npm run db:generate` | Genera una migración SQL nueva a partir de `src/db/schema.ts` |
| `npm run db:migrate`  | Aplica las migraciones pendientes (con `DATABASE_URL_ADMIN`) |
| `npm run usuario:crear -- --usuario … --nombre … --roles PROFESIONAL,ADMIN --colegiatura …` | Crea un usuario (contraseña temporal + QR TOTP, mostrados una vez) |
| `npm run usuario:restablecer -- --usuario … [--nuevo-totp]` | Recuperación desde la terminal: desbloquea, asigna contraseña temporal y cierra sesiones (conserva el TOTP salvo `--nuevo-totp`) |
| `npm run demo:paciente -- --usuario …` | Crea un paciente ficticio con historia completa (atenciones firmadas, corrección, borrador y adjuntos cifrados). Solo con `APP_DEMO_MODE=true` |
| `npm run demo:agenda -- --usuario …` | Datos ficticios de la Fase 2: citas de hoy y próximos días, lista de espera, receta, estudio y justificante. Solo con `APP_DEMO_MODE=true` |
| `npm run cie10:importar -- archivo.csv --fuente "…" [--aplicar]` | Importa el catálogo CIE-10 (sin `--aplicar`: solo valida e informa) |
| `npm run medicamentos:importar -- archivo.csv --fuente "…" [--aplicar]` | Importa medicamentos al catálogo propio (sin `--aplicar`: solo valida) |
| `npm run recordatorios:procesar` | Envía una vez los recordatorios vencidos (en Docker lo hace el servicio `tareas` cada 5 min) |
| `npm run copias:ahora` | Copia de seguridad cifrada inmediata (restic) |
| `npm run copias:verificar` | Copia + restauración en una base aparte y verificación completa |
| `npm run copias:listar` | Instantáneas disponibles |

La primera vez que ejecutes las pruebas end-to-end, instala los navegadores con `npx playwright install chromium webkit`.

## Pila

Next.js 16 (App Router) · React 19 · TypeScript 6 (estricto) · PostgreSQL 18 (texto completo en español, `unaccent`, `pg_trgm`) · Drizzle ORM y migraciones SQL versionadas · Garage (S3) · Caddy · Tailscale · Restic · Vitest · Playwright. Es un **monolito**: una sola aplicación, sin microservicios. Las versiones exactas y sus motivos están en [docs/decisiones.md](docs/decisiones.md).

## Estructura

```
src/
  app/            Rutas (App Router). (app)/ = áreas con el shell: hoy, agenda, pacientes, caja, ajustes
  components/     ui/ (sistema de diseño) y shell/ (navegación, búsqueda global, atajos)
  db/             Esquema Drizzle, cliente, migrador, búsqueda, semilla ficticia
  lib/            Configuración (env), formatos es-PE/PEN/Lima, texto
  proxy.ts        CSP con nonce por petición
migrations/       SQL versionado (nunca se edita una migración ya aplicada)
scripts/          dev-up, ci, generar-env, migrate, seed, init-almacen
tests/            unit/ · integration/ · e2e/
infra/            caddy/Caddyfile · garage/garage.toml
docs/             decisiones, pendientes legales, operación, prueba manual en Safari
```

## Responsive: criterio de terminación

Ninguna función se da por terminada si no funciona en estos cuatro anchos:

| Perfil Playwright | Ancho   | Motor    |
| ----------------- | ------- | -------- |
| `iphone`          | 375 px  | WebKit   |
| `ipad-vertical`   | 768 px  | WebKit   |
| `ipad-horizontal` | 1024 px | WebKit   |
| `computadora`     | 1280 px | Chromium |

En cada ruta se comprueban automáticamente estos puntos: que no haya `scrollWidth` mayor que el ancho de la ventana, que los controles midan al menos 44 × 44 px y que no haya infracciones de WCAG 2.2 AA (axe). La prueba en dispositivos reales sigue [docs/prueba-manual-safari.md](docs/prueba-manual-safari.md).

## Atajos de teclado (computadora)

| Teclas                  | Acción                  |
| ----------------------- | ----------------------- |
| `Ctrl/⌘ + K` o `/`      | Búsqueda global         |
| `g` y luego `h`/`a`/`p`/`c`/`s` | Ir a Hoy / Agenda / Pacientes / Caja / Ajustes |
| `?`                     | Ayuda de atajos         |

## Estado por fases

| Fase | Contenido                                               | Estado        |
| ---- | ------------------------------------------------------- | ------------- |
| 0    | Base del proyecto, Docker, CI local, sistema de diseño   | Completada (2026-11-07, commit e52fec7) |
| 1    | Acceso seguro, roles, auditoría, núcleo clínico, búsqueda, copias | Completada (2026-11-08, commit aea2d1b); pendiente la prueba en Safari real |
| 2    | Hoy, agenda, lista de espera, recordatorios, recetas, medicamentos, estudios, documentos, consentimientos, impresión | Completada (2026-11-08, commit 8fe910b); pendiente la prueba en Safari real |
| 3    | Caja, cobros con líneas, pagos, comprobantes externos, presupuestos, saldos, aseguradoras, tarifas, reportes | Implementada (2026-11-08), pendiente de confirmación y de la prueba en Safari real |
| 4    | Cirugía, importador, guías de despliegue y operación     | Pendiente     |

## Secretos

- `.env` nunca entra en el repositorio. Está en `.gitignore` y `.dockerignore`.
- `.env.example` solo contiene marcadores `cambiar-*`. En producción, la app se niega a arrancar si encuentra alguno.
- Las claves se guardan fuera del código **y fuera de los respaldos**. Ver la Fase 1 (Restic).
