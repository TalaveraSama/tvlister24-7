# v2.6.71-rc.3 — TS principal, HLS secundario

Versión de prueba para servidor separado. No cambia latest estable.

- Instalar o actualizar selecciona TS como valor global una sola vez; guarda el valor anterior en ts_primary_previous_output. Reinicios posteriores respetan los cambios del administrador.
- Las líneas con preferencia inherit siguen TS. Las preferencias HLS explícitas por línea se conservan.
- La API Xtream anuncia TS primero y HLS segundo para las líneas TS/global; no obliga a una aplicación a cambiar su formato guardado.
- Las listas sin output explícito usan TS, incluyendo canales 24/7. HLS sigue disponible por output=hls y URLs .m3u8. No se cambia el contenedor VOD.
- Incluye entrega TS continua y limpieza de rc.2.

No convierte una URL .m3u8 guardada en TS, no prohíbe HLS, ni implementa fallback automático. Seleccionar MPEG-TS en Smarters y volver a descargar listas antiguas. Las líneas explícitamente HLS deben editarse a TS o heredar si se desea aplicarles esta política. Canales virtuales 24/7 sin motor pueden requerir activar motor para TS. Límites de HLS y servidores edge documentados en RC anteriores permanecen.

Validación local: 33 pruebas aprobadas, sintaxis y build. Sin prueba con televisores reales. Probar con cinco reproducciones TS, cambios de canal y rechazo de sexta sin expulsar las anteriores. Una remultiplexación por espectador consume recursos aunque no transcodifica.

Instalación explícita: `tvlister-admin release v2.6.71-rc.3` tras backup. Interrumpe brevemente reproducciones. No desinstalar ni limpiar base.
