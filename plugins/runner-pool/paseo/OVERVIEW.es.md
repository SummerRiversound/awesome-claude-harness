# Runner Pool

Cuando varias sesiones de Claude Code ejecutan pruebas, comprobaciones de tipos y compilaciones a la vez, cada una toma todos los núcleos que puede: el ordenador se bloquea, las pruebas agotan el tiempo y las sesiones reintentan, lo que lo empeora. El plugin de Claude Code runner-pool lo resuelve poniendo esos comandos en cola para que compartan los núcleos y enviando las comprobaciones grandes a otros ordenadores a los que llegas por ssh (sus nodos).

Este plugin muestra ese reparto en Paseo: qué ejecuciones ocupan las ranuras de comprobación en este Mac y en cada nodo, qué espera en la cola y cuándo debería empezar, y cómo fueron las ejecuciones la última semana. Las pestañas Procesos, Puertos y servicios y Docker, y la CPU y la memoria de este Mac, funcionan también sin runner-pool.

![La vista general: dos ejecuciones en espera, las ranuras y gráficos de este Mac, dos nodos con las ranuras llenas y la cola con cuándo debería empezar cada ejecución](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/overview.png)

## Configuración

- El plugin de Claude Code [runner-pool](https://github.com/SummerRiversound/awesome-claude-harness/tree/main/plugins/runner-pool) en la máquina que ejecuta el daemon de Paseo, con Python 3. Su propia configuración sube el límite de tiempo de Bash de Claude Code (`BASH_MAX_TIMEOUT_MS`) para que una ejecución en cola pueda esperar y aun así terminar.
- El daemon de Paseo en macOS. Los nodos usan Linux.
- Pone en cola lo que ejecutan las sesiones de Claude Code, mediante un hook de Claude Code. Los comandos de otros agentes, como Codex, no pasan por la cola, aunque aparecen en la pestaña Procesos.
- El plugin busca runner-pool en la caché de plugins de Claude Code (bajo `CLAUDE_CONFIG_DIR` si está definido, si no en `~/.claude`) o en el PATH. Si lo instalaste en otro sitio, pon su ruta en `RUNNER_POOL_BIN`. Si no lo encuentra, la vista general explica cómo conseguirlo y dónde buscó.
- Los nodos se listan en `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` apunta a otro lugar), uno por línea como `<host ssh> [slots=N] [workers=N]`; `runner-pool --add-node <host ssh>` añade uno. El plugin vuelve a leer ese archivo en cada muestreo, así que un nodo añadido o quitado aparece sin reiniciar.

## Qué muestra

Todo en el idioma de la app: English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch o Français. Pasa el puntero sobre una barra o ranura (o tócala) para ver su proyecto, comando, espera, tiempo de ejecución y resultado.

**Vista general**

- Una frase arriba con lo que importa ahora, como ejecuciones esperando mientras hay ranuras de nodo libres o qué nodo no responde, junto con la espera típica y el porcentaje de ejecuciones en nodos de la última hora.
- Este Mac: CPU, memoria, swap y disco ahora (pulsa uno para ver barras por núcleo, el desglose de memoria, el swap o el volumen), las ranuras ocupadas por las ejecuciones que las tienen y la CPU y la memoria en 3 minutos, 15 minutos o una hora.
- Una tarjeta por nodo: su estado, CPU y memoria, sus ranuras y la CPU en el rango elegido. Pulsa una tarjeta para abrir el panel completo de ese nodo.
- La cola en orden, cuánto lleva esperando cada ejecución y cuándo debería empezar: un rango según lo que suelen tardar las ejecuciones de delante y qué ranuras se liberan antes. Una ranura en ejecución muestra el tiempo restante del mismo modo, y una franja fina indica cuánto lleva (por el porcentaje de pytest o los archivos de prueba terminados de vitest cuando la salida lo dice, si no por su tiempo habitual).
- Los últimos quince minutos por máquina: una línea punteada para la espera de cada ejecución y una barra para su ejecución, con borde rojo si falló.
- Clic derecho o mantener pulsada una ejecución en espera para cancelarla, o una ranura en ejecución para detenerla. Ambas cosas piden confirmación dos veces, y el plugin comprueba de nuevo que el proceso sigue siendo esa ejecución, es tuyo y es un envoltorio de runner-pool antes de enviar nada.

**Ejecuciones**: todo el registro (hasta una semana), con filtros por máquina, tipo, resultado y proyecto y una búsqueda en el comando, el proyecto y la nota. Ejecuciones por franja de tiempo y máquina, la espera p50 y p90, los fallos, el tiempo de ejecución y la espera por tipo y por proyecto, las esperas más largas y cada ejecución en una tabla ordenable con su comando completo.

![La pestaña Ejecuciones: ejecuciones por media hora y máquina, esperas y fallos, y luego por tipo, por proyecto y las esperas más largas](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/runs.png)

**Procesos**: quién usa la CPU y la memoria de este Mac o de un nodo, dividido por agente de Paseo (el `PASEO_AGENT_ID` del entorno del proceso o de su padre; solo se lee ese id), ejecución de runner-pool, Paseo, el sistema y el resto. El menú de un proceso dice qué es y puede detenerlo (TERM, y KILL si ignoró TERM), siempre con confirmación; los procesos de Paseo, del sistema y de otros usuarios no se pueden detener. Una ejecución cuyo envoltorio terminó pero cuyos procesos de prueba o compilación siguen vivos aparece como restos, con un botón que los detiene.

**Puertos y servicios**: qué escucha en este Mac o en un nodo, agrupado por para quién trabaja y con quién puede conectarse a cada puerto. Los puertos de contenedores nombran el contenedor, y un puerto que runner-pool reenvía por ssh entre este Mac y un nodo se marca en ambos lados. El menú de un puerto abre o copia `localhost:<puerto>` o detiene el proceso.

**Docker**: contenedores por proyecto de compose con estado, puertos, CPU, memoria y tiempo activo; registros, iniciar, detener, reiniciar y eliminar; uso de disco con lo recuperable, eliminar contenedores detenidos o imágenes sin etiqueta, e imágenes por tamaño. Los volúmenes nunca se tocan y nada ejecuta `prune -a`. Si el motor está parado en este Mac, un botón abre Docker, OrbStack o Rancher Desktop.

## Qué lee y qué envía

La parte del daemon ejecuta `runner-pool --status --json` y lee el registro de ejecuciones de runner-pool en `~/.cache/runner-pool/runs.jsonl`, cada cinco segundos con la pantalla abierta y cada 15 segundos solo para la fila de la barra lateral. Muestrea este Mac y cada nodo cada cinco segundos mientras se miran los gráficos y cada 30 segundos en otro caso, cada nodo por su propia conexión ssh abierta, así que un nodo lento no retrasa a otro. El historial de los gráficos vive en la memoria del daemon y empieza vacío tras un reinicio.

Solo ejecuta runner-pool, `ps`, `lsof`, `ss` y `docker`, y no envía nada a ningún sitio. Solo envía señales a una ejecución que cancelas o detienes, o a un proceso o contenedor sobre el que actúas. Solo se conecta a los hosts del archivo de nodos.
