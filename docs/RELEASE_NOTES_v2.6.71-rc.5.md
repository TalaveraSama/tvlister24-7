# v2.6.71-rc.5 — supervisión de entrega TS por cliente

Pre-release para pruebas, no actualización automática de producción.

- Activa TCP_NODELAY y keepalive en entregas TS supervisadas.
- Supervisión por respuesta: 20 s máximos sin primer dato, 20 s sin nuevos datos escritos y 10 s con backpressure sin drain. Se cierra solo la respuesta afectada; su limpieza libera cupo y recursos.
- No reinicia un canal compartido porque un cliente vaya lento. No garantiza reconexión automática: depende del reproductor.
- El remux limita explícitamente probesize 5 MB/analyzeduration 4 s. Son límites de sonda, no garantía de arranque en cuatro segundos.
- El remux espera el evento close (stdio cerrado) en lugar de exit para no terminar la respuesta antes de drenar stdout.
- Conserva TS principal, monitoreo desactivado por defecto y mejoras anteriores.

## Alcance
La supervisión de directo se instala tras admitir MPEG-TS. El helper remux también la instala de forma idempotente. No cubre todas las rutas VOD, portales o servidores edge independientes. Detecta escritura al socket, no decodificación en pantalla; no puede reparar una fuente que envía imágenes congeladas o timestamps defectuosos. No es failover ni recuperación transparente del origen.

El búfer del reproductor de 10 segundos se conserva; no es caché HTTP/Cloudflare. Si el origen deja de entregar, tras agotarse ese búfer aún puede haber pausa hasta que cierre el watchdog y el reproductor reconecte.

42 pruebas automatizadas y build aprobados. Remux aún probado con proceso simulado, sin televisión real ni test de carga. Probar 15–30 minutos con mismo canal, cliente y búfer; confirmar TTFF, pausas/reconexiones y uso de CPU antes de producción.

Actualizar en staging: `tvlister-admin backup && tvlister-admin release v2.6.71-rc.5`. Reinicia servicio. Mantener las otras sesiones cuando una nueva supera cupo sigue siendo requisito; no se cambian sus límites.
