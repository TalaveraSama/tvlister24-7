# v2.6.70

- Corrección del actualizador: `tvlister-admin update` y `release` usan el release publicado, no una rama histórica. Conserva directorio y puerto; cancela si falla el respaldo previo.
- Salida preferida por línea: global, HLS o TS. No bloquea protocolos pedidos explícitamente por una app; no convierte VOD ni 24/7.
- Pantalla FFmpeg con guía copiar/transcodificar y ajustes técnicos agrupados como avanzados.
- Sesiones locales identificadas independientemente de IP, rechazo de nuevas sesiones al alcanzar el cupo sin reemplazar las activas, propagación HLS y limpieza TS al cerrar la respuesta.

## Límites importantes de sesiones
No es todavía un control universal por aparato: cambio de canal sin conservar el identificador puede ocupar temporalmente otro cupo; HLS inactivo caduca en 120 segundos. URLs internas compartidas comparten sesión. No garantiza conteo distribuido en edges ni seguimiento de redirecciones a proveedores. Rutas adicionales y compatibilidad de reproductores requieren validación real. Véase docs/SESIONES_REPRODUCCION.md. No cambia automáticamente los límites contratados.

## Actualización
Crear backup antes de actualizar. Instalaciones con el antiguo comando update deben usar `tvlister-admin release v2.6.70` o el instalador adjunto a este release. No desinstalar. Verificar VERSION al terminar.

Validación: compilación de producción, sintaxis Node y shell, y 23 pruebas de resolución de salida, sesiones SQLite, propagación HLS e interfaz. No equivale a pruebas con televisores reales.
