# Control de sesiones de reproducción (en preparación)

El límite se obtiene de `lines.max_connections`: configurar 5 en la línea permite cinco sesiones contabilizadas, independientemente de su IP. No modifica masivamente los cupos contratados.

Cada petición inicial recibe un identificador aleatorio de 192 bits. Las playlists HLS de reproducción propagan `_session` en variantes, segmentos y atributos URI; las listas de catálogo get.php no se etiquetan. Las peticiones con la misma sesión renuevan su registro incluso si cambia la IP. Una sesión nueva al alcanzar el cupo se rechaza sin borrar o sustituir registros existentes. Las sesiones TS permanecen activas por heartbeat y liberan su registro al cerrar la respuesta (no al terminar de leer la petición HTTP). Una respuesta que comparte sesión con otra no debe borrar su registro hasta cerrar la última respuesta adjunta.

La sesión es un identificador portador: compartir una URL ya etiquetada comparte sesión, no demuestra identidad física del aparato. Los reproductores deben abrir la URL inicial sin copiar enlaces internos etiquetados a otros equipos.

Limitaciones pendientes de validación antes de publicar:
- El cambio de canal de apps externas que no conservan el identificador puede ocupar temporalmente otro cupo. Las sesiones HLS abandonadas expiran con la ventana existente de 120 segundos.
- Las redirecciones a proveedores externos no permiten observar cuándo termina una reproducción: para control continuo hay que entregar vídeo por el proxy/motor del panel.
- El conteo es local a la base de datos de esta instancia, no un límite distribuido entre servidores edge con bases independientes.
- Revisar las rutas de WebTV firmada, timeshift, VOD remoto y portales que no atraviesen el middleware de playlists antes de afirmar cobertura general.
- Pendiente prueba con televisores/aplicaciones reales, HLS cifrado y reconexiones. No publicado ni instalado remotamente.

Pruebas automatizadas: `node --test tests/playback-session.test.mjs`. Ejecutan la función real de registro extraída del módulo contra SQLite en memoria: cinco sesiones (incluidas tres con la misma IP y canal), rechazo de sexta de misma/distinta IP sin modificar filas, cambio de IP, liberación de cupo y propagación/idempotencia HLS. No son pruebas HTTP integrales.
