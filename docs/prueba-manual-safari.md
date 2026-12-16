# Prueba manual en Safari (iPhone y iPad reales)

Las pruebas automáticas usan WebKit en un escritorio, que no reproduce el teclado virtual real, la cámara, el área segura física ni los gestos. Por eso, al cerrar cada fase hay que recorrer esta lista en dispositivos reales.

**Acceso:** conecta el dispositivo a Tailscale y abre la URL del servidor en Safari. En desarrollo, también puedes abrir `https://<IP-del-equipo>:8443` en la misma red, ajustando `CADDY_BIND`. Primero hay que instalar y confiar en el certificado raíz de la CA interna de Caddy.

Registro por fase:

| Fase | Fecha | Dispositivo / iOS | Persona | Resultado |
| --- | --- | --- | --- | --- |
| 0 | | iPhone ___ / iOS ___ | | |
| 0 | | iPad ___ / iPadOS ___ | | |

## Lista común (todas las fases)

### Diseño y orientación

- [ ] iPhone en vertical: una columna, sin desplazamiento horizontal en ninguna pantalla.
- [ ] iPhone en horizontal: el contenido no queda bajo la muesca ni la Dynamic Island (área segura lateral).
- [ ] La navegación inferior no queda tapada por el indicador de inicio.
- [ ] iPad en vertical: lista y detalle alternables. Formularios en una o dos columnas.
- [ ] iPad en horizontal: barra lateral visible. Lista y detalle lado a lado.
- [ ] Al girar el dispositivo no se pierde lo escrito ni la posición.
- [ ] Con el tamaño de texto del sistema al máximo (Accesibilidad > Texto más grande), nada se corta ni se solapa.

### Táctil y teclado virtual

- [ ] Todos los botones se pulsan con el pulgar sin errores (44 px o más).
- [ ] Al enfocar un campo, Safari **no** hace zoom automático.
- [ ] Al abrir el teclado, el campo enfocado queda visible y la navegación inferior se oculta.
- [ ] Documento: teclado numérico. Teléfono: teclado telefónico. Correo: teclado con `@`. Importe: teclado decimal.
- [ ] Con un campo enfocado, tocar un botón situado justo encima del borde inferior (p. ej. «Subir» en Adjuntos o «Guardar») lo activa a la primera; la navegación inferior no aparece bajo el dedo. (La emulación automática de WebKit no puede comprobar este caso.)
- [ ] La tecla "Buscar" del teclado aparece en la búsqueda global.
- [ ] La búsqueda global ocupa toda la pantalla en iPhone y se cierra con el botón ✕.

### Archivos y cámara

- [ ] "Tomar foto" abre la cámara trasera.
- [ ] "Elegir archivo" abre la fototeca y la app Archivos, y permite elegir un PDF.
- [ ] Se muestra el nombre del archivo seleccionado.

### Accesibilidad (VoiceOver)

- [ ] VoiceOver lee las 4 áreas de navegación y la activa ("página actual").
- [ ] Los campos anuncian su etiqueta y sus errores.
- [ ] El aviso de alergias se anuncia como nota con su título.

### Teclado físico (iPad con Magic Keyboard)

- [ ] `⌘K` abre la búsqueda. `g` y luego `p` va a Pacientes. `?` muestra la ayuda.

## Específico por fase

- **Fase 1:** inicio de sesión con llave de acceso (Face ID/Touch ID) o TOTP. Cierre por inactividad. Ficha del paciente con alergias siempre visibles. Carga de adjuntos desde la cámara.
- **Fase 2:**
  - Ciclo completo en iPhone: buscar paciente → nueva cita → «Llegó» → «Atender» → registro y diagnóstico → receta (buscar medicamento, emitir) → firmar → la cita aparece como «Atendida» en Hoy.
  - «Imprimir / PDF» abre el PDF en una pestaña nueva; desde ahí se imprime (AirPrint) o se comparte. Probar receta (A5), atención, documento y orden de estudio.
  - Modo avión durante una atención: «Guardar» muestra «Sin conexión · guardado cifrado en este dispositivo»; al desactivar el modo avión se envía solo. Con una recarga sin conexión previa, aparece «Recuperar y enviar».
  - Consentimiento: generar, imprimir y cargar la foto del papel firmado con «Tomar foto»; pasa a «Firmado».
  - Agenda en iPad horizontal: vista semanal en 7 columnas; en iPhone, días apilados.
  - Teclado: la hora de la cita abre el selector de hora; la duración y los días de descanso, el teclado numérico.
- **Fase 3:**
  - Cobro con varias líneas en iPhone: elegir acto, cantidad y descuento; el total se actualiza al escribir.
  - Los importes (precio, descuento, pago) abren el **teclado decimal**; la serie del comprobante, mayúsculas; el número, teclado numérico.
  - Pago parcial con Yape/Plin y luego el resto en efectivo: el saldo llega a S/ 0.00.
  - Constancia de cobro y presupuesto en PDF desde Safari (dicen que no son comprobante de pago).
  - Caja del día y reportes en iPad horizontal: las tablas se leen sin desplazamiento horizontal; en iPhone se ven como tarjetas.
- **Fase 4:** importador (solo en computadora o iPad).
