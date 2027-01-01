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

# v0.2: turnos y varios chats
Petición: cambiar fácil de sesión; nombre por cuenta y aspecto por personaje; **la misma oficina**, y cada
cambio de cuenta es un **cambio de turno**.
- **Personaje = cuenta.** `main` usa el inicio de sesión del equipo; los demás pueden tener cuenta propia en su
  carpeta (`CLAUDE_CONFIG_DIR`, método oficial). El historial se comparte con un enlace, para poder pasar un chat de turno.
- **Chats en pestañas**, en paralelo. Cada uno recuerda quién lo atiende; al cambiar a uno de otra persona hay cambio de turno.
- **Pasar un chat a otra cuenta pregunta siempre** antes de enviar el historial, aunque no se conozca alguna de las cuentas.
- Si el chat está trabajando, elegir a otra persona abre un chat nuevo en vez de interrumpirlo.
- Descartado: una oficina por personaje (el usuario pidió una sola).

# v0.4: el día es tu uso
- El sol recorre la ventana según el uso de 5 horas: 0 % amanece, 100 % es de noche. Sin datos del plan (clave de API), sigue la hora local.
- Límite de 5 h o semanal agotado → la persona se va a casa; al renovarse, vuelve. Con uso extra activo se queda haciendo horas extra.
- Televisor y medidor: 5 h y semana, por cuenta. Datos: `get_usage` (experimental, sin coste) + `rate_limit_event` de cada respuesta.
- Un chat cortado por el límite **no se reanuda solo**: se ofrece «Continuar», porque gasta uso y puede cambiar archivos.

# v0.5: una conversación, como el chat oficial
- Se retiran Bitácora/Bandeja y la tira del monitor: mensajes, acciones y respuestas van en una sola línea de tiempo, lo nuevo abajo.
- La respuesta se escribe en vivo. Las acciones se pliegan y muestran el cambio o la entrada/salida.
- Chats anteriores: botón de historial con búsqueda. Al retomar se reconstruyen también las acciones.
- Los mensajes internos de Claude Code no se muestran como si los hubiera escrito el usuario.
- La escena se puede redimensionar con un tirador.

# v0.6: funciones del chat oficial y descansos
- Comandos, skills y modelos salen del propio Claude Code (`src/catalog.ts`); la consulta no ejecuta hooks ni arranca MCP.
- Adjuntos: imágenes reducidas a 2000 px; el resto se menciona por ruta. El archivo abierto viaja con las etiquetas `ide_*` y se oculta en el historial.
- Sin voz: un panel web del editor no tiene acceso al micrófono.
- Descansos en `src/webview/breaks.ts`: 8 s sentado, 14 s de actividad, sin repetir hasta agotar la lista. Cualquier mensaje los corta.

# v0.7: descanso durante acciones largas
- Una acción de Claude en marcha más de 10 s (sin contar las de ayudantes) activa `Remote` (`breaks.ts`): descansos con el móvil en un soporte. Al terminar, 1,7 s de aviso con ✓ o ✗ y vuelve a su sitio. Un permiso o una parada lo cortan al momento.
- El móvil es solo un dibujo; no activa Remote Control de Claude Code.
