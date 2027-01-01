# Pixel Office: diseño y plan (aprobado)

**Intención.** Trabajar con Claude Code sin un chat: un personaje en una oficina isométrica
de pixel art recibe cada mensaje como correo y su animación sigue lo que Claude hace de verdad.

**Objetivos.** Ver de un vistazo qué está pasando; leer respuestas completas en una bandeja;
continuar chats anteriores; decidir permisos; poder añadir animaciones después.
**Fuera de alcance (v1).** Varios personajes, varias conversaciones a la vez, adjuntar imágenes.
**Anti-objetivos.** Saltarse permisos; animaciones que mientan o retrasen el trabajo; enviar un
historial con otra cuenta sin preguntar.

## Enfoques considerados
1. **Panel propio sobre el Agent SDK + el CLI instalado (elegido).** Control total de la interfaz.
2. Panel acompañante que observa la extensión oficial con hooks: más simple, pero conserva el chat.
3. Three.js/low-poly: cámara libre, pero más peso y más trabajo por animación. Se eligió pixel art.

## Piezas
| Pieza | Responsabilidad |
|---|---|
| `src/actions.ts` | Herramienta → animación, texto de bitácora y contenido de pantalla (puro) |
| `src/session.ts` | Conversación con Claude Code: mensajes, permisos, cuenta, detener (sin `vscode`) |
| `src/locate.ts` | Encontrar el ejecutable `claude` |
| `src/extension.ts` | Integración con el editor |
| `src/webview/director.ts` | Cola de animaciones: duración mínima, compresión, prioridad de preguntas (puro) |
| `src/webview/office.ts` | Escena, personaje y registro de animaciones |
| `src/webview/main.ts` | Bitácora, bandeja, monitor, tarjetas de permiso, caja de texto |

## Decisiones de implementación
- La bitácora es inmediata; la animación puede ir un poco por detrás y se acelera si se acumula.
- Herramienta desconocida → gesto genérico + marca «sin animación: X».
- No se ofrece el modo que omite permisos. No funciona en carpetas no confiables.
- El arte se dibuja por código: sin imágenes externas ni licencias.

## Plan
1. Lógica pura + pruebas (`actions`, `director`, `locate`). 2. `session` + pruebas con un SDK falso.
3. Escena. 4. Interfaz. 5. Integración y empaquetado `.vsix`. 6. Prueba real y capturas.
