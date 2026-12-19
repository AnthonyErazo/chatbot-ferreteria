# Chatbot de atención al cliente para ferretería (Messenger + IA)

Asistente conversacional para Messenger que responde dudas de productos, servicios y horarios, toma pedidos de varios productos verificando stock y atiende la postventa (estado, cambios, cancelaciones, reclamos y devoluciones). Está construido como un **agente con herramientas**: el modelo de OpenAI decide por sí mismo cuándo consultar la base vectorial (Qdrant) o MySQL antes de responder.

**Stack:** Node.js 22, Express 5, OpenAI Responses API (function calling), embeddings `text-embedding-3-small`, MySQL 8.4, Qdrant, Redis + BullMQ, Meta Messenger Platform.

El diseño completo (arquitectura, flujo de comunicación, base de datos, API, instrucciones del agente, costos y diagramas) está en [`docs/DOCUMENTACION.md`](docs/DOCUMENTACION.md), y en Word y PDF en la misma carpeta. Este archivo solo explica cómo ejecutarlo.

## Requisitos

- Node.js 22 o superior
- Docker Desktop (para MySQL, Qdrant y Redis en local)
- Una API key de OpenAI
- Para Messenger: una página de Facebook, una app de Meta y una URL HTTPS pública (por ejemplo ngrok)

## Puesta en marcha

```bash
npm install
cp .env.example .env          # completa OPENAI_API_KEY y cambia las claves
docker compose up -d          # MySQL, Qdrant y Redis
npm run setup                 # crea las tablas, carga productos y genera los embeddings
npm run chat                  # prueba el bot por consola
npm run dev                   # levanta la API en http://localhost:3000
```

Probar la API sin Messenger:

```bash
curl -X POST http://localhost:3000/api/v1/chat \
  -H "Content-Type: application/json" -H "x-api-key: <API_KEY>" \
  -d '{"usuario_id": "ana", "mensaje": "hola, tienen cemento?"}'
```

## Conectar Messenger

1. En developers.facebook.com crea una app con el producto Messenger y vincúlala a tu página.
2. Copia en `.env` el token de la página (`META_PAGE_ACCESS_TOKEN`), el App Secret (`META_APP_SECRET`) y define un `META_VERIFY_TOKEN`.
3. Expón el servidor: `ngrok http 3000`.
4. Registra el webhook `https://<tu-url>/webhook` con el mismo verify token y suscribe la página a `messages` y `messaging_postbacks`.
5. Escríbele a la página desde una cuenta con rol en la app.

## Endpoints

Las rutas están descritas en la sección 4.1 de la documentación. Las de `/api/v1` requieren la cabecera `x-api-key`. Las listas se piden por páginas: `GET /api/v1/productos?pagina=2&limite=20`.

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor con recarga automática |
| `npm run setup` | `db:init` + `vectores:indexar` |
| `npm run db:init -- --reset` | Borra y recrea las tablas (solo desarrollo) |
| `npm run chat [usuario]` | Chat por consola con el modelo real |
| `npm run escenarios` | 26 conversaciones de prueba contra el modelo real para revisar el prompt |
| `npm test` | Pruebas unitarias |
| `npm run test:integracion` | Pruebas de punta a punta con MySQL y Qdrant reales, con OpenAI y Meta simulados. Usan una base aparte (`<MYSQL_DATABASE>_pruebas`), creada con `MYSQL_ROOT_PASSWORD`, y Redis solo si se define `REDIS_URL_PRUEBAS` |

## Estructura

```
src/
├── dominio/          reglas del pedido, horario y respuestas obligatorias
├── aplicacion/       casos de uso y agente (una herramienta por archivo)
├── infraestructura/  MySQL, Qdrant, OpenAI, Redis y Messenger
├── interfaces/       API REST y webhook
├── compartido/       errores y utilidades
└── config/           variables de entorno y logger
```

La justificación de esta organización está en la sección 2.3 de la documentación.
