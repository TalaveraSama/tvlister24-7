# Revisión del análisis y blueprint de laboratorio

Los documentos adjuntos son referencia de diseño y afirmaciones del laboratorio, no evidencia de pruebas ejecutadas desde este repositorio. No se han contactado los servidores citados ni incorporado sus credenciales/URLs de reproducción.

## Decisiones
- Se conserva Node + SQLite, el rediseño administrativo actual y TS principal. No añadir Nginx ni copiar PHP o librerías de interfaz completas.
- No expulsar la reproducción más antigua: contradice el requisito de preservar las conexiones activas y rechazar la nueva al superar cupo.
- HMAC autentica, no cifra; no poner fuentes ni contraseñas en payloads que se pretendan opacos.
- El modelo por canal compartido es un objetivo posterior: no reemplazar en esta fase los remux TS existentes por espectador.
- El repositorio fuente ya está disponible. No solicitar claves SSH ni acceso a producción para implementar F1.
- WK2500 no se reintroduce aunque figure en el inventario histórico.

## F1 implementada, opt-in
`TVLISTER_MONITOR_ENABLED=1` al iniciar el servidor activa el módulo. Desactivado por defecto, sin esquema ni temporizadores nuevos si no se habilita. Si falla el backup/migración, se desactiva monitoreo sin detener reproducción.

Antes de crear `metrics_minute`, snapshot consistente mediante VACUUM INTO en `data/backups/before-monitor-*.db` con permisos 0600. No se copia SQLite/WAL manualmente. Operación síncrona de inicio: probar tiempo/espacio en staging con una base grande. Si ya existe la tabla no vuelve a respaldar/migrar.

Recolector: muestra de CPU por deltas, RAM, disco y contadores de red cada 30 s; transacción de agregados cada 60 s. Conexiones excluyen filas de más de 120 segundos según la política existente, sin eliminarlas. Una fila por métrica/minuto/servidor; solo servidor local id=1. CPU de primera muestra y métricas no disponibles se omiten, no se inventan ceros. Red en bytes/s del host, puede incluir interfaces virtuales y no representa solo tráfico IPTV. Disco del volumen de la BD; no necesariamente volumen de los vídeos.

Retención: conexiones agregadas 30 días, host 7 días. Limpieza indexada por antigüedad durante cada flush, no un cron diario. No recopila IPs, contraseñas, fuentes, nombres de usuarios ni tokens en las métricas.

Endpoints (requireAuth + requireAdmin, no-store):
- GET /api/monitor/summary: conexiones total/HLS/TS, líneas total/estado active, streams total/estado running. Son estados de BD, no prueba de que un worker entregue vídeo. Scope local.
- GET /api/monitor/series?metric=conn_total&range=24h: range 1h/24h/7d/30d; servidor solo 1. Métricas conn_total/conn_hls/conn_ts/cpu/ram/disk/net_in/net_out. Límite 43201 puntos. Consultas inválidas 400. Flag apagado 404 después de autenticación.

## Pendiente (no anunciado como terminado)
Historial de sesiones y eventos, auditoría/login, métricas remotas/por canal, endpoint kick y sus pruebas, UI y gráficos. F1 no implementa tablas vacías para aparentar eventos que aún no se capturan. No se cambian rutas públicas, autorización de reproducción ni procesos FFmpeg desde el monitor.

No se ha medido el objetivo de <2% CPU, ni carga de 500 clientes, Lighthouse o televisores reales. Fases posteriores deben validar esos umbrales en staging. No se publicó release ni se modificó ningún servidor.

Pruebas: `node --test tests/monitoring.test.mjs` cubre opt-out, backup fallido, snapshot WAL, permisos, idempotencia, conteos, upsert, retención y HTTP local. El montaje admin se verifica estructuralmente; falta prueba integral con JWT real.

Las correcciones TS pendientes anteriores están en archivos separados y deben probarse/publicarse por separado; no forman parte del recolector F1.
