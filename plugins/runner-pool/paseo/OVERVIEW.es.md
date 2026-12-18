# Runner Pool

Muestra cómo las sesiones de Claude Code de este equipo comparten su CPU mediante el plugin runner-pool.

## Cómo funciona

El lado del daemon muestrea este Mac y cada nodo cada cinco segundos mientras se leen los gráficos de la pantalla, y cada 30 segundos cuando nadie los ha leído durante un minuto. Cada nodo se lee por su propia conexión ssh mantenida abierta (unos 50 ms por lectura) y de forma independiente, así que un nodo lento o inaccesible no retrasa a los demás.

El lado del daemon ejecuta `runner-pool --status --json` y lee el registro de ejecuciones que runner-pool guarda en `~/.cache/runner-pool/runs.jsonl`, cada cinco segundos mientras la pantalla está abierta y cada 15 segundos solo para la fila de la barra lateral; las lecturas dentro de un margen de tres segundos comparten una misma ejecución.

## Configuración

Necesita el plugin runner-pool de Claude Code, de awesome-claude-harness, en la máquina del daemon (macOS o Linux).

Los nodos son los otros ordenadores a los que runner-pool envía las comprobaciones grandes, en cualquier cantidad: se pueden conectar un equipo de escritorio y dos portátiles. Se enumeran en `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` apunta a otra ruta), uno por línea con el formato `<host ssh> [slots=N] [workers=N]`; `runner-pool --add-node <host ssh>` añade uno. El plugin vuelve a leer ese archivo en cada muestreo, así que un nodo añadido o quitado aparece sin reiniciar.

## Qué muestra

En el idioma de la app: English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch o Français. Pasa el cursor sobre una barra o una ranura (toca, en pantallas táctiles) para ver su proyecto, comando, espera, tiempo de ejecución y resultado.

- Una frase arriba que dice qué importa ahora, por ejemplo ejecuciones en espera mientras hay ranuras de nodo libres, o qué nodo no responde.
- Cuatro números: en ejecución, en espera, la espera habitual y la parte de ejecuciones que fueron a los nodos durante la última hora.
- El panel de este Mac: CPU, memoria, swap y disco ahora (toca uno para ver las barras por núcleo, el desglose de la memoria, el swap o el volumen), las ranuras de comprobación ocupadas por las ejecuciones que las usan, y la CPU y la memoria durante 3 minutos, 15 minutos o una hora. Al señalar un gráfico, una línea guía recorre todos con los valores de ese momento.
- Una tarjeta compacta por nodo, con su host ssh, hasta cuatro por fila (una en un teléfono): su estado, su CPU y memoria ahora, sus ranuras de comprobación (pasa el cursor sobre una ranura para ver la ejecución; clic derecho o mantén pulsado para cancelarla o detenerla) y la CPU en el intervalo elegido; un nodo que no responde lo indica. Pulsa una tarjeta para abrir el panel completo de ese nodo, igual que el de este Mac, debajo de su fila; púlsala de nuevo para cerrarlo. Un solo nodo se abre por sí mismo.
- La cola en orden, la espera de cada ejecución como una barra, y cuándo debería empezar: un intervalo estimado a partir de cuánto suelen tardar las ejecuciones que van delante (el mismo comando en ese proyecto; si no, el mismo tipo en él; si no, el mismo tipo en cualquier proyecto) y de qué tokens y ranuras de nodo se liberan primero, contando las ranuras de todos los nodos que responden como un único grupo. Una ranura en ejecución muestra su tiempo restante del mismo modo; pasa el cursor para ver en qué se basa la estimación. Una franja fina en la parte inferior de una ranura en ejecución muestra cuánto lleva: sólida cuando su salida lo indica (el porcentaje de pytest, o los archivos de prueba de vitest terminados frente a los archivos que cubre la ejecución, leídos del archivo donde el comando escribe su salida), tenue cuando solo compara el tiempo transcurrido con el tiempo habitual. En una ejecución de vitest, runner-pool añade un reporter silencioso propio junto a los de la ejecución, que cuenta los archivos de prueba terminados sea cual sea el reporter que vea la sesión; una ejecución cuyos reporters no puede identificar (su configuración los define, o se inicia mediante pnpm o yarn) muestra la franja basada en el tiempo.
- Los últimos quince minutos por equipo: una línea punteada para la espera de cada ejecución y luego una barra para su ejecución, con borde rojo si falló.
- Haz clic derecho o mantén pulsada una ejecución en espera de la cola (o su botón ⋯) para cancelarla, o una ranura en ejecución para detenerla; ambas piden confirmación dos veces. El plugin comprueba de nuevo en ese momento que el proceso sigue siendo esa ejecución, que es tuyo y que es un wrapper de runner-pool antes de enviar nada.

La pestaña Ejecuciones lee todo el registro de ejecuciones (hasta una semana) cada 30 segundos mientras está abierta:

- Filtros por equipo (este Mac o cualquier nodo), tipo, resultado y proyecto, y una búsqueda en el comando, el proyecto y la nota; todos los gráficos y listas los siguen.
- Ejecuciones por intervalo de tiempo divididas por equipo (este Mac en gris, cada nodo con su propio color según el orden del archivo de nodos), la espera p50 y p90, y los fallos, con una única línea guía a través de los tres gráficos.
- Tiempo de ejecución y espera por tipo y por proyecto (ordenables), y las mayores esperas.
- Todas las ejecuciones en una tabla ordenable; pulsa una para ver su comando completo registrado, su carpeta, su nota y sus tiempos, y copiar el comando.

El historial de diez minutos lo guarda el daemon a partir de las lecturas, así que empieza vacío tras un reinicio.

La pestaña Procesos muestra los procesos de este Mac o de un nodo (elegido por su host ssh), leídos cada cinco segundos mientras la pestaña está abierta:

- Quién usa la CPU y la memoria, en dos barras divididas por agente de Paseo (el `PASEO_AGENT_ID` del entorno de un proceso o del de su padre; solo se lee ese id), ejecución de runner-pool (su tipo y proyecto, y el agente que la inició), Paseo, el sistema operativo y el resto. Pasa el cursor sobre una parte para ver sus procesos principales; púlsala para filtrar la tabla.
- Los procesos: columnas ordenables, búsqueda por nombre, comando o PID, chips de filtro, 50 filas cada vez.
- El menú de un proceso (pulsar, clic derecho o pulsación larga): qué es (su propietario, si está arrancando, en un pico, ocupado todo el tiempo o reteniendo memoria, y si ha salido del árbol de su agente), detenerlo con TERM y forzar la detención con KILL cuando TERM se ha ignorado. Cada acción pide confirmación; Paseo, el sistema y los procesos de otros usuarios no se pueden detener. El daemon comprueba de nuevo, en ese momento, que el PID sigue siendo el mismo proceso.
- Una ejecución cuyo wrapper de runner-pool ha terminado pero cuyos procesos de pruebas o de compilación siguen activos aparece como sobrante, con un botón que los detiene.

La pestaña Puertos y servicios muestra qué escucha en este Mac o en un nodo, leído cada cinco segundos mientras la pestaña está abierta:

- Aplicaciones en ejecución: cada proceso que escucha, agrupado según para quién trabaja (agente, ejecución de runner-pool, contenedor, Paseo, el sistema), con sus puertos como chips coloreados según quién puede alcanzarlos (todas las interfaces, una interfaz o solo esta máquina).
- Todos los puertos en una tabla ordenable con búsqueda y un filtro de ámbito; los enlaces IPv4 e IPv6 de un mismo proceso son una sola fila. El puerto publicado de un contenedor nombra al contenedor; un puerto que runner-pool reenvía por ssh entre este Mac y un nodo se marca en ambos lados.
- El menú de un puerto: abrir o copiar `localhost:<port>`, qué es el proceso, y detenerlo, con la misma confirmación y las mismas comprobaciones que la pestaña Procesos.

La pestaña Docker muestra los contenedores, el uso de disco y las imágenes de este Mac o de un nodo, cada diez segundos mientras está abierta:

- Contenedores agrupados por proyecto de compose (Testcontainers y los iniciados a mano, aparte), con su estado, imagen, puertos publicados (pulsa uno para verlo en Puertos), CPU, memoria y tiempo activo.
- El menú de un contenedor: registros (últimas 200 líneas, copiar, actualizar), iniciar, detener, reiniciar, eliminar uno detenido; el daemon comprueba en ese momento que el id sigue nombrando el contenedor que viste.
- El uso de disco por tipo con lo que se puede recuperar, la eliminación de contenedores detenidos o de imágenes sin etiqueta, y las imágenes por tamaño con las que no tienen etiqueta marcadas. Los volúmenes nunca se tocan y nada ejecuta `prune -a`.
- Cuando el motor está detenido en este Mac, un botón abre Docker, OrbStack o Rancher Desktop, el que esté instalado. `docker` se busca en el PATH y en los lugares de instalación habituales.

Solo lee archivos locales y ejecuta runner-pool, `ps`, `lsof`, `ss` y `docker`; no envía nada a ninguna parte, y solo envía señales a una ejecución que cancelas o detienes o a un proceso que detienes. Revisar un nodo abre una conexión ssh con él, que también lleva las señales de detención que confirmas; solo se conecta a los hosts del archivo de nodos.
