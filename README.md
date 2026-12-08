# Panel TVLister 24/7 — Servidor IPTV / OTT / VOD (v2.3 Producción Total)

Plataforma auto-hospedada para la gestión profesional de **Canales en Vivo**, **Canales Lineales 24/7 (Playout Continuo)**, **Películas y Series VOD**, **Importación Nativa desde Base de Datos XUI.one**, **Blindaje Stream Shield Proxy (TS + HLS)**, **Líneas M3U / Xtream API / MAG Stalker / Enigma2**, **Módulo de Resellers con Créditos** y **Portal Cliente WebTV HTML5**.

🧭 **[Rediseño administrativo y retiro de WK2500](docs/REDISENO_PANEL.md)** —
15 destinos administrativos, navegación por roles y ventanas compartidas.

📖 **[Guía de instalación y de usuarios (`docs/INSTALACION_Y_USUARIOS.md`)](docs/INSTALACION_Y_USUARIOS.md)** —
qué hace falta en el servidor, los comandos exactos, **dónde se entra** y **con qué usuario y contraseña**
(`admin` / `admin123` la primera vez, y cómo cambiarla), cómo se crea cada administrador, cada reseller y cada
línea de cliente, y cómo se conecta cada aparato.

📖 **[Manual Completo del Panel, Guía de Uso y Tecnología (`docs/DOCUMENTACION_SISTEMA.md`)](docs/DOCUMENTACION_SISTEMA.md)**

🎬 **Jellyfin → VOD con «Create Symlink»**: el panel importa tu catálogo de Jellyfin (películas, otros VOD y series con episodios) y, como XUI.one, **crea enlaces simbólicos** a los archivos que ya tienes en el disco: no copia, no mueve y no recodifica nada. Botón *Jellyfin* en **VOD y Series**; en terminal: `tvlister-admin jellyfin`. Guía: **[`docs/JELLYFIN_VOD.md`](docs/JELLYFIN_VOD.md)**.

🔌 **El panel usa los puertos estándar: `80` y `443` (v2.6.25)**: se entra por `http://TU_IP` y por
`https://TU_IP`, sin escribir puerto; el 443 se abre solo en cuanto hay certificado (Let's Encrypt,
acme.sh o `tvlister-admin tls <cert> <clave>`) y el 80 sigue sirviendo el panel mientras se emite.
Una instalación anterior conserva su puerto y, en un servidor con XUI.one, el panel se queda en el
interno (`8095`) para no pisar su nginx.

🎭 **El sincronizador separa las películas por género de TMDB (v2.6.24)**: al escanear una carpeta,
cada título entra en su categoría —**Acción, Comedia, Terror, Thriller, Románticas, Ciencia ficción…**—
según la ficha de TMDB, con prioridad y renombrado configurables (una comedia romántica puede ir a
«Románticas»). Para el catálogo que ya está importado hay **vista previa** (sin tocar nada) y un
botón **Aplicar** que lo recoloca por lotes, creando las categorías que falten. Si TMDB no encuentra
un título, se queda en la categoría que tenía y no se repite la consulta.

🎭 **«Sólo sale Movies» al separar por género (v2.6.31)**: si juntaste todo en la categoría maestra, la
separación por género de TMDB no reconstruía Acción, Comedia, Terror… porque sólo miraba los títulos **sin**
género guardado. Ya no: mueve también los que **ya tienen el género** y sólo estaban en otra categoría, sin
gastar consultas de TMDB. Vista Previa → Aplicar y listo.

🗺️ **Reparto de canales entre nodos (v2.6.30)**: con varios balancers, el panel reparte **qué canales sirve cada
VPS** (ponderado por su NIC). Así cada nodo pide al maestro sólo sus canales y el 1 Gbps del maestro no se
multiplica por cada nodo. Si el nodo asignado se llena o se cae, el canal vuelve al reparto normal sin cortar
al cliente. Botón **Repartir automáticamente** en *Sistema → Nodos Edge Load Balancer*.

⚡ **Los balancers suman ancho de banda de verdad (v2.6.29)**: en *Sistema → Nodos Edge Load Balancer*
escribes la IP y la clave del VPS y **el panel lo instala solo** por SSH. Cada nodo **cachea los segmentos**
(100 clientes del mismo canal = 1 descarga) y sirve los bytes él mismo, así su 1 Gbps **se suma** al del
maestro. El reparto va por **Mbps reales**, no sólo CPU: un nodo al 95 % de su enlace deja de recibir
clientes y el panel toma el relevo (o al revés, con el umbral que elijas). Sirve para 1 o para 10 VPS.

🔑 **«Falta la API Key de TMDB» con la clave ya puesta (v2.6.28)**: la tarjeta de géneros perdía el
estado de la clave al guardar las reglas y no se refrescaba al guardarla en el modal, así que bloqueaba
**Vista Previa** y **Aplicar**. Ya no: el `POST` de reglas devuelve el mismo estado que el `GET` y la
tarjeta se refresca sola al guardar o importar la clave. Si tu clave está en XUI.one, el modal tiene
**Importar Clave desde XUI.one**.

🏷️ **Todo lo que entra por carpeta cae en la categoría maestra `Movies` (v2.6.27)**: la opción «por
carpeta del disco», que creaba una categoría por subcarpeta (`Ciencia Ficcion/`, `triller/`…), ya no se
ofrece. Al sincronizar una carpeta eliges **Categoría maestra · Movies** (las series van a `Series`) o
**Por género de TMDB**. `Movies` y `Series` no se pueden borrar, y las categorías viejas se limpian
desde la misma pantalla o con `tvlister-admin vod-cats master` + `vod-cats clean --all --move-to "Movies"`.

Y si al pasar a géneros
quedaron categorías «de carpeta» (<i>Ciencia Ficcion</i>, <i>triller</i>, <i>accion</i>…), el mismo
modal tiene **Categorías del catálogo: borrar las que sobran**: muestra cuánto tiene cada una, borra
las vacías y, si alguna conserva títulos, los mueve antes a la categoría que elijas (nunca queda una
película sin categoría). En terminal: `tvlister-admin vod-cats`.

🚦 **El aviso «tu cuenta ya está en uso en otro aparato» se acabó con la línea vacía (v2.6.23)**: el
cupo lo llenan **sólo las conexiones que están reproduciendo**. Los aparatos ya registrados (el
televisor apagado de ayer) no ocupan hueco: un equipo nuevo entra, se apunta y reproduce mientras
quede una conexión libre, y el rechazo sólo aparece cuando la línea tiene agotadas sus
`max_connections` conexiones activas. Además, las conexiones sin latido caducan a los **2 minutos**
(antes las MPEG-TS duraban 15) y al reiniciar el panel se borran las conexiones fantasma heredadas.
El panel muestra «N de M conexión(es) en uso» y `tvlister-admin devices` lo mismo.

🗄️ **Jellyfin en otro servidor: monta su disco y «Create Symlink» funciona de verdad (v2.6.22)**: si
Jellyfin no está en la máquina del panel no hay archivo que enlazar. El panel monta su carpeta por
**NFS o SMB** (desde el modal o con `tvlister-admin jellyfin mount`), deja la línea en `/etc/fstab`
para que sobreviva al reinicio y **detecta solo la equivalencia de rutas**. El vídeo sale del disco:
no pasa por Jellyfin. La contraseña de SMB queda en un archivo `600`, nunca en `fstab`. El bloque
también **genera los comandos para compartir la carpeta en el otro servidor** (export NFS con la IP
del panel, o el recurso Samba) y **lista lo que ese servidor ya comparte** con `showmount -e`.

🔐 **Protección sin cifrado — registro de aparatos por MAC**: el DRM se ha **retirado** (v2.6.15).
Cada aparato que se conecta se auto-registra con su MAC (o una huella estable si la app no la
envía; el reproductor interno no cuenta como aparato, así una línea de 5 conexiones admite 5 equipos), el panel identifica tipo, marca, modelo, sistema y reproductor, y la línea admite tantos
aparatos como conexiones tenga (`max_connections`, o un `device_limit` propio). El que sobra se
rechaza con `403` en modo *bloquear*; por defecto sólo se registra. Funciona con lista M3U, apps
Xtream/XUI, MAG/Stalker y Enigma2 **sin tocar la app**. En el panel: botón *aparatos* de cada línea;
en terminal: `tvlister-admin devices`. Guía: **[`docs/REGISTRO_APARATOS_MAC.md`](docs/REGISTRO_APARATOS_MAC.md)**.

---

## Instalación Rápida en VPS Ubuntu / Debian (Coexistencia Segura con XUI.one)

El instalador opera en **modo aislado** (`/opt/tvlister24-7/.runtime`): no ejecuta `apt-get` sobre librerías fijadas por XUI.one, no toca MariaDB ni Nginx. El panel usa los **puertos estándar: `80` (HTTP) y `443` (HTTPS)**, así que se abre como `http://TU_IP` y `https://TU_IP`, sin escribir puerto. En un servidor **con XUI.one** se queda en el puerto interno de siempre (`8095`) para no pisar su nginx, y si el `80` está ocupado por otro proceso también baja al siguiente libre.

El `443` necesita un certificado real (nunca se genera uno autofirmado). Con Let's Encrypt ya instalado se abre solo; si lo tienes en archivos:

```bash
sudo tvlister-admin tls /ruta/fullchain.pem /ruta/privkey.pem   # instala el par y abre el 443
sudo tvlister-admin tls                                        # estado del certificado y del 443
```

### Opción recomendada: instalador de release (versión fija y verificada)

Descarga el paquete oficial del release, comprueba su **SHA256** e instala sin clonar ramas:

```bash
# última versión publicada
curl -fsSL https://raw.githubusercontent.com/TalaveraSama/tvlister24-7/v2.6.37/scripts/install_release.sh \
  | sudo bash
```

Para fijar una versión concreta (recomendado en producción):

```bash
curl -fsSL https://raw.githubusercontent.com/TalaveraSama/tvlister24-7/v2.6.37/scripts/install_release.sh \
  | sudo bash -s -- --tag v2.6.37
```

Esta vía no depende de que el release tenga el `.tar.gz` adjunto: si falta (o su descarga falla), el
instalador baja el árbol exacto del tag. También existe el atajo clásico
`https://github.com/TalaveraSama/tvlister24-7/releases/…/install.sh` cuando el release lleva adjuntos.

El puerto por defecto es el `80`; `--port <n>` sólo hace falta si quieres forzar otro.

También puedes instalarlo desde la consola del propio servidor:

```bash
tvlister-admin release            # última versión publicada
tvlister-admin release v2.3.0     # versión exacta
```

### Opción alternativa: instalador desde el código fuente (rama de trabajo)

```bash
curl -fsSL https://raw.githubusercontent.com/TalaveraSama/tvlister24-7/arena/85cc9902-tvlister24-7/scripts/install_ubuntu.sh | sudo bash
```

Una vez instalado, administra todo desde SSH con:

```bash
tvlister-admin
```

Comandos principales:
- `tvlister-admin status` — Ver IP, puerto activo, estado del servicio y coexistencia XUI.one.
- `tvlister-admin doctor` — Auditoría en tiempo real de Producción Total.
- `tvlister-admin reset-admin NUEVA_CLAVE` — Cambiar la contraseña de `admin`.
- `tvlister-admin shield` — Activar Blindaje *Stream Shield Proxy* (oculta URLs de proveedor y resuelve IP-Lock).
- `tvlister-admin import-xui` — Importar Streams, VOD, Series, Bouquets y Usuarios desde XUI.one local (o pasando un `.sql` / `.sql.gz`).
- `tvlister-admin clean` — Dejar el panel 100% limpio para producción conservando `admin` y perfiles FFmpeg.
- `tvlister-admin enable-cron` — Programar backup diario automático a las 03:00 AM (retención 7 días).
- `tvlister-admin setup-ssl tv.midominio.com` — Configurar proxy inverso Nginx + HTTPS Let's Encrypt.
- `tvlister-admin set-port 8895` — Cambiar puerto TCP y abrir firewall (`UFW` + `iptables`).
- `tvlister-admin vod-cats` — Ver cuántas películas/series tiene cada categoría y borrar las que sobran (las que crearon las carpetas). `vod-cats master` crea `Movies`/`Series` y pasa a la maestra las carpetas en modo antiguo; `vod-cats clean` borra las vacías; `vod-cats clean --all --move-to "Movies"` mueve el contenido a la maestra y borra el resto.
- `tvlister-admin update` — Actualizar desde GitHub sin perder base de datos ni puerto.
- `tvlister-admin release [vX.Y.Z]` — Instalar/actualizar desde un release publicado (paquete con checksum).
- `tvlister-admin uninstall` — **Desinstalar completo** el panel de este servidor (servicio, comando, carpeta,
  caché, cron, nginx, certificados y reglas de firewall del panel). Guarda la base de datos en
  `/root/tvlister-backup-AAAAMMDD-HHMM`; con `--purge` se lo lleva todo y con `--dry-run` sólo enseña lo que haría.
  No toca `/home/xui`, ni los puertos 80/443 de nginx/firewall (salvo los bloques del propio panel).

---

## Canales 24/7 desde YouTube: directo, vídeo en bucle o lista completa

En **Canales 24/7 → Crear Canal 24/7** hay dos tipos de fuente: *Parrilla 24/7* (películas del catálogo) o
*Señal de YouTube*. En esta última vale cualquiera de estos enlaces y el panel elige solo cómo emitirlo:

| Enlace | Qué hace |
| --- | --- |
| `youtube.com/watch?v=…` · `youtu.be/…` (también con `?si=…`) · `/shorts/…` | **Vídeo en bucle**: el mismo vídeo, una y otra vez (`-re -stream_loop -1`) |
| `youtube.com/playlist?list=…` | **Lista completa**: sus vídeos en orden y, al terminar el último, vuelve al primero |
| `watch?v=…&list=…` (el del navegador) | Se trata como **lista completa**; la pantalla ofrece «Sólo ese vídeo» si quieres el vídeo suelto |
| `…/live/…` · `/@canal/live` · `/channel/UC…/live` | **Directo**, tal cual (se copia el HLS, sin recodificar) |

- **Copia exacta (copy/copy) en los directos**: el vídeo y el audio salen tal como llegan, sin recodificar (0 % de
  CPU de vídeo). Si YouTube da el audio en una **pista aparte**, el panel abre las dos y las une al copiar. Sólo el
  audio se recodifica si tienes encendido el **nivelador de audio global** (y aun así el vídeo se sigue copiando).
  La tarjeta de cada canal lo dice: `⧉ COPIA EXACTA`, `⧉ COPIA · AUDIO AAC` o `↻ RECODIFICA`.
- Se toman **hasta 30 vídeos** de una lista; los **directos** que haya dentro se omiten y la vista previa dice
  cuántos y por qué. La lista **se emite tal cual desde YouTube**: si un capítulo **sólo da DASH/HLS** (sin MP4
  progresivo, cada vez más común), el motor abre su pista de vídeo y su pista de audio a la vez y las une al
  emitir, capítulo a capítulo y en bucle. La tarjeta lo marca **▶ LISTA · N** y lo dice: *no ocupa disco*.
- **El disco no se llena**: para emitir no se descarga nada. Guardar una copia es **opcional** (sólo se ofrece
  cuando YouTube no da ni una pista: botón **«Guardar copia en el disco»**, sin auto-preparación) y, cuando se
  usa, la tarjeta dice lo que ocuparán los capítulos que faltan y cuánto queda libre (`Quedan 23 ≈ 9,0 GB ·
  disco libre 48,0 GB`), sólo se guardan los que caben (se reservan 5 GB para el panel; `youtube_videos_max_gb`
  pone un tope) y la calidad se baja a **720p (ocupa la mitad)** o **480p (ocupa un tercio)**. **«Liberar
  espacio»** borra los vídeos que ya no emite ningún canal: **nunca** uno que esté al aire.
- **Sin recodificar** si todo es H.264 + AAC y mide lo mismo; si hay VP9/AV1/HEVC, más de 1080p o una lista con
  formatos mezclados, se pasa a **H.264 2500k + AAC 128k** para que ningún cliente se quede sin imagen.
- La URL firmada se renueva sola antes de caducar (guardia cada minuto); si el directo termina, el canal queda
  **SIN SEÑAL** sin borrar nada y se reengancha cuando vuelve.
- Si un vídeo **sólo ofrece DASH/HLS** (sin MP4 progresivo, cada vez más común), se emite igual: el motor abre
  su pista de vídeo y su pista de audio y las une al emitir, en bucle. Si algún día se quiere una copia de
  respaldo en el disco, se puede guardar a mano (`⛁ DESDE EL DISCO`, en `.runtime/videos`, se conserva al
  actualizar), pero el canal no la necesita para reproducir.
- En modo **virtual** (sin motor) se entrega un directo o un vídeo con 302; una lista necesita el motor FFmpeg
  (responde 503 explicándolo).

Requisito: **yt-dlp** (se instala desde la propia pantalla, sin `apt`) y FFmpeg. El botón **Instalar yt-dlp**
baja el **binario autónomo** (`yt-dlp_linux`, ~39 MB), que lleva su propio Python y **no depende del python3
del servidor**; el zipapp normal necesita un python3 completo (`_ssl`, `sqlite3`) y en servidores recortados
fallaba al arrancar. El binario se prueba (`--version`) **antes** de instalarlo y la descarga va en segundo
plano con su paso a la vista. Si YouTube no entrega ni una pista —«Requested format is not available» o su control
anti-robots «Sign in to confirm you're not a bot»—, el panel **no se queda con el primer cliente**: recorre
seis (`normal`, `tv`, `web_safari`, `ios`, `mweb`, `tv_samsung`), con y sin cookies, y se queda con el que
entregue formatos. Eso vale igual para comprobar la señal, para «Ver qué formatos ve yt-dlp», para «Probar
cookies» y para descargar al disco. Cuando el anti-robots aparece con las cookies bien (sesión sin caducar), la
pantalla lo dice claro: **el aviso es por la IP del servidor, no por la sesión**, y no pide reexportar nada.
Avisa también cuando la versión instalada de yt-dlp se ha quedado vieja (botón **Actualizar yt-dlp**, que al
terminar recomprueba el enlace solo). Si YouTube pide «confirma que no eres
un robot», hay un apartado para indicar un
archivo de cookies en formato Netscape: botón **Subir cookies (.txt)** en la propia pantalla (el panel lo valida,
lo guarda con permisos 600 en `.runtime/youtube-cookies.txt` y lo usa solo, también al renovar el enlace),
**«Probar cookies»** (las usa contra YouTube de verdad) y, cuando algo falla, **«Ver qué formatos ve yt-dlp»**
con el motivo exacto que da YouTube.

No hay inicio de sesión con usuario y contraseña porque **YouTube no lo permite** (Google bloquea el login
automático y yt-dlp lo rechaza: `Login with password is not supported for YouTube`). El `.txt` de cookies **es** la
sesión: el panel muestra hasta qué día vale y avisa cuando le quedan ≤ 3 días.

---

## Desinstalar (sin tocar XUI.one ni el resto del servidor)

```bash
sudo /opt/tvlister24-7/scripts/uninstall.sh          # o: tvlister-admin uninstall
```

Antes de borrar nada pregunta, y por defecto **guarda la base de datos y lo subido** en
`/root/tvlister-backup-AAAAMMDD-HHMM/` (si vuelves a instalar, copia esa carpeta en `data/` y todo sigue
donde estaba). Modos:

| Comando | Qué hace |
| --- | --- |
| `sudo bash scripts/uninstall.sh` | Desinstala **todo** y guarda los datos en `/root/tvlister-backup-…` |
| `sudo bash scripts/uninstall.sh --purge` | Desinstala y **borra todo**, sin copia (access codes, canales, VOD, respaldos viejos) |
| `sudo bash scripts/uninstall.sh --dry-run` | Sólo enseña lo que haría: no cambia nada |
| `sudo bash scripts/uninstall.sh --yes` | Sin preguntar (para scripts y SSH) |
| `--keep-data` / `--keep-certs` / `--keep-firewall` / `--keep-backups` | Se queda esa parte |

Quita: el servicio `tvlister24-7` y su unidad de systemd (con los ajustes de Cloudflare y cualquier drope-in), el
comando `tvlister-admin` (`/usr/local/bin`, `/usr/bin`…), la carpeta `/opt/tvlister24-7`, `/var/lib/tvlister24-7`
(HLS y playlists temporales), el cron del backup automático, **los bloques de nginx que puso el panel**
(`tvlister-panel.conf`, `tvlister-streams.conf`, `tvlister247-*.conf`, `tvlister-cloudflare-realip.conf`,
`/root/tvlister247_*.nginx.conf`) recargando nginx sin cortar nada, **los certificados de `/etc/tvlister`** y
**las reglas de firewall que abrió el instalador** (puerto del panel, 1935, 19350, 8554, 8890/udp) por `ufw delete`
y `iptables -D`.

**No toca nunca**: `/home/xui` (XUI.one y su nginx, con sus canales `a0*.conf`), los puertos **80/443** de nginx y
del firewall, ni archivos de otros programas. Los respaldos `/root/tvlister_backup_*.tar.gz` se conservan salvo
`--purge`.

### Desinstalar por SSH, desde tu PC (sin entrar al servidor)

```bash
# 1) el servidor tiene que aceptar tu clave (una sola vez)
ssh-copy-id root@192.168.200.8

# 2) desinstalar desde tu PC
bash scripts/uninstall_ssh.sh root@192.168.200.8
```

Pregunta aquí, envía el desinstalador por SSH y lo ejecuta allí con `--yes`; al final comprueba que no queda nada.
Opciones de este lanzador: `--puerto 2222`, `--clave ~/.ssh/id_ed25519`, `--descargar` (usa el último publicado en
GitHub en vez del script de tu PC) y `--tag v2.6.51`. Todo lo demás (`--purge`, `--dry-run`, `--keep-certs`…) se
pasa al desinstalador del servidor.

Si no puedes entrar sin contraseña, una sola línea desde tu PC o desde la consola del servidor:

```bash
ssh root@TU_IP 'curl -fsSL https://github.com/TalaveraSama/tvlister24-7/releases/latest/download/uninstall.sh | bash -s -- --yes'
```

---
## WK2500 retirado

El módulo WK2500/CATV y sus comandos específicos ya no forman parte de este
panel. Sus antiguas API responden HTTP 410. Se conservan los datos históricos
en instalaciones actualizadas, pero no se inician emisores WK2500.
Flussonic 23.12 independiente, las cabeceras y FFmpeg continúan disponibles.
Si existían salidas UDP configuradas en un Flussonic externo, revíselas allí:
retirar el módulo no reconfigura equipos remotos.

El pacer Rust/JS permanece como componente experimental aislado, no como módulo
CATV operativo. Más detalles en [el rediseño del panel](docs/REDISENO_PANEL.md).

## Instalación con Docker Compose

```bash
git clone -b arena/85cc9902-tvlister24-7 https://github.com/TalaveraSama/tvlister24-7.git
cd tvlister24-7
docker compose up -d --build
```
