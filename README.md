# Pixel Office (para Claude Code)

Trabaja con Claude Code sin un chat: un personaje en una oficina isométrica recibe tus mensajes como
correos, y su animación sigue lo que Claude está haciendo de verdad.

## Instalar
1. Instala [Claude Code](https://code.claude.com/docs/en/setup) e inicia sesión una vez con `claude`.
   Si no está, la extensión intenta usar la copia que trae la extensión oficial.
2. En Antigravity o VS Code: paleta de comandos → **Extensions: Install from VSIX…** → `pixel-office.vsix`.
3. Abre una carpeta de proyecto y pulsa la cara del personaje en la barra de pestañas del editor, o el icono de la barra lateral.
4. Para ponerla al otro lado, usa el botón de la cabecera del panel o «Pixel Office: Mover a la barra derecha / izquierda».

## Usar
- **Chats en pestañas:** `+` abre otro y trabajan en paralelo. El cuadrito indica si trabaja (amarillo), si te necesita (coral) o si hay respuesta sin leer (azul). `Alt+1`…`Alt+9` cambia de chat.
- **Turnos:** el letrero «En turno» abre la lista de personas. Cada una tiene nombre, aspecto y cuenta de Claude; elegir otra hace el cambio de turno. Si el chat está trabajando, la otra persona empieza uno nuevo.
- **Contratar:** crea un personaje con otra cuenta (se abre una terminal para iniciar sesión) o con la misma.
- **Conversación:** mensajes, acciones y respuestas en orden, lo nuevo abajo. Despliega una acción para ver su cambio o su salida. Los archivos se abren con un clic.
- **Chats anteriores:** botón del reloj, arriba a la derecha, con búsqueda. Al abrir uno puedes continuarlo.
- **Tamaño de la oficina:** arrastra el borde entre la oficina y el chat; doble clic lo restablece.
- **Cuadro de escribir:** `/` muestra comandos y skills, `@` menciona archivos, `+` adjunta; también puedes pegar o arrastrar imágenes. El nombre del modelo abre modelo y esfuerzo.
- **Reloj:** lo que queda de caché en ese chat. Escribir antes de que acabe gasta mucho menos uso; cada respuesta lo reinicia. Desaparece al caducar, al cambiar de modelo o de cuenta.
- **Archivo abierto:** Claude sabe qué archivo o selección tienes en el editor. Pulsa su etiqueta para no compartirlo.
- **Modos:** Manual, Aceptar ediciones, Plan y Auto; `Mayús+Tab` los cambia. Tus reglas de Claude Code también se aplican.
- **Skills, plugins, MCP, hooks y CLAUDE.md:** los de tu Claude Code, sin configurar nada. `/plugin`, `/permissions`, `/hooks` y `/agents` se abren en la terminal. Un personaje con otra cuenta comparte skills, agentes, comandos y CLAUDE.md, pero no plugins, MCP personales ni ajustes.
- **Descansos:** sin trabajo, el personaje alterna ratos en su puesto con 13 descansos al azar: café 14 %, móvil 12 %, videojuego 11 %, estirar y mirar por la ventana 10 %, pelota y regar 8 %, pizza 7 %, guitarra 6 %, bailar 5 %, siesta 4 %, fumar 3 % y **parque 2 %**. `pixelOffice.rest` fija qué parte del tiempo libre descansa (50 por defecto; 0 = nunca). Las probabilidades están en `src/webview/breaks.ts`.
- **Acciones largas:** si una pasa de 10 segundos también descansa, con el móvil a la vista, y vuelve cuando le avisa. Con «reducir movimiento» en el sistema cambia de actividad igual, con dibujos quietos.
- **Segundo plano:** si Claude deja un comando o un ayudante en marcha y termina su respuesta, el personaje descansa con normalidad. Al acabar un comando le llega un mensaje al móvil; si está trabajando, el móvil vibra en la mesa con ✓ o ✗ sin interrumpirlo. Siempre queda anotado en el chat.
- **Tareas:** el botón «2 tareas», junto al modelo, lista los ayudantes y los comandos y vigilantes en segundo plano. Al abrir uno se ve el comando, su salida en vivo (los últimos 8 KB) y «Detener tarea». Las terminadas quedan en la lista hasta cerrar el chat o recargar la ventana.
- **Ayudantes:** cada agente al que Claude encarga trabajo tiene su personaje y su oficina. Entra a recoger su carpeta y vuelve a entregar el informe en mano, con una ✗ roja si falló. Si llegan varios, hacen cola. «Ver su oficina», en la acción que lo llamó, abre su ventana con su conversación, tiempo, tokens y «Detener ayudante». El botón de tareas, junto al modelo, abre el mapa con todos. También funciona en chats anteriores mientras Claude Code conserve su conversación.
- **Otra cuenta:** al pasar un chat a otra cuenta, pregunta antes de enviar su historial.
- **Comandos:** «Pixel Office: Ver todas las animaciones», «Chat nuevo», «Detener».
- **Ajustes:** `pixelOffice.claudePath`, `pixelOffice.sound`, `pixelOffice.rest`, `pixelOffice.side`, `pixelOffice.editorButton`.

## Aspecto
El panel tiene su propia paleta (papel, madera y noche) y sigue el modo claro u oscuro del editor. En alto contraste usa los colores del editor. Los colores están al principio de `media/office.css`; el diseño original, en `docs/diseno-chat.html`.

## Uso del plan
- **El día es tu uso de 5 horas:** amanece en 0 %, atardece al acercarse al límite y es de noche al agotarlo. Entonces la persona se va a casa y vuelve cuando se renueva. Si se agota la semana, no vuelve hasta que se renueve la semana.
- **Televisor y medidor:** 5 horas (5H) y semana (7D). Pulsa el medidor para ver cada cuenta y sus horas de renovación; también sale en la barra de estado.
- Un chat cortado por el límite no se reanuda solo: aparece «Continuar». Con uso extra activo, la persona se queda trabajando de noche.
- Se consulta al abrir, después de cada respuesta y cada 5 minutos con el panel visible; no gasta uso. Con clave de API no hay límites de plan y el día sigue tu hora local.

## Memoria del proyecto (agent-recall)
Si la carpeta tiene [agent-recall](https://github.com/happy-fox-devs/agent-recall), aparece su mueble con un nodo por recuerdo (hasta nueve). Se detecta al instalarla o quitarla, sin reiniciar. Sin ella, nada cambia.
- **Consulta automática:** cuando un mensaje coincide con algún recuerdo, el personaje va a la memoria y el chat muestra cuáles usó. Si no coincide nada, no hace nada.
- **Guardar, ordenar y retirar recuerdos:** animación propia para `write`, `verify`, `gc`, `supersede` y los demás comandos. «Falta tu aprobación» no cuenta como fallo.
- **Cambios sin auditar:** se apilan hojas junto al mueble. Cuando la memoria lo recuerda, «Enviar a auditar» ejecuta `/audit`; nunca se lanza solo.
- **Auditor, archivista y trabajadores de `/autopilot`:** vienen a recoger el encargo, trabajan en su oficina y vuelven con el informe.
- **Nodos grises:** la memoria existe, pero sus hooks no están instalados para Claude Code. Instálala con `--agent claude` o `--agent all`; con solo `--agent antigravity`, Claude no la consulta.

## Cuentas
Cada cuenta adicional vive en su propia carpeta (`CLAUDE_CONFIG_DIR`). Comparte con la principal el historial, la memoria de los proyectos,
las skills, los agentes, los comandos y `CLAUDE.md`. No comparte `settings.json` (reglas de permisos, hooks), plugins ni servidores MCP.
Dos chats en la misma carpeta pueden editar los mismos archivos: repárteles tareas distintas.

## Añadir una animación
Cuando una acción no tiene animación, la bitácora muestra **sin animación: X**. Para añadirla (o pedírsela a Claude en esta carpeta):
1. `src/protocol.ts`: añade el nombre a `Anim`.
2. `src/webview/office.ts`: dibújala en `ACTS` (lugar, pose y efectos).
3. `src/webview/main.ts`: añade su texto en `CAPTION`; `src/webview/director.ts`: su duración mínima, si hace falta.
4. `src/actions.ts`: asígnala a la herramienta en `LOOKS`.

## Desarrollo
`npm install`, y después `npm run package` comprueba tipos, pasa las pruebas y genera `pixel-office.vsix`.

Proyecto personal no oficial, sin relación con Anthropic.
