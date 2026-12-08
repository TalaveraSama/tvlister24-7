# Panel moderno: navegación y retiro de WK2500

## Cambios realizados

- Nueva estructura visual compartida: sidebar fija en escritorio, menú móvil,
  grupos desplegables, búsqueda por sección, breadcrumbs y cuenta del operador.
- Grupos: General, Contenido, Clientes y servicio, Infraestructura, Administración.
- Sólo destinos existentes: no se muestran botones de funciones aún no desarrolladas.
  Películas/series, bouquets/categorías y líneas/dispositivos siguen compartiendo
  sus pantallas actuales hasta separar sus contratos y formularios.
- Permisos: admin ve sus 15 destinos; reseller sólo dashboard y líneas/dispositivos.
  Un rol desconocido no recibe navegación de administrador. El servidor sigue
  aplicando autorización independientemente del menú.
- Encabezado operativo y actualización manual del dashboard; sin indicador
  de motor online no verificado ni promesas de tiempo de zapping.
- Teclado: foco visible, salto a contenido, Escape, contención/restauración de
  foco del menú móvil y soporte de movimiento reducido.

## WK2500 retirado

Se eliminaron página, motor, helpers específicos, integración de arranque/cierre,
comandos CATV y pruebas de esa integración. Las antiguas rutas `/api/wk2500/*`
responden HTTP 410; no se reanudan workers UDP desde la base de datos.
El helper `flussonicUdp.js` era exclusivo de ese módulo y también se eliminó.
**El gestor independiente Flussonic 23.12, las cabeceras y FFmpeg permanecen.**

Las instalaciones nuevas no crean las tablas WK2500. En instalaciones existentes
se conservan sin modificar ni ejecutar sus configuraciones; no se destruyen
respaldos/datos históricos. Los backups pueden seguir incluyendo esas tablas
si existen. No se envían cambios a moduladores ni a servidores Flussonic remotos:
si quedaron salidas UDP configuradas anteriormente en un Flussonic externo,
el operador debe revisarlas allí antes de darlas por detenidas.

El pacer genérico JS/Rust conserva sus pruebas independientes, pero ya no está
conectado a ningún canal mediante WK2500. La pre-release publicada anteriormente
no cambia: documenta el estado anterior. Este rediseño no publica una nueva release
automática al hacer push a la rama.

## Validar

```sh
npm ci
npm run build
node --test tests/navigation.test.mjs tests/retired-wk2500-db.test.mjs tests/rust-pacer.test.mjs tests/table-paging.test.mjs tests/workspace-ui.test.mjs tests/all-admin-pages.test.mjs tests/modal-behavior.test.mjs
node scripts/test_catv_udp_pacer.mjs
```

## Segunda etapa: pantallas de operación

- Login a dos columnas en escritorio y una columna en móvil, identidad unificada,
  etiquetas accesibles, contraseña visible/oculta, estados de envío/error y acceso
  WebTV. Se conserva el endpoint y el almacenamiento de sesión existentes.
- Streams: título operativo, botón primario y tabla alineados con el nuevo estilo;
  se conservan filtros, selección masiva, acciones, agrupación y densidad existentes.
- Líneas: resumen de clientes/sesiones, tabla paginada (25/50/100/250), vista
  compacta/cómoda, búsqueda que reinicia página y errores de carga con reintento.
  La paginación es local: la API aún devuelve todas las líneas, no es paginación
  del servidor. El polling sigue actualizando datos cada seis segundos.
- Bouquets: directorio de paquetes + editor, búsqueda por tipo de contenido,
  contadores de selección, guardado explícito y confirmación al cambiar paquete,
  vista o recargar con cambios pendientes. También se confirma antes de salir por
  el menú, cerrar sesión o abrir WebTV; se avisa al cerrar/recargar el navegador.
- Categorías: vista independiente dentro de Servicio, creación con tipo, búsqueda,
  tabla, reordenamiento global y confirmación de eliminación.
- Estados vacíos y errores explícitos; sin estadísticas ficticias ni cambios de API.

## Tercera etapa: resellers e infraestructura

- Resellers con secciones Cuentas, Paquetes y Movimientos. Búsqueda y paginación
  local, estados vacíos/carga/error y resumen sin incluir créditos ilimitados de
  administradores en el saldo agregado.
- Ventanas compartidas con título accesible, Escape, foco contenido/restaurado,
  bloqueo de scroll y cierre deshabilitado durante operaciones.
- Creación de reseller (contraseña oculta), creación de paquete y ajuste positivo
  o negativo de créditos, conservando los contratos de API. No se modifica la
  política de saldo del backend ni se implementa idempotencia del servidor.
- Confirmación explícita de eliminación de cuentas/paquetes. Un ref evita dobles
  envíos simultáneos; si un POST termina correctamente y sólo falla la recarga,
  se notifica el éxito y se pide actualizar sin repetir la operación.
- Movimientos muestra el límite real del endpoint: los últimos 30, paginados
  localmente; no se presenta como auditoría histórica completa.
- VOD: encabezado, resumen, estados accesibles de selección y buscador etiquetado.
  Servidores: encabezado y navegación Sistema/SSL, Servidores/balanceo,
  Seguridad/respaldos, además de anuncios accesibles para errores y avisos.

## Cierre: todos los módulos administrativos

- Tratamiento compartido de encabezados, formularios, tablas, menús y colores en
  los 15 destinos administrativos. Incluye VOD/series, EPG/mensajes, canales 24/7,
  cabeceras, Flussonic independiente, ingesta, FFmpeg, importador y códigos.
- Las 29 ventanas antiguas y el drawer de streams usan una superficie común:
  nombre accesible, Escape sólo en la ventana superior, foco contenido y restaurado,
  bloqueo de desplazamiento. Los formularios con estado `busy` conectado impiden
  cerrar durante el envío; no se afirma bloqueo transaccional en todos los
  formularios heredados. Códigos y resellers usan el diálogo compartido completo.
- Carga diferida de pantallas, WebTV y reproductor: el bundle principal pasa de
  unos 763 kB a unos 20 kB (sin comprimir). React, iconos y HLS se separan; HLS
  sigue siendo una dependencia grande pero ya no se carga con el login.
- Estados de carga y recuperación de errores de renderizado por pantalla, título
  de documento por sección y recuperación de carga inicial del dashboard.
- WebTV mantiene su interfaz de cliente separada. Las rutas y contratos de las
  funciones conservadas no se sustituyen por datos simulados.

Es una adaptación moderna inspirada en la organización de XUI.one, no un clon
visual exacto ni una copia de su código. No se ha probado en navegador real ni
contra motores externos/servidor instalado en esta sesión.

Las pruebas DOM en jsdom cubren autenticación, visibilidad de contraseña, WebTV,
errores/reintento, selección y guardado de bouquets, protección de cambios,
reordenamiento de categorías y paginación/filtro/densidad de líneas. No sustituyen
una revisión visual en navegadores reales.

Las pruebas de cierre montan las 15 pantallas con fixtures vacíos, comprueban
ventanas anidadas, foco/Escape, bloqueo durante envío y guardia de navegación.
Los fixtures validan el frontend sin ejecutar operaciones en equipos externos.
