# Registro de decisiones

Cada entrada indica su contexto, la decisión tomada y sus consecuencias. Las opciones configurables señalan dónde se cambian.

---

## DEC-001 · Monolito Next.js con TypeScript estricto

- **Decisión:** una sola aplicación Next.js (App Router) con API y vistas, y PostgreSQL como única base de datos. Sin microservicios ni colas externas.
- **Por qué:** un consultorio con 1 o 2 usuarios. La simplicidad reduce la superficie de ataque y el coste de operación.
- **Consecuencia:** las tareas periódicas (recordatorios, copias) se ejecutan como contenedores o comandos programados, no como servicios aparte.

## DEC-002 · Versiones de dependencias (verificadas el 2026-11-07)

Criterio: versión estable con soporte, fijada de forma exacta (`save-exact`). Si la versión más reciente tiene menos de unas 2 semanas, se usa el último parche anterior de la misma línea.

| Paquete | Versión | Nota |
| --- | --- | --- |
| Node.js | 24 LTS | Línea LTS activa |
| next / eslint-config-next | 16.4.5 | Último parche de la 16.4 |
| react / react-dom | 19.3.1 | |
| typescript | **6.0.3** | No se usa la 7.0 porque typescript-eslint 8.72 exige `<6.1` |
| drizzle-orm / drizzle-kit | 0.45.4 / 0.31.11 | |
| postgres (driver) | **3.4.9** | La 4.x salió el 2026-10-29; se evalúa más adelante |
| zod | 4.6.7 | |
| tailwindcss / @tailwindcss/postcss | 4.3.3 | 4.3.4 y 4.3.5 tienen menos de una semana |
| vitest | 5.0.5 | 5.1.0 tiene 5 días |
| @playwright/test / playwright-core | 1.64.1 | 1.65 tiene 2 días. `playwright-core` va forzado con `overrides` para que @axe-core/playwright use la misma versión |
| eslint | 10.13.0 | |
| prettier | 3.9.10 | |

`overrides` de seguridad, que solo afectan a herramientas de desarrollo:

- `minimatch` 11.0.5: corrige una denegación de servicio por expresiones regulares (ReDoS) en eslint y typescript-eslint.
- `esbuild` 0.25.12 dentro de `@esbuild-kit/core-utils`, dependencia de drizzle-kit: corrige el CORS abierto del servidor de desarrollo de esbuild, que este proyecto no usa.

Resultado: `npm audit` informa 0 vulnerabilidades.

## DEC-003 · Imágenes Docker con versión exacta

| Servicio | Imagen |
| --- | --- |
| app / init | `node:24.22.2-alpine3.24` |
| db | `postgres:18.6-alpine3.24` |
| almacen | `dxflrs/garage:v2.4.1` |
| caddy | `caddy:2.11.9-alpine` |
| copias (Fase 1) | `restic/restic:0.19.1` |

Para las imágenes base se toma el **último parche** de una línea con soporte, aunque sea reciente, porque esos parches suelen ser de seguridad. Pendiente: fijar también los *digests* (`@sha256:`) cuando se prepare el despliegue (Fase 4).

## DEC-004 · Garage en lugar de MinIO como almacén S3

- **Contexto:** `minio/minio` ya no publica imágenes en Docker Hub (verificado el 2026-11-07). La edición comunitaria pasó a distribuirse solo como código fuente.
- **Decisión:** Garage v2.4.1 (AGPL-3.0, autoalojado, un solo nodo, `replication_factor = 1`). Se inicializa con `scripts/init-almacen.ts` mediante su API de administración v2, de forma idempotente.
- **Consecuencias:**
  - Garage **no cifra en reposo**. En la Fase 1 se cifran los adjuntos con SSE-C o en la aplicación, además de exigir disco cifrado en el servidor.
  - Las claves S3 de Garage tienen formato fijo: `GK` + 24 hex como identificador y 64 hex como secreto. `npm run env:init` las genera.
  - La app usa el protocolo S3 estándar, así que se puede cambiar de proveedor sin tocar el código.

## DEC-005 · Migraciones SQL versionadas con Drizzle

- El esquema se define en `src/db/schema.ts`. `npm run db:generate` produce archivos SQL numerados en `migrations/`, que se revisan y se versionan en git.
- Lo que Drizzle no modela, como extensiones o configuraciones de texto completo, va en migraciones personalizadas (`drizzle-kit generate --custom`).
- **Nunca** se edita una migración ya aplicada: siempre se crea una nueva.

## DEC-006 · Búsqueda en español sin tildes y tolerante a errores

- Extensiones `unaccent` y `pg_trgm`.
- Una configuración `public.es_unaccent` (copia de `spanish` con `unaccent` antes del *stemming*).
- Una función `public.f_unaccent()` declarada `IMMUTABLE`, para poder usarla en índices y columnas generadas.
- La puntuación combina:
  1. coincidencia exacta de NHC, documento o teléfono (máxima prioridad);
  2. texto completo con prefijos (`termino:*`);
  3. `word_similarity` de trigramas para tolerar errores de escritura.
- La entrada del usuario se reduce a `[a-z0-9]` antes de construir el `tsquery`, y todo va parametrizado, así que no admite inyección.
- Fase 1: extender la búsqueda a diagnósticos, medicamentos y texto clínico, filtrando **en el servidor** por permisos. El Asistente no busca en texto clínico.

## DEC-007 · Importes en céntimos enteros

Todos los importes se guardan y operan en céntimos (`integer`/`bigint`). Así se evitan los errores de coma flotante y los saldos cuadran exactamente. Solo se formatean a `S/ 1,234.50` (es-PE, PEN) en la interfaz.

## DEC-008 · Fechas y zona horaria

- La zona horaria del consultorio es `America/Lima` (UTC−5, sin horario de verano), tanto en la app como en la conexión a PostgreSQL y en los contenedores.
- Las columnas `date` (como el nacimiento) se leen como texto `YYYY-MM-DD`, para evitar desplazamientos de un día.
- Edad, nombre completo y saldos **se calculan al consultarlos**; no se almacenan. La mayoría de edad son 18 años.

## DEC-009 · Política de seguridad de contenido (CSP)

- Scripts: `nonce` por petición y `'strict-dynamic'` (`src/proxy.ts`). Sin `unsafe-eval` en producción.
- Estilos: `'unsafe-inline'`, porque React y Next.js generan atributos `style`. El riesgo es bajo comparado con los scripts. Puede revisarse si en el futuro Next.js admite estilos con nonce de forma completa.
- `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'` y ningún origen externo.
- Respuestas dinámicas con `Cache-Control: private, no-store`. Página con `noindex`.
- Fase 1: protección CSRF con token sincronizado y verificación de `Origin`, más cookies `__Host-`, `Secure`, `HttpOnly` y `SameSite=Strict`.

## DEC-010 · Datos ficticios identificables

- Los documentos de la semilla usan el prefijo `99` (`99000001`…), un rango que no se emite actualmente. Los teléfonos usan `900000xxx` y los correos el dominio `ejemplo.test`.
- Todos los registros llevan `ficticio = true`, y una prueba de integración verifica que no haya ninguno con `ficticio = false`.
- La semilla no se ejecuta en producción salvo con `APP_DEMO_MODE=true`. La interfaz muestra el aviso "Modo demostración: solo datos ficticios".

## DEC-011 · Documento de identidad

- Se registran el tipo (`DNI`, `CE`, `PAS`, `CPP`, `CNV` u `OTRO`) y el número. El DNI se valida en la base de datos con 8 dígitos.
- Si falta el documento, se marca `documento_provisional = true` y se admite un número provisional. Los provisionales quedan fuera de la unicidad por (tipo, número).
- El número de historia clínica (`nhc`) es único. El prefijo es configurable en `configuracion.prefijo_nhc`.

## DEC-012 · Ningún dato de pacientes sin sesión

En la Fase 0 no hay autenticación, así que la búsqueda global y las listas **no consultan la base de datos**. Solo muestran la interfaz. Se habilitan en la Fase 1, detrás del inicio de sesión con segundo factor y de los permisos por rol aplicados en el servidor.

## DEC-013 · Service worker y modo sin conexión

En la Fase 0 no hay service worker. Cuando se añada en la Fase 2:

- solo cacheará recursos estáticos versionados (`/_next/static`), **nunca** respuestas con datos clínicos;
- el borrador en curso se guardará cifrado (AES-GCM, con una clave derivada de la sesión) y se eliminará al sincronizar o al cerrar sesión.

## DEC-014 · Acceso privado

- Compose publica puertos solo en `127.0.0.1`. En producción, `CADDY_BIND` es la IP de Tailscale del servidor y no se abre ningún puerto en el router.
- Caddy usa su CA interna en desarrollo. En producción usa el certificado de Tailscale (`*.ts.net`), que se detalla en la guía de despliegue (Fase 4).
- El contenedor `app` corre con sistema de archivos de solo lectura, `cap_drop: ALL` y `no-new-privileges`.

## DEC-015 · Interfaz

- **Primero el móvil.** Navegación inferior con 4 áreas (Hoy, Agenda, Pacientes, Caja) por debajo de 1024 px y barra lateral desde 1024 px. Ajustes queda en el menú secundario.
- Objetivos táctiles de al menos 44 px (`min-h-tactil`). Controles a 16 px o más, para evitar el zoom de Safari. `viewport-fit=cover` con `env(safe-area-inset-*)` e `interactive-widget=resizes-content`.
- La navegación inferior se oculta mientras hay un campo enfocado, porque entonces el teclado virtual está abierto.
- Tablas en tableta y computadora; tarjetas en iPhone (`TablaResponsive`).
- Fuentes del sistema: sin Google Fonts ni otras peticiones a terceros.
- Colores verificados con WCAG 2.2 AA en `tests/unit/contraste.test.ts`. Los bordes de controles usan `borde-control` (≥ 3:1).
- Pendiente: modo oscuro, que no es obligatorio.

## Opciones configurables documentadas

| Opción | Dónde | Valor por defecto |
| --- | --- | --- |
| Tipo de comprobante externo | `configuracion.comprobante_tipo_defecto` | `RECIBO_HONORARIOS_ELECTRONICO` |
| Años de retención (mínimo 20, sin borrado automático) | `RETENTION_YEARS` y `configuracion.retencion_anios` (restricción `>= 20`) | 20 |
| Prefijo del NHC | `configuracion.prefijo_nhc` | vacío |
| Modo demostración | `APP_DEMO_MODE` | `true` |
| Inactividad antes de cerrar sesión | `SESSION_IDLE_MINUTES` | 15 |
| Intentos de acceso y bloqueo | `LOGIN_MAX_ATTEMPTS` y `LOGIN_LOCK_MINUTES` | 5 y 15 |
| Recordatorios por correo y WhatsApp | `SMTP_*` y `WHATSAPP_*` (desactivados si están vacíos) | desactivados |

## DEC-016 · Inicialización de Garage

La espera inicial usa `/v2/GetClusterStatus`. **No** se usa `/health`, porque devuelve 503 hasta que se aplica la distribución del nodo. Tras aplicarla, se espera a que `/health` devuelva 200 (quórum disponible) antes de crear la clave y el bucket. Comprobado con Garage v2.4.1: la primera ejecución crea la distribución, la clave y el bucket; la segunda no cambia nada.
