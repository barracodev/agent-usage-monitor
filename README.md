# Agent Usage Monitor

Widget flotante para Windows que muestra cuánto llevas usado de tus límites de **Claude** y **Codex**.

- **Cápsula:** siempre visible y arrastrable, con el porcentaje usado de la sesión de cinco horas de cada proveedor. Si se agota la cuota semanal, la muestra en su lugar.
- **Detalle:** un clic despliega las columnas de cada proveedor con porcentaje, cuenta atrás y hora local de reinicio. El switch «Sesión | Semanal» cambia de ventana.
- **Ajustes:** muestran u ocultan cada proveedor. Uno oculto deja de consultarse.

El widget usa cristal nativo y adapta su contraste al fondo. Se muestra o se cierra desde su icono en la bandeja y, instalado, arranca con Windows.

## Requisitos

- Windows 10 2004 o posterior, x64.
- [Claude Code](https://code.claude.com/docs/en/getting-started), [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) o ambos, con la sesión iniciada.

Los ejecutables no están firmados, así que SmartScreen puede mostrar un aviso.

## Fuentes y privacidad

- **Claude:** un proceso local de Claude Code recibe solo las peticiones de control `initialize` y `get_usage`. No se envían prompts al modelo. `get_usage` es experimental y puede cambiar con una actualización de Claude Code.
- **Codex:** `account/rateLimits/read` del `codex app-server` oficial. Se observa si cambian los archivos de sesión locales para saber cuándo volver a consultar, sin leer su contenido.
- La app no lee ni guarda credenciales, chats ni títulos: cada CLI usa su propia sesión para consultar a su servicio. No usa API keys ni créditos extra, y no envía telemetría propia.
- En disco solo guarda la posición del widget y qué proveedores se muestran. Los porcentajes viven en memoria.

## Actualización de los datos

- Claude se consulta cada minuto. Codex, cada 15 segundos y poco después de que cambie una sesión local.
- Si una lectura falla, el último dato se conserva atenuado, con su antigüedad. Pasados cinco minutos se marca como `Stale`.
- Un dato ausente se muestra como «—»; nunca se inventa un 0 %.

## Desarrollo

Requiere Node.js 22 o posterior.

```bash
npm install
npm start
npm test
npm run check
npm run test:visual
npm run dist
```
