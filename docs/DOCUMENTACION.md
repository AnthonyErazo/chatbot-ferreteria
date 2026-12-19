---
title: "Chatbot inteligente de atención al cliente para ferretería"
subtitle: "Documentación técnica"
author: "Anthony Erazo"
date: "Diciembre de 2026"
lang: es
---

# 1. Descripción de la solución

El sistema es un asistente conversacional para Facebook Messenger orientado a la atención de clientes de una ferretería. Responde consultas sobre productos, servicios y horarios, registra pedidos de uno o varios productos previa verificación de stock y atiende gestiones posteriores a la compra, como la consulta, modificación o cancelación de un pedido y el registro de reclamos o devoluciones.

La solución se basa en un agente con herramientas (*tool calling*). El catálogo y las preguntas frecuentes no se incluyen en las instrucciones del modelo. El modelo dispone de un conjunto de herramientas y determina en cada turno si requiere consultar una fuente externa antes de responder.

| Herramienta | Fuente | Propósito |
|---|---|---|
| `buscar_informacion` | Qdrant y MySQL | Consultar servicios, pagos, horarios y recomendaciones |
| `buscar_productos` | Qdrant y MySQL | Localizar productos y obtener su precio y stock actuales, u ordenarlos por precio |
| `buscar_para_proyecto` | Qdrant y MySQL | Buscar de una vez los materiales y herramientas de un proyecto y separar lo que hay de lo que falta |
| `verificar_disponibilidad` | MySQL | Validar el stock, calcular subtotales y total, y conservar el pedido en curso |
| `registrar_pedido` | MySQL (transacción) | Registrar el pedido confirmado y descontar el stock |
| `consultar_mis_pedidos` | MySQL | Consultar los pedidos del cliente y su estado |
| `cancelar_pedido` | MySQL (transacción) | Cancelar un pedido pendiente y devolver el stock |
| `modificar_pedido` | MySQL (transacción) | Cambiar productos o cantidades de un pedido pendiente |
| `registrar_solicitud` | MySQL | Registrar reclamos, devoluciones o cambios que requieren atención humana |
| `registrar_consulta_pendiente` | MySQL | Registrar consultas para las que no existe información |

## 1.1 Alcance funcional

- **Lenguaje natural.** El cliente escribe libremente, sin menús numerados. Se interpretan faltas de ortografía, abreviaturas y términos locales.
- **Mensajes consecutivos.** Los mensajes enviados en secuencia se agrupan y se responden en un solo turno.
- **Notas de voz.** Los audios se transcriben y se procesan como texto.
- **Control de alcance.** Las solicitudes ajenas a la ferretería reciben una respuesta fija, reforzada con controles en el código.

El sistema no interpreta imágenes. Ante una imagen u otro archivo no compatible, informa al cliente que solo procesa texto y notas de voz.

## 1.2 Casos de uso

![Figura 1. Diagrama de casos de uso (UML)](diagramas/casos-de-uso.png)

El cliente interactúa mediante Messenger. El personal de la ferretería revisa pedidos, consultas pendientes y solicitudes mediante la API REST. La relación «include» representa un comportamiento obligatorio y la relación «extend», un comportamiento que solo ocurre cuando no existe información para responder.

## 1.3 Tecnologías

| Elemento | Tecnología |
|---|---|
| Entorno de ejecución y servidor | Node.js 22 y Express 5 |
| Modelo de lenguaje | OpenAI Responses API, `gpt-6-luna` (configurable) |
| Embeddings | `text-embedding-3-small` |
| Transcripción de audio | `gpt-transcribe` |
| Base de datos relacional | MySQL 8.4 |
| Base de datos vectorial | Qdrant 1.20 |
| Cola de mensajes | Redis 7.4 y BullMQ |
| Canal | Meta Messenger Platform, Graph API v27.0 |
| Validación, registro y despliegue local | zod, pino y Docker Compose |

# 2. Arquitectura

## 2.1 Componentes

![Figura 2. Diagrama de componentes (UML 2)](diagramas/componentes.png)

Cada elemento con el estereotipo «component» representa una parte reemplazable del sistema. El círculo indica una interfaz ofrecida y el semicírculo, una interfaz requerida. Su unión forma un conector de ensamblaje. Las flechas discontinuas «use» señalan dependencias. Los elementos «external» no forman parte del sistema.

| Componente | Responsabilidad | Ubicación |
|---|---|---|
| AdaptadorMessenger | Validar la firma de Meta, interpretar eventos, transcribir audios y enviar respuestas | `src/interfaces/messenger/`, `src/infraestructura/messenger/`, `src/infraestructura/openai/transcripcion.js` |
| ColaMensajes | Agrupar los mensajes de cada cliente y procesar un turno a la vez | `src/infraestructura/cola/` |
| ApiRest | Permitir el uso del chatbot sin Messenger y la consulta de registros | `src/interfaces/http/` |
| ServicioConversacion | Coordinar el procesamiento de un turno | `src/aplicacion/conversacionServicio.js` |
| AgenteIA y Herramientas | Construir las instrucciones y ejecutar las herramientas solicitadas por el modelo | `src/aplicacion/agente/` |
| ServicioPedidos | Aplicar las reglas de stock, totales, registro, modificación y cancelación | `src/aplicacion/pedidosServicio.js`, `src/dominio/pedido.js` |
| BaseConocimiento | Ejecutar la búsqueda híbrida | `src/aplicacion/baseConocimiento.js`, `src/infraestructura/openai/embeddings.js` |
| ServicioResumen | Resumir los mensajes que exceden la ventana de contexto | `src/aplicacion/resumenServicio.js` |
| Repositorios | Concentrar el acceso a MySQL | `src/infraestructura/mysql/` |

El servicio de conversación es independiente del canal de origen. La incorporación de otro canal, como WhatsApp o un chat web, requiere únicamente un nuevo adaptador.

## 2.2 Flujo de comunicación

![Figura 3. Diagrama de secuencia de un turno (UML)](diagramas/secuencia.png)

Las flechas continuas representan llamadas y las discontinuas, respuestas. Los fragmentos `loop`, `alt` y `opt` representan repetición, alternativas y pasos opcionales, respectivamente.

1. **Recepción.** Meta envía el evento mediante `POST /webhook`.
2. **Validación.** Se calcula el HMAC-SHA256 del cuerpo original y se compara con la cabecera `X-Hub-Signature-256` en tiempo constante. Una firma inválida recibe el código 401.
3. **Interpretación.** Los eventos se ordenan por fecha y se descartan los ecos, entregas y lecturas. Se identifican textos, notas de voz y archivos de audio.
4. **Encolado.** El mensaje se agrega a la cola del cliente y se responde `200 OK`, dentro del límite de cinco segundos establecido por Meta.
5. **Agrupación.** El turno inicia después de ocho segundos sin mensajes nuevos (`ESPERA_AGRUPACION_MS`). Cada mensaje reinicia la espera. Los mensajes recibidos durante el procesamiento de un turno se agrupan en el siguiente, y la respuesta en preparación no se descarta.
6. **Transcripción.** Los audios se descargan exclusivamente de dominios de Meta, con un máximo de 10 MB, y se transcriben. El formato se determina por el contenido del archivo.
7. **Identificación.** Se obtiene el cliente y su conversación activa. Se abre una conversación nueva si transcurrieron más de doce horas sin actividad o si la anterior concluyó con un pedido. La nueva conserva un resumen de la anterior y el pedido que quedó sin confirmar (sección 4.3).
8. **Control de duplicados.** El identificador de cada mensaje de Meta es único en la base de datos. Un evento reenviado no genera una segunda respuesta.
9. **Contexto.** Se reúnen los últimos veinte mensajes, las operaciones completadas, el resumen de los mensajes anteriores, los datos del cliente, el pedido en curso, los productos consultados, los tres pedidos más recientes y las solicitudes abiertas.
10. **Ejecución del agente.** El modelo responde o solicita herramientas. Los argumentos se validan y las herramientas de un mismo paso se ejecutan en paralelo. El proceso admite un máximo de seis pasos, y en el último se exige una respuesta de texto.
11. **Control de salida.** Se bloquean las respuestas con código o detalles internos, se normaliza el estilo, se completa el resumen del pedido cuando omite importes y se antepone el saludo en el primer contacto.
12. **Persistencia.** Se guardan la respuesta y las herramientas utilizadas. La conversación se cierra si se registró un pedido. En caso contrario, se programa la actualización del resumen.
13. **Envío.** La respuesta se envía al cliente mediante la API de envío de Messenger (Send API). Como Messenger admite como máximo 2000 caracteres por mensaje, una respuesta más extensa se divide en varios mensajes.

![Figura 4. Diagrama de actividad de un turno (UML)](diagramas/agente.png)

Las particiones identifican al responsable de cada acción. Los rombos representan decisiones o uniones, y las condiciones de guarda se indican entre corchetes.

## 2.3 Estructura del proyecto

```
chatbot-ferreteria/
├── data/                 catálogo y preguntas frecuentes
├── database/             esquema de MySQL
├── docs/                 documentación y diagramas
├── scripts/              carga de datos, indexación y evaluación
├── src/
│   ├── dominio/          reglas del pedido, horario y respuestas fijas
│   ├── aplicacion/       casos de uso: turno, pedidos, consultas y resumen
│   │   └── agente/       prompt, agente, guardas y herramientas
│   ├── infraestructura/  MySQL, Qdrant, OpenAI, Redis y Messenger
│   ├── interfaces/       API REST y webhook de Messenger
│   ├── compartido/       errores y utilidades sin dependencias
│   ├── config/           variables de entorno y registro
│   └── server.js         arranque y composición
├── tests/                pruebas unitarias y de integración
├── docker-compose.yml    MySQL, Qdrant y Redis
└── .env.example          plantilla de configuración
```

El código sigue los principios de la arquitectura limpia, en cuatro capas cuyas dependencias apuntan hacia el centro:

| Capa | Contenido | Depende de |
|---|---|---|
| Dominio | Reglas que no dependen de ninguna tecnología: cálculo de un pedido, validación de los datos de entrega, estados permitidos, horario de atención y respuestas obligatorias | Ninguna |
| Aplicación | Casos de uso: atender un turno, registrar, modificar o cancelar un pedido, consultar el historial y ejecutar el agente | Dominio e infraestructura |
| Infraestructura | Acceso a MySQL, Qdrant, OpenAI, Redis y la API de Messenger | Ninguna capa interna |
| Interfaces | Entradas del sistema: API REST y webhook de Messenger | Aplicación |

El dominio puede probarse sin base de datos ni red. Cada herramienta del agente se define en su propio archivo con su descripción, su validación y su ejecución, de modo que agregar una herramienta no modifica las demás. No se aplicó diseño guiado por el dominio completo (agregados, eventos, repositorios abstractos) porque el tamaño del sistema no lo justifica. Por la misma razón, la capa de aplicación importa los repositorios directamente en lugar de recibirlos como interfaces. Si se requiriera cambiar de base de datos, bastaría con inyectarlos.

La configuración se define en `.env`, organizado en ocho secciones: servidor, API REST, MySQL, Qdrant, OpenAI, Messenger, cola de mensajes y conversación. El archivo `.env.example` presenta las mismas secciones sin credenciales.

## 2.4 Escalabilidad

- **Servidor.** El historial, los clientes y los pedidos residen en MySQL, por lo que es posible ejecutar varias instancias.
- **Cola.** Con Redis, los mensajes se conservan ante un reinicio o una interrupción a mitad de un turno, los turnos fallidos se intentan hasta tres veces y varias instancias comparten el trabajo. Sin `REDIS_URL` se utiliza una cola en memoria, destinada al desarrollo.
- **Datos.** MySQL utiliza un grupo de conexiones e índices en las consultas frecuentes. Qdrant admite despliegue en clúster.
- **Catálogo.** El bot nunca carga el catálogo completo: cada búsqueda devuelve como máximo cinco productos y las consultas por precio usan un índice. La carga a Qdrant se realiza en lotes de 500 y las listas de la API se entregan por páginas. La medición con un catálogo amplio se detalla en la sección 9.
- **Consumo del modelo.** La ventana de mensajes, el resumen y la agrupación limitan la cantidad de texto procesado.
- **Observabilidad.** Cada turno registra su duración, las herramientas utilizadas y el tiempo por servicio. La ruta `GET /health` informa el estado de MySQL, Qdrant y la cola.

## 2.5 Seguridad

- **Autenticación.** Los webhooks se validan mediante firma y la API REST requiere una clave. La API admite 60 peticiones por minuto.
- **Validación.** Las entradas y los argumentos generados por el modelo se validan con zod. Las consultas SQL son parametrizadas.
- **Aislamiento.** El sistema asigna el identificador del cliente, por lo que el modelo no puede consultar ni modificar pedidos de terceros.
- **Adjuntos.** La restricción de dominios, protocolo, tamaño y tiempo evita descargas desde direcciones internas (SSRF).
- **Información sensible.** Las credenciales se almacenan en `.env`, excluido del control de versiones. Los registros ocultan celulares, direcciones y tokens. Las llamadas al modelo utilizan `store: false`.

La protección frente a la manipulación de instrucciones (*prompt injection*) se aplica en cinco niveles:

1. Las instrucciones delimitan el alcance y tratan los mensajes del cliente como datos.
2. El modelo solo dispone de las diez herramientas definidas.
3. Los precios, el stock y los totales se calculan en el código.
4. Una guarda revisa la respuesta antes de enviarla.
5. Se limitan la longitud de los mensajes y la cantidad de pasos.

# 3. Diseño de datos

## 3.1 Modelo relacional

![Figura 5. Modelo entidad-relación](diagramas/er.png)

Los extremos de cada relación indican la cantidad mínima y máxima de registros. PK identifica la clave primaria y FK, la clave foránea.

| Tabla | Contenido | Consideraciones de diseño |
|---|---|---|
| `clientes` | Cliente por canal y sus datos de contacto | Clave única por canal e identificador externo |
| `productos` | Catálogo, precio, stock y palabras clave | Precio decimal, índice FULLTEXT e índice por precio |
| `preguntas_frecuentes` | Preguntas y respuestas | Comparte identificador con Qdrant |
| `conversaciones` | Estado, resumen y pedido en curso | Se cierra al registrar un pedido o por inactividad |
| `mensajes` | Mensajes y herramientas utilizadas | Identificador externo único |
| `pedidos` | Datos de entrega, total y estado | Código con formato `PED-000001` |
| `pedido_detalle` | Productos de cada pedido | Conserva el precio vigente al momento de la compra |
| `consultas_pendientes` | Consultas sin respuesta disponible | Requieren atención del personal |
| `solicitudes` | Reclamos, devoluciones y cambios | Código con formato `SOL-000001` |

El esquema completo se encuentra en `database/schema.sql`.

## 3.2 Estados de un pedido

![Figura 6. Diagrama de máquina de estados de un pedido (UML)](diagramas/estados-pedido.png)

El chatbot registra, modifica y cancela pedidos únicamente en estado `pendiente`. Los estados `confirmado` y `entregado` están previstos en el esquema y corresponden al personal. La versión actual no incluye una función para asignarlos.

## 3.3 Base de datos vectorial

Qdrant almacena dos colecciones con vectores de 1536 dimensiones y distancia coseno:

- **`faq_ferreteria`**: una entrada por pregunta frecuente, con la pregunta y su respuesta. Por su brevedad, no requieren fragmentación.
- **`productos_ferreteria`**: una entrada por producto, con su nombre, descripción y palabras clave.

Qdrant identifica el contenido relacionado con la consulta, mientras que MySQL proporciona el precio y el stock. De este modo, los datos variables tienen una única fuente.

**Búsqueda híbrida.** Cada consulta se ejecuta simultáneamente como búsqueda semántica en Qdrant y como búsqueda por palabras en MySQL. Los resultados se combinan mediante *Reciprocal Rank Fusion*, que asigna a cada uno `1 / (60 + posición)` por cada lista en la que aparece. La combinación permite reconocer tanto descripciones como marcas y términos locales. Se devuelven hasta cinco productos por consulta. La similitud mínima es 0.40 para las preguntas frecuentes y 0.30 para los productos.

# 4. Diseño de la API

## 4.1 Rutas

| Método y ruta | Propósito | Protección |
|---|---|---|
| `GET /webhook` | Verificar el webhook | Token de verificación |
| `POST /webhook` | Recibir eventos de Messenger | Firma de Meta |
| `POST /api/v1/chat` | Enviar un mensaje al chatbot | Clave de API |
| `GET /api/v1/clientes/:usuarioId/historial` | Consultar el historial de un cliente | Clave de API |
| `GET /api/v1/productos` | Consultar el catálogo y el stock | Clave de API |
| `GET /api/v1/pedidos` | Consultar pedidos, con filtro opcional por estado | Clave de API |
| `GET /api/v1/pedidos/:codigo` | Consultar un pedido | Clave de API |
| `GET /api/v1/consultas-pendientes` | Consultar preguntas sin respuesta | Clave de API |
| `GET /api/v1/solicitudes` | Consultar solicitudes abiertas | Clave de API |
| `GET /health` | Consultar el estado del sistema | Pública |

Las rutas que devuelven listas (historial, productos, pedidos, consultas y solicitudes) aceptan los parámetros `pagina` (desde 1) y `limite` (de 1 a 100, con 50 por defecto). La respuesta incluye `"paginacion": { "pagina": 1, "limite": 50, "hay_mas": false }`. Un valor fuera de rango recibe el código 400. La primera página del historial contiene los mensajes más recientes.

Ejemplo de solicitud y respuesta de `POST /api/v1/chat`:

```json
{ "usuario_id": "ana", "mensaje": "hola" }
```

```json
{ "respuestas": ["Hola, ¿en qué puedo ayudarte hoy?"] }
```

## 4.2 Manejo de errores

| Origen | Tratamiento |
|---|---|
| Solicitud a la API | Códigos 400, 401, 404 o 422, con un formato de error uniforme |
| Error inesperado | Registro completo en el servidor y mensaje genérico con identificador de seguimiento |
| Regla de negocio | Devolución al modelo, que comunica el motivo al cliente |
| OpenAI | Dos reintentos, con un límite de 30 segundos por llamada. Si persiste, mensaje de disculpa |
| Qdrant | Un reintento en cada búsqueda |
| Envío a Meta | Un reintento ante errores 429 o 5xx. Si Meta lo rechaza por permisos, token o políticas, no se insiste y la respuesta queda marcada como no entregada |
| Interrupción después de una operación | Si el modelo falla tras registrar, modificar o cancelar, el sistema comunica el resultado y su código |
| Cola con Redis | Hasta tres intentos. El reintento entrega la respuesta ya generada y un turno interrumpido se recupera en menos de un minuto |
| Interbloqueo en MySQL | La transacción se repite hasta cinco veces |
| Resumen | Registro del error. La conversación continúa con los mensajes recientes |
| Configuración | El servidor no inicia e indica la variable inválida o ausente |

## 4.3 Contexto de la conversación

- **Ventana de mensajes.** El modelo recibe los últimos veinte mensajes de texto de la conversación activa y los que todavía no están en el resumen, de modo que ninguno se pierda.
- **Resumen.** Los mensajes anteriores se condensan en un máximo de 120 palabras, después de responder al cliente.
- **Pedido en curso.** El último conjunto de productos verificado se conserva, lo que permite modificar cantidades o confirmar sin repetir búsquedas.
- **Memoria entre conversaciones.** Los datos de contacto y los pedidos anteriores permanecen disponibles. Si el cliente vuelve dentro de los siete días siguientes (`CONVERSACION_ARRASTRE_DIAS`), la conversación nueva recibe un resumen breve de la anterior, formado por su resumen y sus últimos seis mensajes recortados, sin otra llamada al modelo. También recibe el pedido que quedó sin confirmar, con el precio y el stock actualizados. El agente muestra de nuevo el total y pide la confirmación antes de registrarlo.
- **Operaciones completadas.** Los registros, cambios, cancelaciones y solicitudes ya realizados se incluyen en el historial que recibe el modelo, para que no los repita.
- **Historial.** Los mensajes no se eliminan. Las demás llamadas a herramientas se conservan para auditoría y no se reenvían al modelo, de modo que los precios y el stock provengan siempre de una consulta actual.

# 5. Diseño del agente

## 5.1 Instrucciones

Las instrucciones se encuentran en `src/aplicacion/agente/prompt.js`. Su redacción sigue la guía de prompting de OpenAI: instrucciones breves y sin contradicciones, secciones delimitadas con etiquetas, criterios de uso de cada herramienta en su propia descripción y longitud de las respuestas controlada con el parámetro `verbosity`. Las reglas que el código ya garantiza (sección 5.3) no se repiten en el texto.

| Sección | Contenido |
|---|---|
| `<rol>` | Función del asistente y tareas que atiende |
| `<fuentes>` | Uso exclusivo de la información obtenida mediante herramientas y sugerencia de productos para trabajos o proyectos |
| `<sin_informacion>` | Frase obligatoria y registro de la consulta |
| `<pedidos>` | Pasos para tomar y registrar un pedido |
| `<postventa>` | Consultas, cambios, cancelaciones y solicitudes |
| `<estilo>` | Respuestas breves, trato cercano, texto plano y emojis |
| `<cliente>` | Faltas, abreviaturas, términos locales, notas de voz y saludo inicial |
| `<seguridad>` | Temas ajenos e intentos de manipulación |
| `<ejemplos>` | Cuatro casos representativos |
| `<datos_turno>` | Fecha, horario, cliente, resumen, pedido en curso, pedidos y productos consultados |

La parte fija ocupa unos 6 000 caracteres y es idéntica en todas las llamadas. `<datos_turno>` se envía aparte, como un mensaje previo al historial de la conversación. Así, un cambio en los datos no impide que OpenAI reutilice de su caché las instrucciones y las definiciones de las herramientas.

Cuando las palabras del cliente admiten una interpretación que el código puede resolver, como "cancelar" (pagar o anular) o "lo del primero" (la primera sugerencia de la conversación), se agrega una indicación breve después de su mensaje.

## 5.2 Respuestas obligatorias

| Situación | Respuesta |
|---|---|
| Primer contacto | "Hola, ¿en qué puedo ayudarte hoy?" |
| Información no disponible | "Por ahora no cuento con la información que solicitas, pero la consultaré y te responderé en cuanto disponga de los datos necesarios." |
| Tema ajeno a la ferretería | "Solo puedo ayudarte con consultas de la ferretería: productos, precios, pedidos, horarios y servicios. ¿En qué te ayudo?" |

Cuando solo una parte de la consulta carece de información, el agente responde la parte disponible y utiliza la frase obligatoria para el resto. Un producto inexistente en el catálogo se informa como sin stock. Ante un trabajo o proyecto ("quiero hacer un estante de metal"), el agente busca materiales y herramientas en el catálogo y sugiere hasta tres con su precio y utilidad, sin usar la frase obligatoria.

## 5.3 Reglas garantizadas por el código

- El registro, la modificación y la cancelación requieren confirmación explícita.
- Un pedido solo se registra o modifica si el último mensaje mostrado al cliente contenía el total exacto. Una respuesta que Messenger no entregó no cuenta como mostrada ni se incluye en el historial que recibe el modelo.
- Dar los datos de entrega o repetir el pedido no cuenta como confirmar: el cliente debe afirmarlo, por ejemplo con "sí", "dale" o "confirmo".
- Un pedido pendiente solo se anula si el último mensaje mostrado al cliente pidió confirmar la anulación e indicó su código. La pregunta "¿Quieres pagar tu pedido o anularlo?" no cuenta como confirmación.
- El agente no puede dar un número o una cuenta de pago que no figure en la base de conocimiento. Si el cliente lo pide, usa la frase obligatoria y registra la consulta.
- Un cambio de un pedido existente no puede registrarse como pedido nuevo.
- El mismo pedido no se registra dos veces en una conversación.
- Un reclamo adicional del mismo tipo sobre un pedido se agrega a la solicitud abierta, sin crear otra. Si el cliente no indica el pedido, se agrega a la solicitud abierta en las últimas 24 horas.
- Los productos se venden por unidades enteras. Ante una fracción, se pregunta la cantidad sin redondear.
- El stock se valida nuevamente dentro de la transacción, con bloqueo de filas.
- Solo se modifican o cancelan pedidos pendientes del mismo cliente.
- El horario de atención se evalúa en el código, con la zona horaria de Lima.
- Si el modelo utiliza la frase de información no disponible sin registrar la consulta, el sistema la registra.

# 6. Integración con Messenger

1. Crear una página de Facebook y una aplicación en Meta for Developers con el producto Messenger.
2. Registrar en `.env` el token de la página, el secreto de la aplicación y un token de verificación.
3. Exponer el servidor mediante una dirección HTTPS pública, por ejemplo con ngrok.
4. Configurar el webhook `https://<dirección>/webhook` con el mismo token de verificación.
5. Suscribir la página a `messages` y `messaging_postbacks`.

Mientras la aplicación se encuentre en modo de desarrollo, solo podrán utilizarla las cuentas con un rol asignado.

# 7. Atención posterior a la compra

| Solicitud del cliente | Acción del agente | Regla aplicada |
|---|---|---|
| Consultar un pedido o el historial | Muestra los cinco últimos pedidos, el total y las cantidades por estado. Uno más antiguo se busca por su código | Acceso limitado a los pedidos del cliente |
| Modificar un pedido | Verifica el stock, presenta el nuevo total y solicita confirmación | Solo pedidos pendientes. El stock se ajusta en una transacción |
| Anular un pedido | Solicita confirmación y anula | Solo pedidos pendientes. El stock se devuelve |
| Pagar un pedido ("¿cómo lo cancelo?, ¿a dónde yapeo?") | Informa el código, el total y los métodos de pago | "Cancelar" se interpreta por contexto como pagar o anular: el código reconoce las palabras claras y, si no alcanzan, se pregunta |
| Presentar un reclamo, una devolución o un cambio de dirección | Registra una solicitud y entrega su código | Requiere atención del personal |

El agente no ofrece reembolsos, plazos ni compensaciones, dado que no dispone de políticas al respecto.

# 8. Estimación de costos

Los importes se calculan con los precios publicados por OpenAI en diciembre de 2026 y son referenciales.

| Servicio | Unidad | Precio (USD) |
|---|---|---|
| `gpt-6-luna`, entrada | Millón de tokens | 0.10 |
| `gpt-6-luna`, entrada en caché | Millón de tokens | 0.01 |
| `gpt-6-luna`, salida | Millón de tokens | 0.50 |
| `text-embedding-3-small` | Millón de tokens | 0.02 |
| `gpt-transcribe` | Minuto de audio | 0.0045 |

En la última evaluación con el modelo real, los 26 escenarios y 69 turnos costaron USD 0.00953, es decir, aproximadamente USD 0.000138 por turno. En conversaciones más largas (51 turnos de punta a punta) el costo fue de USD 0.000153 por turno. El 93 % de la entrada se sirvió desde la caché de OpenAI, que se conserva unos minutos. Con clientes muy espaciados se aprovecha menos y el máximo, sin caché, sería de unos USD 20 al mes. Una nota de voz de veinte segundos agrega cerca de USD 0.0015.

| Concepto | Costo mensual estimado (USD) |
|---|---|
| OpenAI: 30 000 respuestas al mes, según los escenarios y las conversaciones largas | 4.1 a 4.6 |
| Servidor en la nube (2 vCPU y 4 GB) para la aplicación, MySQL, Qdrant y Redis | 20 a 40 |

El costo de OpenAI depende del volumen de mensajes. El del servidor es un alquiler fijo, independiente del uso, y corresponde a un proveedor de nube genérico. El detalle de la última ejecución se encuentra en `docs/GASTOS-PRUEBA.md`.

# 9. Pruebas

| Tipo | Cantidad | Alcance |
|---|---|---|
| Unitarias (`npm test`) | 48 | Firma, eventos, audios, agente, guardas, horario, cola, búsqueda y utilidades |
| Integración (`npm run test:integracion`) | 36 | MySQL, Qdrant y Redis reales, con OpenAI y Meta simulados |
| Escenarios (`npm run escenarios`) | 26 | Conversaciones con el modelo real |
| Messenger | Manual | Conversaciones reales en la página de prueba |

Las pruebas de integración se ejecutan con la cola en memoria y con Redis, y tres de ellas requieren Redis. Comprenden búsqueda, registro de pedidos, stock insuficiente, atención posterior a la compra, agrupación de mensajes, duplicados, notas de voz, resumen y continuidad de un pedido al día siguiente. También verifican la concurrencia y la recuperación ante fallos: compras simultáneas de la última unidad, cancelaciones simultáneas, operaciones cruzadas sobre los mismos productos, fallos de OpenAI, envíos rechazados por Messenger e interrupción del proceso a mitad de un turno.

Además, se ejecutaron pruebas de punta a punta con el modelo real: webhook firmado, cola, agente, base de datos y respuesta, con un simulador en lugar de la Send API. Incluyeron la compra, la cancelación, el historial de pedidos y la compra simultánea de la última unidad por dos clientes.

En Messenger se comprobaron el registro, la modificación y la cancelación de un pedido, la devolución del stock, la agrupación de mensajes, la transcripción de notas de voz, el registro de un reclamo y el rechazo de solicitudes ajenas o de acceso a pedidos de terceros. Las observaciones de redacción detectadas se corrigieron y se verificaron con el modelo real en una base de datos de prueba.

**Catálogo amplio.** Se repitieron las mediciones con 4 518 productos en una base de prueba:

| Medición | 10 productos | 4 518 productos |
|---|---|---|
| Búsqueda de un producto, completa | 0.45 s | 0.36 s |
| Producto más barato en MySQL | 1.3 ms | 1.2 ms |
| Costo por turno | USD 0.000138 | USD 0.000160 |

El tiempo de búsqueda no crece con el catálogo: casi todo corresponde a OpenAI y varía entre ejecuciones.

# 10. Limitaciones y mejoras futuras

- Incorporar el costo y el plazo de entrega, los datos para el pago y las políticas de garantía y facturación, actualmente no disponibles.
- Implementar un panel para que el personal gestione pedidos, consultas y solicitudes.
- Notificar al cliente los cambios de estado de su pedido.
- Registrar el interés del cliente por un producto sin stock y avisarle cuando se reponga. Dentro de las 24 horas posteriores a su último mensaje basta un mensaje normal. Fuera de ese plazo, Messenger exige Marketing Messages, con el permiso del cliente y la aprobación de Meta.
- Permitir la transferencia de la conversación a una persona.
- Interpretar imágenes de productos.
- Coordinar entre instancias los mensajes simultáneos de un mismo cliente recibidos por la API REST. En Messenger, la cola ya los procesa en orden.
- Proteger los datos personales: eliminar los mensajes antiguos después de un plazo definido, por ejemplo 90 días, cifrar el celular y la dirección, e informar al cliente que la conversación se guarda.
- Incorporar alertas para los turnos que agoten sus reintentos.
- Automatizar la evaluación de las respuestas del modelo.
