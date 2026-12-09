# v2.6.71-rc.2 — entrega TS real y liberación desde admisión

Versión de prueba, no promoción a estable.

## Corrección concreta
Una petición live `.ts` podía recibir una playlist si la fuente era HLS. En ese recorrido el cierre del reproductor no liberaba un socket TS continuo porque nunca existió. Ahora:
- Directo TS local fuerza entrega por el panel en lugar de redirigir al proveedor (salvo selección previa de edge).
- Fuentes HLS por extensión o Content-Type se remultiplexan con FFmpeg `-c copy -f mpegts` a la respuesta del cliente.
- Se registra la limpieza de TS al admitirlo, incluso si el cliente abandona durante la conexión al origen o falla la respuesta.
- Al cerrar la respuesta se termina su proceso remux, con SIGKILL de respaldo tras 2 segundos; no se terminan procesos de otros clientes.
- Canales 24/7 con manifiesto local entregan TS continuo al solicitar `.ts`.
- Conserva espera acotada de 2 segundos por un cupo libre, sin sustituir conexiones por IP.

## Alcance
No resuelve cambio de canal HLS de aplicaciones sin continuidad de sesión. Tampoco arregla rutas edge con bases independientes ni garantiza todos los proveedores/códecs. Se debe seleccionar TS en la app y verificar `video/mp2t` y datos TS, no solo la extensión. Un remux por espectador implica consumo adicional de procesos, red y memoria, aunque no recodifica vídeo. Requiere FFmpeg instalado y compatible con los códecs fuente.

31 pruebas automatizadas aprobadas y compilación correcta. Pruebas del remux usan proceso simulado: no se dispone de FFmpeg ni televisores reales en este entorno. Necesita prueba real de cinco cambios de canal y sexto reproductor antes de promover a estable.

Actualizar tras backup: `tvlister-admin release v2.6.71-rc.2`. Reinicia servicio. No desinstalar. Las sesiones HLS abandonadas anteriores pueden seguir ocupando cupo durante su ventana de 120 segundos; cerrar apps y esperar esa ventana antes de la prueba TS.
