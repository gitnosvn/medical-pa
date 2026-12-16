# Operación

Procedimientos del día a día. La guía completa de despliegue llega en la Fase 4.

## Primer usuario (administrador y profesional)

Con el entorno en marcha (`npm run dev:up`):

```bash
npm run usuario:crear -- --usuario dra.apellido --nombre "Nombre Apellido" --roles PROFESIONAL,ADMIN --colegiatura 012345 --rne 28290
```

La terminal muestra **una sola vez** tres datos:

- la contraseña temporal, que se cambia al entrar por primera vez;
- un código QR para la app de autenticación (Google Authenticator, Microsoft Authenticator, 1Password, Aegis…);
- el secreto TOTP en texto, por si no se puede escanear el QR.

Estos datos no se guardan en ningún archivo. Después, los demás usuarios se crean desde **Ajustes › Usuarios**, donde las credenciales también se muestran una sola vez.

Si alguien pierde el teléfono o la contraseña, se usa **Ajustes › Usuarios › Restablecer acceso**. Genera una contraseña temporal y un TOTP nuevos, cierra las sesiones abiertas de ese usuario y revoca sus dispositivos de confianza.

**Dispositivo de confianza.** El código de 6 dígitos se pide una sola vez por dispositivo (navegador). Después, en ese dispositivo basta la contraseña, durante `MFA_DISPOSITIVO_DIAS` (365 días por defecto). La sesión dura hasta `SESSION_MAX_HOURS` (1 semana por defecto), pero se cierra antes si pasan `SESSION_IDLE_MINUTES` sin actividad. En equipos compartidos conviene poner `MFA_DISPOSITIVO_DIAS=0`. Si se pierde un dispositivo, restablece el acceso del usuario: así se revocan todos sus dispositivos.

Si ningún administrador puede entrar (por ejemplo, la única cuenta quedó bloqueada), se recupera desde la terminal del servidor:

```bash
npm run usuario:restablecer -- --usuario dra.apellido            # conserva el TOTP
npm run usuario:restablecer -- --usuario dra.apellido --nuevo-totp
```

El comando desbloquea la cuenta, asigna una contraseña temporal (se cambia al entrar), cierra las sesiones y deja el evento `USUARIO_RESTABLECER` en la auditoría.

## Claves y su custodia

| Secreto | Para qué sirve | Si se pierde |
| --- | --- | --- |
| `DATA_ENCRYPTION_KEY` | Cifra los adjuntos y los secretos TOTP | **Los adjuntos y los TOTP quedan ilegibles para siempre** (también en las copias) |
| `RESTIC_PASSWORD` | Abre el repositorio de copias | Las copias no se pueden restaurar |
| `POSTGRES_PASSWORD` y `APP_DB_PASSWORD` | Acceso a la base de datos | Se pueden restablecer con acceso al servidor |
| `SESSION_SECRET` | Firma los enlaces temporales | Se regenera; caducan los enlaces vigentes |

Medidas:

1. **Guarda `DATA_ENCRYPTION_KEY` y `RESTIC_PASSWORD` fuera del servidor y fuera de las copias.** Por ejemplo, impresas en sobre cerrado en un lugar seguro y en un gestor de contraseñas.
2. El archivo `.env` no entra en git ni en las copias. Sus permisos deben ser 600.
3. No cambies `DATA_ENCRYPTION_KEY` sin un procedimiento de recifrado. Ese procedimiento no existe todavía y está registrado como pendiente.

## Operación diaria (Fase 2)

- **Hoy** muestra a quién atender (llegó / en atención), las citas por llegar, los pendientes de firma, la lista de espera y los estudios sin resultado.
- **Agenda**: vistas de día, semana y próximos 30 días. La base impide solapes del mismo profesional. Las citas no se borran: se cancelan con motivo.
- **Recordatorios**: se activan en **Ajustes › Consultorio**. Además, cada paciente debe dar su consentimiento y elegir el canal en su ficha. Para que salgan, configura en `.env` el correo (`SMTP_*`) o WhatsApp (`WHATSAPP_*`, con una plantilla aprobada de 4 variables: nombre, consultorio, fecha y hora) y reinicia el servicio `tareas`. Sin credenciales, los recordatorios quedan como «Omitido» en la cita.
- **Medicamentos**: el catálogo incluido es de prueba. Para cargar uno real: `npm run medicamentos:importar -- archivo.csv --fuente "DIGEMID …"` (sin `--aplicar` solo valida). Se gestionan en **Ajustes › Medicamentos**.
- **Plantillas**: en **Ajustes › Plantillas**. Cada cambio crea una versión nueva; los documentos emitidos conservan la suya.
- **Impresión**: todos los «Imprimir / PDF» abren un PDF en una pestaña nueva (en iPhone: compartir › imprimir). Cada impresión queda en la auditoría.

### Pacientes sin cita

Cuando un paciente llega sin reserva: **Hoy › Admitir sin cita**, se busca o se registra al paciente y se elige el profesional. El paciente pasa a «En el consultorio» como «Llegó · sin cita». El profesional puede usar «Admitir y atender ahora». No ocupa horario de la agenda (DEC-048).

## Caja (Fase 3)

- **Cobrar**: desde la atención («Cobrar esta atención»), la cita («Cobrar»), la ficha (pestaña **Cuenta**) o **Caja › Nuevo cobro**. El precio sale de la tarifa vigente del acto (particular o de la aseguradora) y se puede ajustar. Se puede registrar el pago al momento o después, incluso en partes.
- **Comprobante**: emítelo en SUNAT y vincúlalo al cobro (tipo, serie y número). El sistema no lo emite, y la constancia en PDF no es un comprobante.
- **Errores**: no se borra nada. Anula el pago o el cobro con motivo (lo hace el Profesional) y crea el correcto.
- **Cierre del día**: **Caja › Caja del día** muestra el arqueo por medio de pago. Compáralo con el efectivo y con los movimientos de Yape, Plin, tarjeta o banco.
- **Reportes**: en **Caja › Reportes** (ingresos, cuentas por cobrar, facturación por acto y comprobantes), exportables a CSV.
- **Tarifas**: en **Ajustes › Tarifas y aseguradoras**. Una tarifa nueva cierra la anterior y no cambia los cobros ya hechos.

## Copias de seguridad

- **Automáticas:** el servicio `copias` respalda cada día a las `COPIAS_HORA` (hora de Lima). El resultado queda en la auditoría como `COPIA_SEGURIDAD` (OK o ERROR).
- **Manual:** `npm run copias:ahora`.
- **Listar instantáneas:** `npm run copias:listar`.
- **Verificar:** `npm run copias:verificar` hace una copia y la restaura en una base aparte (`<base>_restauracion`). Compara filas y huellas MD5 de todas las tablas, el SHA-256 de cada objeto y la integridad de la cadena de auditoría. Solo informa `RESTAURACIÓN VERIFICADA` si todo coincide. **Hazlo al menos una vez al mes y registra el resultado.**

Por defecto, el repositorio restic vive en el volumen Docker `copias`, **en el mismo equipo**. Eso no basta para un uso real. Antes de cargar datos reales, configura un segundo destino:

- monta en `/copias` un disco externo o NAS cifrado, o
- usa un `RESTIC_REPOSITORY` remoto (`sftp:`, `rest:` o `s3:`).

Si el destino está fuera de Perú, revisa el punto 4 de `docs/pendientes-legales.md`.

## Restauración real (desastre)

1. Detén la aplicación: `docker compose stop app caddy`.
2. Comprueba la instantánea: `npm run copias:listar`.
3. Restaura **sobre producción**. Es destructivo y reemplaza la base y los objetos:
   ```bash
   docker compose run --rm copias npx tsx scripts/copias/restaurar.ts --produccion --confirmar --snapshot <id>
   ```
   El comando verifica todo contra el manifiesto antes de reponer los objetos.
4. Arranca de nuevo: `docker compose up -d`. Después verifica la auditoría desde **Ajustes › Auditoría**.
5. Registra lo ocurrido en **Ajustes › Incidentes**.

## Incidentes de seguridad

Cualquier pérdida de un dispositivo, acceso indebido, alerta de integridad de la auditoría o fallo de copia se registra en **Ajustes › Incidentes**. Cada registro incluye:

- fechas de detección y del incidente;
- datos y número de pacientes afectados;
- medidas adoptadas;
- notificaciones hechas.

Las obligaciones de notificación a la ANPD y a los titulares están en `docs/pendientes-legales.md`.

## Retención

Las historias **nunca se borran automáticamente**. La retención es configurable en **Ajustes › Consultorio**, con un mínimo de 20 años. La base de datos impide borrar pacientes, atenciones firmadas, antecedentes y adjuntos. Los adjuntos solo se retiran de forma lógica, con motivo.
