# Pendientes legales

> **Ninguno de estos puntos está resuelto.** Los debe validar un especialista (abogado o asesor en salud o protección de datos) **antes de cargar datos reales**. El sistema deja opciones configurables donde la respuesta puede cambiar el comportamiento.

| # | Pregunta | Estado | Impacto en el sistema | Configuración o acción prevista |
| --- | --- | --- | --- | --- |
| 1 | ¿Aplica completa la **NTS 139-MINSA/2018/DGAIN** (gestión de la historia clínica)? ¿El consultorio es **IPRESS** registrada en RENIPRESS? | **Pendiente** | Contenido mínimo de la historia, formatos, plazos de conservación (análisis: 5 años en archivo activo y 15 en pasivo) y custodia | Las plantillas de atención son ampliables. La retención es configurable con un mínimo de 20 años y sin borrado automático |
| 2 | ¿El sistema requiere **firma digital** (Ley 27269 y su reglamento) o **acreditación ante el RENHICE** (Ley 30024) para tener validez como historia clínica electrónica? | **Pendiente** | El sistema se presenta como **historia clínica informatizada**, no como HCE acreditada. La firma del paciente se trata como documento impreso, firmado y cargado | Hay una opción prevista para configurar una firma digital válida (Fase 2), desactivada por defecto. La integración con RENHICE queda fuera de alcance |
| 3 | ¿Debe **inscribirse el banco de datos personales** ante la ANPD y **designarse un oficial de datos personales** (Ley 29733 y D.S. 016-2024-JUS)? | **Pendiente** | Se tratan datos sensibles de salud | El registro de incidentes, la auditoría de accesos y las exportaciones por paciente (para atender derechos ARCO) se implementan en la Fase 1 |
| 4 | ¿Alojar los datos o las copias **fuera de Perú** exige medidas adicionales (flujo transfronterizo, art. 15 de la Ley 29733)? | **Pendiente** | Afecta a dónde se ubican el servidor y el destino remoto de Restic | Por defecto, el servidor y las copias quedan en el consultorio o en Perú. Cualquier destino externo se configura de forma explícita y queda documentado |
| 5 | ¿Qué **comprobante** corresponde según la forma legal del consultorio (persona natural con recibo por honorarios electrónico, o empresa con factura o boleta electrónica)? | **Pendiente** | El sistema **no emite** comprobantes ante SUNAT. Solo registra el tipo y el número emitido externamente | `configuracion.comprobante_tipo_defecto` (por defecto `RECIBO_HONORARIOS_ELECTRONICO`). Fase 3: los cobros están separados de los comprobantes, cada cobro se vincula a los comprobantes externos (sin duplicados) y la constancia de cobro dice que no es un comprobante. ¿Plazos de emisión, retenciones de cuarta categoría, IGV y obligaciones con aseguradoras? |

## Otros puntos a validar

| Tema | Pregunta | Estado |
| --- | --- | --- |
| Catálogo CIE-10 | ¿Qué fuente y licencia se usa (OPS/OMS, MINSA)? Fase 1: hay un importador con modo de prueba y solo 38 códigos de prueba **no oficiales**. Antes de cargar datos reales hay que importar el catálogo desde una fuente con licencia verificable | Pendiente |
| Consentimiento informado | Formatos y contenido mínimo según la normativa vigente y la especialidad. Fase 2: la plantilla incluida es un **ejemplo** sin validar; el consentimiento se firma en papel y se archiva escaneado | Pendiente |
| Plantillas de documentos | Descanso médico (¿formato oficial, CITT de EsSalud?), justificante, informe y alta: contenido mínimo y validez. Las plantillas iniciales son ejemplos | Pendiente |
| Recordatorios por WhatsApp o correo | Base legal y consentimiento del paciente para recibir mensajes. Fase 2: el sistema exige el consentimiento (con fecha) y un canal elegido, y el mensaje no incluye datos clínicos. ¿Basta este consentimiento? ¿Es un flujo transfronterizo usar WhatsApp o un proveedor de correo extranjero (punto 4)? | Pendiente |
| Menores de edad | Quién puede firmar consentimientos y acceder a la historia (padres, tutores, menores maduros) | Pendiente |
| Medicamentos | Catálogo propio de uso en Perú (no se reutiliza el vademécum del programa anterior) y su fuente (DIGEMID). Fase 2: 30 medicamentos de prueba **no oficiales** e importador CSV. ¿Requisitos de la receta (DCI obligatoria, datos mínimos, vigencia, recetas especiales)? | Pendiente |
| Sello de firma | La firma registra el profesional, la colegiatura, la fecha y hora y un sello SHA-256. **No es firma digital** (Ley 27269). ¿Basta para la NTS 139 en un consultorio que no es IPRESS? | Pendiente |
| Acceso del Asistente | Por defecto no ve texto clínico (configurable). ¿Qué acceso le corresponde según su función y el deber de confidencialidad? | Pendiente |
| Exportación al paciente | La exportación JSON por paciente atiende derechos ARCO. ¿Plazos, formato y verificación de identidad del solicitante? | Pendiente |

| Aseguradoras y convenios | Condiciones de facturación a EPS o aseguradoras (formatos, coberturas, copagos). Fase 3: un cobro tiene un solo pagador; los copagos se registran como dos cobros. Las aseguradoras de la semilla son ficticias | Pendiente |

_Última revisión: 2026-11-08, Fase 3. Ningún punto marcado como resuelto._
