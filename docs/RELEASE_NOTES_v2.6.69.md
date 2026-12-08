# TVLister 24/7 v2.6.69

## Panel administrativo renovado

- Navegación por roles y grupos, búsqueda de secciones y menú adaptable a móvil.
- Diseño compartido de los 15 destinos administrativos: dashboard, streams,
  VOD/series, canales 24/7, líneas/dispositivos, bouquets/categorías, resellers,
  servidores/seguridad, EPG/mensajes, cabeceras, Flussonic, ingesta, FFmpeg,
  importación XUI y códigos de acceso.
- Formularios, tablas y ventanas unificados; foco de teclado, Escape por ventana
  superior y restauración del foco. Protección de cambios sin guardar en bouquets.
- Login renovado; WebTV conserva su interfaz de cliente independiente.
- Carga diferida de pantallas y reproductor, estados de carga y recuperación de
  errores de renderizado. Bundle principal reducido de unos 763 kB a unos 20 kB.

## Retiro de WK2500 — cambio incompatible

Se elimina el módulo WK2500/CATV, su motor y sus comandos específicos. Las rutas
`/api/wk2500/*` responden HTTP 410. Las instalaciones nuevas no crean sus tablas;
las actualizadas conservan los datos históricos sin reactivar emisores.

**Flussonic 23.12 independiente, cabeceras y FFmpeg siguen disponibles.**
Si quedaron salidas UDP en un Flussonic externo, deben revisarse en ese servidor:
esta actualización no reconfigura equipos remotos. El pacer Rust/JS permanece
como componente experimental aislado, no como módulo WK2500 operativo.

## Verificación y actualización

33 pruebas automatizadas del panel aprobadas, además de regresiones de
balanceadores, géneros TMDB, paginación VOD y pacer. Compilación de producción
correcta. No se ha realizado revisión visual en navegador real ni pruebas contra
equipos externos durante esta sesión.

Antes de actualizar, haga un respaldo de la base de datos y de su configuración.
El paquete conserva los contratos de API de las funciones no retiradas.
Consulte `docs/REDISENO_PANEL.md` para alcance, límites y detalles de migración.
