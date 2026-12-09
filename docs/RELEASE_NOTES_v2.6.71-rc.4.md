# v2.6.71-rc.4 — endurecimiento TS y monitoreo opt-in

Prueba en staging, no promoción a latest estable. No garantiza resolver pausas de fuente o decodificador.

## TS
- Limpieza de suscriptores pendientes: no pueden volver a añadirse tras desconectar.
- Finalización idempotente de lectura de segmentos, cierre de lectura activa al detener tailer y descarte de cola antigua si retrocede la secuencia del manifiesto.
- Limita a 2 MiB la cola de cada respuesta de feed compartido. Un cliente lento que la exceda se desconecta para reconectar; no se descartan paquetes TS ni se bloquean los demás.
- Remux por espectador: genpts/discardcorrupt, muxdelay/muxpreload 0 y flush_packets 1. No se usa nobuffer ni se recodifica. Estos parámetros no reparan todos los timestamps corruptos ni una fuente congelada.
- Un búfer de reproductor de 10 segundos es distinto de caché HTTP. No se impone ni modifica ese ajuste del cliente.

## Monitoreo F1
Opt-in TVLISTER_MONITOR_ENABLED=1; respaldo consistente antes de crear metrics_minute. Recolección host/conexiones y endpoints admin summary/series. Desactivado por defecto; no altera reproducción ni reinicia workers. Sin historial/kick/UI nuevos. Detalles en docs/PLAN_MONITOREO_XUI.md.

## Validación
40 pruebas automatizadas y build aprobados. Tailer probado con archivos reales temporales; remux probado con proceso simulado. Sin validación FFmpeg/televisores reales ni medición de CPU bajo carga. Probar mismo canal/dispositivo con caché del reproductor en 10 s; verificar pausas, latencia y cinco cambios de canal antes de producción.

Actualizar explícitamente tras backup: tvlister-admin release v2.6.71-rc.4. Reinicia servicio; no desinstalar ni limpiar base. Mantiene TS principal/HLS secundario de rc.3 y sus limitaciones.
