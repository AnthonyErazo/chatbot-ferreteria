# Gasto de la última prueba con OpenAI

Prueba del 18/12/2026 con el código actual: 26 escenarios y 69 turnos (`npm run escenarios`). Modelo `gpt-6-luna`, razonamiento `low` y verbosidad `low`.

| Dato | Valor |
|---|---|
| Escenarios correctos | 26 de 26 |
| Gasto total | USD 0.00953 |
| Gasto por turno | USD 0.000138 |
| Tiempo total | 170 s (2.5 s por turno) |
| Tokens de entrada por turno | 6 316 |
| Entrada servida desde la caché | 93 % |

Los tokens son los que devolvió OpenAI en cada llamada y el costo se calcula con los precios de `scripts/costos.js`. El monto oficial es el que muestra el panel de uso de OpenAI. MySQL, Qdrant y Redis corrieron en Docker local, sin costo.

## Proyección

A ese ritmo, 30 000 respuestas al mes cuestan alrededor de USD 4.1 en OpenAI. En conversaciones más largas (prueba de punta a punta del mismo día, 51 turnos, USD 0.0078) el gasto sube a USD 0.000153 por turno, unos USD 4.6 al mes. A eso se suma el servidor, que es un alquiler fijo (USD 20 a 40 al mes).

La proyección supone mensajes frecuentes: OpenAI conserva su caché unos minutos. Con clientes muy espaciados se aprovecha menos. Sin ninguna caché, el máximo sería de unos USD 20 al mes.

## Lo que no mide la prueba

- Notas de voz: cerca de USD 0.0015 por cada 20 segundos de audio.
- Resúmenes de conversación: uno cada 20 mensajes, con un costo similar al de un turno.
- El servidor.

## Cómo repetirla

1. `docker compose up -d` y `npm run db:init`.
2. Con `OPENAI_API_KEY` en `.env`, ejecutar `npm run escenarios`.
3. El reporte se guarda en `reportes/` (no se sube al repositorio). Al terminar, actualizar este archivo con la nueva ejecución.
