# v2.6.71-rc.1 — prueba de cambio de canal TS

Pre-release opt-in. No reemplaza latest estable automáticamente.

- Solicitudes de directo MPEG-TS esperan hasta 2 segundos si el cupo está lleno. Solo adquieren un cupo si se libera realmente; nunca expulsan una conexión existente. Mantiene el límite configurado por línea.
- Cierre de respuesta TS libera registro y recursos upstream/suscripciones. No se confunde el cierre de lectura de la petición HTTP con el fin de la reproducción.
- Pruebas de admisión, concurrencia, cancelación y limpieza de respuesta, además de pruebas previas.

## Alcance y advertencias
No resuelve cambios de canal HLS de aplicaciones que no conservan sesión. Tampoco permite observar el cierre de vídeo redirigido a proveedores ni garantiza límites distribuidos en edges. Una app que tarde más de dos segundos en cerrar su canal anterior puede recibir rechazo. Validar en modo proxy/motor local, primero con una línea de prueba y salida TS explícita. Preferir TS en get.php no obliga a las apps Xtream a usarlo: seleccionarlo también en el reproductor.

## Prueba de aceptación pendiente en instalación real
Con cinco reproducciones TS activas: cambiar repetidamente de canal cerrando el anterior; las otras cuatro deben continuar. Abrir una sexta y verificar rechazo sin desconexiones. Repetir con IP compartida y distintas redes. Verificar liberación al apagar cliente. No hay validación con televisores reales en el entorno de desarrollo.

Actualizar explícitamente con `tvlister-admin release v2.6.71-rc.1` después de backup. El instalador reinicia servicio y puede interrumpir las reproducciones existentes. No desinstalar ni limpiar datos.
