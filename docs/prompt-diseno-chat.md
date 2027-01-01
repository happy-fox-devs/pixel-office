Diseña la interfaz del chat de **Pixel Office**, un panel lateral para editores de código (VS Code y Antigravity). Quiero un diseño propio y reconocible, que no parezca el chat de Claude, ChatGPT, Copilot ni una plantilla genérica.

## Qué es
Una extensión para programar con Claude. En lugar de hablar con un chat anónimo, le escribes a un personaje de pixel art que trabaja en una oficina isométrica. Tus mensajes le llegan como correos y su animación muestra lo que hace de verdad: lee archivos, edita, usa la terminal, llama a ayudantes que trabajan en su propia oficina. Cada cuenta es una persona distinta y cambiar de cuenta es un cambio de turno. El día en la ventana de la oficina avanza con el uso del plan: amanece en 0 % y anochece al agotarlo.

La usa un desarrollador durante horas, con el código al lado. Debe tener carácter, pero leerse rápido y no cansar.

## Qué diseñas y qué no
- **Diseña:** todo lo que rodea a la escena: pestañas, conversación, tarjetas, menús, cuadro de escribir y los elementos superpuestos a la oficina.
- **No rediseñes** la oficina ni el personaje. Ya existen: lienzo de 272 × 206 píxeles ampliado sin suavizado. Usa la captura adjunta como referencia o deja un hueco con esa proporción.
- Colores de la escena, para que el chat pertenezca al mismo mundo: noche `#2a2340`, tinta `#3a3350`, papel `#fff8e7`, madera `#c68d59` y `#7f4a2c`, verde azulado `#4b8f88`, coral `#e0654a`, amarillo `#ffd35a`, verde `#6fcf7f`, azul `#6ab7ff`, rojo `#ef5350`.

Decide tú la idea visual que une todo y explícala en dos o tres frases. Puedes partir de la oficina, el correo, los turnos o el papeleo, o proponer algo mejor. El pixel art puede aparecer en detalles; los textos largos y el código deben usar una letra normal y cómoda.

## Estructura, de arriba abajo
1. **Pestañas de chats.** Cada una: retrato pixelado de la persona, título recortado, indicador de estado y cerrar. Estados: en reposo, trabajando, necesita tu respuesta, respuesta sin leer. Al final, «Chat nuevo» y «Chats anteriores».
2. **Escena de la oficina**, con tres elementos encima:
   - Letrero «En turno» con retrato y nombre; abre la lista de personas.
   - Rótulo con lo que hace el personaje: «Editando src/login.js», «Necesito tu respuesta», «En casa hasta 18:40».
   - Medidor de uso: 5 horas y semana, con barra y porcentaje. Normal, alto desde 70 % y crítico desde 90 %.
3. **Borde arrastrable** para cambiar la altura de la escena.
4. **Conversación**, con lo más reciente abajo, y un botón flotante «Ir a lo último» al subir.
5. **Tarjeta de pregunta**, cuando la hay, fija encima del cuadro de escribir.
6. **Cuadro de escribir.**

## Elementos de la conversación
- **Mensaje mío:** texto, imágenes adjuntas y versión recortada si es largo.
- **Respuesta de Claude:** texto con formato: títulos, listas, tablas, citas, enlaces, código en línea y bloques de código con «Copiar». También mientras se está escribiendo.
- **Acción:** verbo y objeto («**Leyendo** src/login.js»), archivo en el que se puede pulsar, resumen del resultado («4 líneas», «+5 −1») y detalle desplegable. Estados: en marcha, bien, mal, rechazada. Variantes:
  - Edición, con las líneas quitadas y añadidas.
  - Terminal, con comando y salida.
  - Lectura o búsqueda, web, lista de tareas, manual o skill.
  - **Encargo a un ayudante:** retrato del ayudante, tarea, lo que hace ahora mismo («Ejecutando npm test · 20 s») y «Ver su oficina». Sus acciones no se mezclan con esta conversación: viven en su propia ventana.
  - Acción con la etiqueta «sin animación».
- Las acciones son lo que más se repite, a veces 30 seguidas. Deben ocupar poco y poder recorrerse de un vistazo.
- **Memoria del proyecto** (solo aparece si está instalada):
  - «Memoria lista: 12 recuerdos».
  - «Consultó 2 recuerdos», con cada recuerdo, su tipo (convención, decisión, trampa, patrón, preferencia, referencia, corrección, estado) y aviso si puede estar desactualizado.
  - «Guardó un recuerdo», y su variante «Falta tu aprobación».
  - «3 archivos sin auditar», con el botón «Enviar a auditar».
  - «Enviando a auditar»: el auditor es un ayudante más, con su propia oficina, y su informe al terminar.
- **Separadores:** «Conversación resumida para liberar espacio», «Detenido», cambio de turno.
- **Estado en marcha:** «Pensando… 12 s», «Trabajando… 1 min 5 s», «Escribiendo…», «Esperando tu respuesta».
- **Errores:** general, sin iniciar sesión (botón «Iniciar sesión») y límite del plan (botón «Continuar»).
- **Chat vacío:** retrato, «Claude espera tu correo» y una línea de ayuda.

## Ventana de ayudantes
Claude puede encargar trabajo a otros agentes, a veces varios a la vez. Cada uno es otro personaje con su propia oficina. Se ven en una ventana superpuesta al chat, que no tapa las tarjetas de pregunta ni el cuadro de escribir. Tiene dos vistas:
- **Mapa de ayudantes:** árbol con el personaje principal arriba y sus ayudantes debajo; un ayudante puede tener otros. Cada fila: retrato, tarea, qué hace ahora, modelo, tiempo, tokens y estado. Pulsar una abre su oficina.
- **Oficina del ayudante:**
  - Cabecera con volver, tarea y cerrar.
  - Datos: estado, tiempo, tokens, modelo, tipo de ayudante y si trabaja en segundo plano.
  - Su escena de pixel art, con la misma proporción que la principal, otro personaje y otro color de alfombra, y su rótulo de actividad.
  - Su conversación completa: el encargo recibido, sus acciones, sus mensajes y su informe final.
  - Botón «Detener ayudante» mientras trabaja.
- Estados: trabajando, terminó, falló y detenido. Muestra el mapa con uno, con cuatro en paralelo y con uno anidado.

## Tarjetas de pregunta
Interrumpen el trabajo, así que deben notarse enseguida.
- **Permiso:** «¿Me das permiso? Editando src/login.js», motivo, quién lo pide si es un ayudante, vista del cambio o comando, campo «Opcional: dile qué hacer en su lugar» y botones «Permitir», «Rechazar» y «Permitir siempre: …». Este último puede ser largo.
- **Plan:** plan con formato, campo de comentarios, «Aprobar plan» y «Seguir planeando».
- **Preguntas:** una o varias, de opción única o múltiple, con descripción por opción, «Otra respuesta», «Responder» y «No responder».
- **Cambio de cuenta:** «¿Ana continúa este chat con su cuenta?», «Continuar con la cuenta actual» y «No enviar».

## Cuadro de escribir
- Campo que crece, con el texto «Escribe un correo…».
- Fila de etiquetas: archivo abierto en el editor (se puede activar o desactivar), archivos adjuntos y miniaturas de imágenes, con botón para quitarlos.
- Barra: adjuntar, comandos, modelo y esfuerzo («Opus Alto»), reloj de caché («49m», que cambia cuando queda poco), modo de permisos y enviar. Si hay ayudantes trabajando, un botón con cuántos («2 ayudantes») que abre el mapa. Mientras trabaja aparece detener.
- Estados: vacío, con texto, enfocado, trabajando y arrastrando un archivo encima.
- Menús que se abren hacia arriba:
  - Comandos y skills, con nombre, descripción y filtro al escribir `/`.
  - Archivos al escribir `@`.
  - Adjuntar.
  - Modelo y esfuerzo, en grupos y con la opción actual marcada.
  - Modo: Manual, Aceptar ediciones, Plan y Auto, cada uno con su explicación.

## Otros paneles
- **Chats anteriores:** búsqueda y lista agrupada en Hoy, Ayer, Esta semana y Más antiguos.
- **Cambio de turno:** personas con retrato, nombre, cuenta y uso de 5 horas y semana con hora de renovación; «Iniciar sesión», «Editar» y «Contratar a alguien».
- **Editar personaje:** vista previa, nombre, piel, peinado, color de pelo, sudadera, pantalón, accesorio y cuenta; «Guardar», «Al azar», «Cancelar» y «Despedir».

## Restricciones técnicas
- Ancho habitual de 300 a 480 px. Debe funcionar desde 260 px sin desplazamiento horizontal y aprovechar bien 700 px.
- Tema oscuro y claro. Define los colores como variables CSS, porque después se conectarán a los del editor.
- HTML y CSS puros, con el JavaScript mínimo para la demostración. Sin frameworks, CDN, imágenes remotas ni fuentes externas: la extensión los bloquea. Iconos en SVG dentro del propio archivo.
- Contraste AA, foco de teclado visible, estados que no dependan solo del color y respeto a «reducir movimiento».
- Movimiento breve y solo cuando comunique un cambio. La oficina ya se mueve.
- Textos en español, tal como aparecen aquí.

## Qué entregar
1. La idea visual en dos o tres frases.
2. Un único archivo HTML que funcione, con el panel a 400 px y una conversación realista: mi mensaje, consulta de la memoria, lectura, edición con cambios, comando fallido y luego corregido, encargo a un ayudante, respuesta con código y aviso de archivos sin auditar.
3. En la misma página, debajo, todos los demás estados y paneles de esta lista, cada uno con su nombre. No omitas ninguno.
4. El panel principal también en tema claro y a 280 px.
5. Las variables de color, tipografía, espacios y bordes, reunidas al principio del CSS.

Usa datos inventados. Antes de entregar, revisa que no falte ningún elemento, que nada se corte a 280 px y que el resultado no pudiera confundirse con otro asistente.
