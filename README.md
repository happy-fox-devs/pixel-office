# Pixel Office

**Un personaje de pixel art trabaja en su oficina mientras hablas con Claude.** Recibe tus mensajes como correos y se mueve según lo que Claude hace de verdad: lee, edita, ejecuta, llama a ayudantes y, cuando no hay trabajo, descansa.

*A full chat panel for VS Code where a pixel art character acts out what Claude is doing. It runs your own installed Claude Code. The interface is in Spanish for now; English is next.*

![La oficina en marcha](docs/oficina.gif)

> **Beta.** Proyecto independiente, sin relación con Anthropic ni respaldo suyo.

## Instalar
1. Instala [Claude Code](https://code.claude.com/docs/en/setup) e inicia sesión una vez con `claude`. Pixel Office usa esa instalación y esa sesión.
2. Descarga `pixel-office.vsix` de la [última versión](https://github.com/happy-fox-devs/pixel-office/releases).
3. En tu editor: paleta de comandos → **Extensions: Install from VSIX…**
4. Abre una carpeta de proyecto y pulsa la cara del personaje, en la barra de pestañas o en la barra lateral.

Requiere VS Code 1.104 o un editor derivado equivalente. Para colocarla con un botón en la barra derecha hace falta la 1.106.

## Qué puedes hacer
![Chat, oficina de un ayudante y personajes](docs/chat.png)

- **Chatear:** varios chats en pestañas, respuestas en vivo, historial, imágenes, `@archivos`, comandos y skills con `/`. `Alt+1`…`Alt+9` cambia de chat.
- **Decidir:** permisos, planes y preguntas aparecen en el chat. Modos Manual, Aceptar ediciones, Plan y Auto con `Mayús+Tab`.
- **Usar lo tuyo:** tus plugins, MCP, hooks, reglas y `CLAUDE.md` funcionan sin configurar nada.
- **Ver a los ayudantes:** cada agente tiene su personaje y su oficina. Entra a recoger su carpeta y vuelve a entregar el informe en mano.
- **Controlar las tareas:** el botón junto al modelo lista ayudantes, comandos y vigilantes en segundo plano, con su salida en vivo y «Detener».
- **Seguir tu uso:** el día de la oficina es tu límite de 5 horas. Al agotarlo anochece y el personaje se va a casa hasta que se renueva.
- **Crear personajes:** elige nombre y aspecto, y cambia quién atiende cada chat.

### Control remoto
El botón del móvil, o `/remote-control`, conecta el chat con la app de Claude y [claude.ai/code](https://claude.ai/code). Escanea el código o abre el enlace. El trabajo se sigue haciendo en tu equipo, así que el editor y el chat deben quedar abiertos.

Necesita una sesión iniciada con una cuenta de Claude de pago; no sirve una clave de API. En equipos y empresas, un administrador debe permitirlo. Más detalles en la [documentación de Claude Code](https://code.claude.com/docs/en/remote-control).

## Los descansos
![Los 20 descansos](docs/descansos.png)

Sin trabajo, el personaje pasa de 1 a 3 minutos en su puesto y luego descansa un rato. Hay 20 descansos, unos más probables que otros; el parque sale un 4 % de las veces. Si una acción tarda más de 20 segundos también descansa, con el móvil a la vista, y vuelve cuando le avisa.

Para verlos todos: **Pixel Office: Ver todas las animaciones**. Con «reducir movimiento» en el sistema, las escenas cambian pero los dibujos quedan quietos.

## Ajustes
| Ajuste | Para qué |
|---|---|
| `pixelOffice.rest` | Porcentaje del tiempo libre que descansa (12 por defecto; 0 = nunca) |
| `pixelOffice.sound` | Sonido al recibir mensajes o pedir permiso |
| `pixelOffice.side` | Barra izquierda o derecha |
| `pixelOffice.editorButton` | Botón en la barra de pestañas |
| `pixelOffice.claudePath` | Ruta de Claude Code, si no lo encuentra |

## Privacidad
- Pixel Office no tiene servidores, cuentas ni telemetría. Tus mensajes van a Anthropic a través de tu Claude Code, con sus condiciones.
- Si activas el control remoto, la conversación de ese chat se comparte también con claude.ai. Está apagado hasta que lo enciendes, chat por chat.
- No lee ni guarda tus claves. Del archivo de configuración de Claude Code solo toma tu correo, para mostrarlo, y el identificador de la cuenta, para avisarte antes de continuar un chat que empezó con otra.
- Guarda en tu editor los personajes, los chats abiertos, el último uso conocido y tus preferencias.
- Claude sabe qué archivo o selección tienes abierto. Pulsa su etiqueta, sobre el cuadro de escribir, para no compartirlo.

## Memoria del proyecto
Si la carpeta usa [agent-recall](https://github.com/happy-fox-devs/agent-recall), aparece un mueble con sus recuerdos, y el personaje va a consultarlos, guardarlos y ordenarlos. Sin ella, nada cambia.

Los gaps de `docs/GAPS.md` (lo que falta o falla) se ven como notas en la pizarra: rojas los P0, naranjas los P1, amarillas los P2 y azules los P3. Las moradas son mejoras para más adelante.

## Colaborar
`npm install` y después:
- `npm test`: pruebas rápidas.
- `npm run test:e2e`: abre un editor real con un Claude Code de mentira; no usa cuenta ni gasta uso.
- `npm run package`: comprueba todo y genera `pixel-office.vsix`.

Cuando una acción no tiene animación, el chat muestra **sin animación: X**. Para añadirla:
1. `src/protocol.ts`: añade el nombre a `Anim`.
2. `src/webview/office.ts`: dibújala en `ACTS` (lugar, pose y efectos).
3. `src/webview/main.ts`: añade su texto en `CAPTION`.
4. `src/actions.ts`: asígnala a la herramienta. Si es un descanso, ponle su probabilidad en `src/webview/breaks.ts`.

## Licencia
[MIT](LICENSE) para el código de Pixel Office. El paquete incluye el SDK de Anthropic y otras bibliotecas con sus propias condiciones: [avisos](THIRD_PARTY_NOTICES.md).
