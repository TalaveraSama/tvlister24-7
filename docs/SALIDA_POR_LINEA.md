# Salida preferida por línea

Usuarios y dispositivos → crear/editar línea → Salida preferida de la línea.

Valores: heredar configuración global (por defecto para todas las líneas existentes), HLS o MPEG-TS.

La migración añade `lines.preferred_output` sin cambiar datos anteriores. Las API de creación y edición validan el valor y conservan la preferencia al editar otros campos.

En `/get.php`, prioridad: parámetro `output` explícito, preferencia de línea, ajuste global. `m3u8` se normaliza a HLS. No es una restricción de autorización: no bloquea las rutas TS/HLS y no cambia `allowed_output_formats` anunciado a las apps Xtream. Las apps que eligen explícitamente su formato conservan ese comportamiento. No convierte VOD ni cambia su contenedor; los canales 24/7 conservan su salida HLS existente.

Esto no implementa restricciones de protocolos tipo XUI ni modifica el conteo de sesiones. Tampoco cambia automáticamente enlaces guardados en clientes: hay que regenerar la lista sin `output` explícito para usar la preferencia.

Validación: `node --test tests/line-output.test.mjs tests/all-admin-pages.test.mjs tests/modal-behavior.test.mjs`, `npm run build`, `node --check server/index.js` y `git diff --check`.

Estos cambios requieren publicación y actualización del servidor; no se aplican remotamente desde este repositorio.
