# Guía de instalación y de usuarios — TVLister 24/7

Esta guía es la que se sigue de principio a fin en un servidor nuevo: **qué hace falta**, **qué comandos se
ejecutan**, **dónde se entra** y **con qué usuario y contraseña**. Todo lo que dice aquí está verificado contra el
código de la versión que tengas instalada (el panel lo enseña en **Dashboard** y en `tvlister-admin status`).

> Atajo si sólo quieres la instalación:
> ```bash
> curl -fsSL https://github.com/TalaveraSama/tvlister24-7/releases/latest/download/install.sh | sudo bash
> # entra en  http://IP-DEL-SERVIDOR   ·   usuario: admin   ·   clave: admin123
> # y CÁMBIALA en el primer minuto:  sudo tvlister-admin reset-admin TU_CLAVE
> ```

---

## 1. Antes de empezar

| Qué | Detalle |
| :--- | :--- |
| **Sistema** | Ubuntu 20.04+ o Debian 11+ (probado en Ubuntu 22.04). También funciona en Docker. |
| **Acceso** | `root` por SSH (`sudo -i`). Sin root no se puede instalar el servicio. |
| **Puertos** | `80` (panel HTTP) y, si hay certificado, `443` (HTTPS). Opcionales: `1935` RTMP, `19350` SRT, `8554` RTSP, `8890/udp` ingesta. |
| **Disco** | 10 GB para el panel y su base de datos; a partir de ahí, lo que ocupen películas y vídeos descargados. |
| **No necesita** | Apache/nginx propios, PHP, MariaDB ni Python. Todo (Node.js 22 y FFmpeg) se instala **aislado** en `/opt/tvlister24-7/.runtime`. |
| **Con XUI.one en el mismo servidor** | Sí, es compatible: no toca `/home/xui`, ni su MariaDB, ni su nginx. El panel se instala en el `8095` para no chocar con nginx. |

Comprobación rápida de que el servidor está listo:

```bash
id -u                 # tiene que decir 0 (eres root)
ss -ltnp | grep -E ':80 |:8095 '   # quién ocupa los puertos (nginx de XUI.one, etc.)
df -h /opt            # espacio libre
```

---

## 2. Instalación (10 minutos)

### 2.1 Instalación normal: servidor limpio o con XUI.one

```bash
curl -fsSL https://github.com/TalaveraSama/tvlister24-7/releases/latest/download/install.sh | sudo bash
```

Qué hace, en orden: comprueba el **SHA256** del paquete del release, descarga Node.js 22 y FFmpeg **dentro de
`/opt/tvlister24-7/.runtime`** (sin `apt` sobre librerías del sistema), instala dependencias, compila el panel
(`dist/`) y crea el servicio `tvlister24-7`.

Al terminar imprime un resumen como este (los datos son los reales de tu servidor):

```
  Instalación completada con éxito
  🌐 Panel Admin & WebTV : http://203.0.113.10
  👤 Usuario Admin       : admin
  🛠️  Consola SysAdmin    : tvlister-admin
  🔑 Cambiar clave Admin : tvlister-admin reset-admin TU_NUEVA_CLAVE
```

### 2.2 Instalar una versión concreta

```bash
curl -fsSL https://raw.githubusercontent.com/TalaveraSama/tvlister24-7/v2.6.67/scripts/install_release.sh \
  | sudo bash -s -- --tag v2.6.67
```

Opciones del instalador: `--tag vX.Y.Z`, `--port <n>`, `--dir <ruta>`, `--no-verify`, `--help`.

### 2.3 Elegir el puerto a mano

El instalador escoge solo, en este orden: puerto ya existente (si es una actualización) → `80` → `8095` si hay
XUI.one → el siguiente libre. Para forzarlo:

```bash
... | sudo bash -s -- --port 8080
sudo tvlister-admin set-port 8080        # cambiarlo después
```

### 2.4 Docker (opcional)

```bash
git clone https://github.com/TalaveraSama/tvlister24-7.git
cd tvlister24-7
docker compose up -d --build
```

Publica el `80` (y el `443` si montas los certificados en `./certs`). La base de datos queda en el volumen del
contenedor.

### 2.5 Qué ha quedado instalado

| Ruta | Qué es |
| :--- | :--- |
| `/opt/tvlister24-7` | El panel (código, `dist/`, `scripts/`). |
| `/opt/tvlister24-7/data/tvlister.db` | La base de datos SQLite (todo el panel). **Es lo único que hay que respaldar.** |
| `/opt/tvlister24-7/.runtime` | Node.js 22 y FFmpeg aislados. |
| `/etc/systemd/system/tvlister24-7.service` | El servicio (`systemctl status tvlister24-7`). |
| `/usr/local/bin/tvlister-admin` | La consola de administración por SSH. |

---

## 3. Usuarios: quién entra y con qué

Hay **dos tipos de credenciales** y conviene no mezclarlas:

| Credencial | Para qué sirve | Dónde se usa | Dónde se crea |
| :--- | :--- | :--- | :--- |
| **Usuario del panel** (`admin` / otro admin / reseller) | Entrar a la administración | `http://IP` → pantalla de login | El `admin` ya existe; los demás, en el panel |
| **Código de acceso** (opcional) | Puerta previa al login, estilo XUI.one | `http://IP/?access=codigo` | Sólo por terminal (`tvlister-admin access-code`) |
| **Línea de cliente** (`usuario` + `clave`) | Que los aparatos vean la tele | Apps IPTV, MAG, Enigma2, WebTV | Panel → **Líneas, MAG & Enigma2** |

### 3.1 El Super Admin que viene de fábrica

| Campo | Valor |
| :--- | :--- |
| **Usuario** | `admin` |
| **Contraseña** | `admin123` |
| **Rol** | `admin` (Super Admin, créditos 999999) |

**Cámbiala antes de abrir el panel a Internet.** Dos formas:

```bash
# 1) Desde SSH (la recomendada, funciona aunque te hayas quedado fuera)
sudo tvlister-admin reset-admin 'MiClaveLarga2026'

# 2) Desde el panel: Admin del Sistema → Cambiar Contraseña de Administrador
```

El panel te avisa mientras siga en `admin123`: en **Dashboard** sale el aviso y `tvlister-admin doctor` lo marca
como `[FALTA] 1. Clave Super Admin sigue en admin123`.

### 3.2 Crear otro administrador

**En el panel:** *Admin del Sistema* → pestaña **Admin del Sistema, SSL & Producción** → recuadro **Agregar Nuevo
Administrador** (usuario, contraseña, correo). Entra al instante, con los mismos permisos que `admin`. En el mismo
recuadro está **Cambiar Contraseña de Administrador**.

**Por API** (útil para automatizar):

```bash
TOKEN=$(curl -s -X POST http://IP/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"MiClaveLarga2026"}' | jq -r .token)

curl -s -X POST http://IP/api/system/admins \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"username":"operador1","password":"ClaveDelOperador","email":"noc@midominio.com"}'
```

### 3.3 Crear un reseller

**En el panel:** *Resellers & Paquetes* → nuevo reseller (usuario, clave, créditos). El reseller entra al panel
con su propio usuario y **sólo ve sus líneas**: crea clientes y cada línea le descuenta créditos del paquete.

```bash
curl -s -X POST http://IP/api/resellers -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"username":"distribuidor1","password":"Clave12345","credits":20}'
```

### 3.4 Crear la línea de un cliente (la que va en el aparato)

**En el panel:** *Líneas, MAG & Enigma2* → **Nueva línea** → usuario, contraseña, caducidad, conexiones
simultáneas y bouquet (qué canales ve).

| Campo | Ejemplo | Nota |
| :--- | :--- | :--- |
| Usuario | `cliente001` | Sin espacios |
| Contraseña | `P4s5w0rd` | La que se escribe en la app |
| Caducidad | `2027-12-31` | Vacío = sin caducidad |
| Conexiones | `1` | Aparatos a la vez |
| Bouquet | `Todos` | Qué categorías ve |

Con eso el cliente ya puede entrar con **cualquiera** de los métodos de la sección 5.

### 3.5 Códigos de acceso al panel (opcional, estilo XUI.one)

Sirven para que la pantalla de login **ni siquiera aparezca** sin un código previo. Se crean **sólo por terminal**:

```bash
sudo tvlister-admin access-code add micodigo2026 admin "NOC de noche"
# → entra en  http://IP/?access=micodigo2026
sudo tvlister-admin access-code            # lista, usos y estado
sudo tvlister-admin access-code off        # apagar todos
sudo tvlister-admin access-code close      # cerrar el panel (nadie entra sin código)
```

Nunca afecta a los clientes: `/get.php`, `/player_api.php`, `/live/…`, `/movie/…`, `/xmltv.php` y el portal MAG
quedan siempre abiertos (si no, se caería la tele de todos).

---

## 4. Primeros pasos ya dentro del panel

1. **Admin del Sistema** → cambiar la clave de `admin` y poner el **nombre del panel**.
2. **Importar XUI.one** (si vienes de ahí) o **Canales en Vivo → Nuevo canal** (si empiezas de cero).
   Para añadir una película a mano: *Películas & Series VOD → Nueva Película* (título, URL del archivo, póster).
3. **Bouquets & Categorías** → un bouquet con lo que quieras vender.
4. **Líneas** → crear la primera línea de prueba.
5. **Líneas → botón «Probar»** (o `tvlister-admin streams-check`) → comprueba la reproducción de punta a punta.
6. **Admin del Sistema → Certificado** → montar HTTPS.

Auditoría de que todo está en su sitio:

```bash
sudo tvlister-admin doctor      # 7 comprobaciones: clave, shield, catálogo, FFmpeg, cron, build, HTTP
sudo tvlister-admin health      # salud del 24/7 (motor, base, proceso)
```

---

## 5. Cómo entra cada aparato del cliente

Sustituye `IP` por la dirección del servidor (o el dominio) y `USUARIO`/`CLAVE` por los de la línea.

| Aparato / app | Se configura así |
| :--- | :--- |
| **TiviMate, IPTV Smarters, XCIPTV, Televizo** | **Xtream Codes**: URL `http://IP` · usuario · contraseña |
| **VLC, Kodi, Smart IPTV, OttPlayer** | Lista M3U: `http://IP/get.php?username=USUARIO&password=CLAVE&type=m3u_plus&output=hls` (o `output=ts`) |
| **Guía EPG** | `http://IP/xmltv.php?username=USUARIO&password=CLAVE` (o `http://IP/xmltv.xml.gz`) |
| **Cajas MAG / Formuler** | Portal: `http://IP/c/` (la MAC se registra en *Líneas → Agregar MAG*) |
| **Enigma2** | `http://IP/enigma2.php?username=USUARIO&password=CLAVE` |
| **Navegador / Smart TV** | `http://IP` → **Abrir Portal WebTV** → usuario y clave de la línea |

Comprobación desde el propio servidor, sin depender de ninguna app:

```bash
sudo tvlister-admin streams-check cliente001 P4s5w0rd
```

---

## 6. HTTPS (certificado real, nunca autofirmado)

El `443` sólo se abre cuando hay un certificado válido. Dos caminos:

```bash
# A) Let's Encrypt (necesita el 80 accesible y el DNS apuntando al servidor)
sudo tvlister-admin acme tv.midominio.com correo@midominio.com

# B) Ya tienes el certificado en archivos (o es el Origin de Cloudflare)
sudo tvlister-admin tls /ruta/fullchain.pem /ruta/privkey.pem
sudo tvlister-admin tls origin      # pegar el par de Cloudflare

sudo tvlister-admin tls             # estado: dominio, vencimiento y puertos abiertos
```

Si el panel va detrás de Cloudflare, el **vídeo no**: se pone un subdominio en *DNS only* (nube gris) y se
configura con `tvlister-admin dominios <panel> <video>`.

---

## 7. Actualizar, respaldar y desinstalar

```bash
# Actualizar conservando base de datos y puerto
sudo tvlister-admin update                # desde la rama de trabajo
sudo tvlister-admin release               # desde el último release publicado

# Respaldo manual (copia consistente, con el panel encendido)
sudo tvlister-admin backup                # queda en /root/tvlister247_backup_AAAAMMDD_HHMMSS.db
sudo tvlister-admin enable-cron           # respaldo diario automático a las 03:00 (retención 7 días)

# Desinstalar (guarda la base de datos antes de borrar nada)
sudo tvlister-admin uninstall --dry-run   # ver qué haría
sudo tvlister-admin uninstall             # desinstala y guarda la base
sudo tvlister-admin uninstall --purge     # se lo lleva todo, sin respaldo
```

Para restaurar: se copia el `.db` del respaldo sobre `/opt/tvlister24-7/data/tvlister.db` con el
servicio parado (`sudo systemctl stop tvlister24-7`, copiar, `sudo systemctl start tvlister24-7`).
El desinstalador guarda la carpeta completa (base y sus `-wal`/`-shm`) en `/root/tvlister-backup-AAAAMMDD-HHMM`.

---

## 8. Cuando algo no funciona

| Síntoma | Qué mirar |
| :--- | :--- |
| La página no abre | `systemctl status tvlister24-7` · `ss -ltnp \| grep -E ':80 \|:8095 '` · firewall/UFW |
| «No se puede iniciar sesión» | ¿Usuario `admin` y la clave cambiada? Rescate: `sudo tvlister-admin reset-admin NUEVA` |
| El cliente no ve canales | `tvlister-admin streams-check USUARIO CLAVE` — dice en qué eslabón se rompe |
| Un canal no arranca | `tvlister-admin doctor` (FFmpeg) y el log del canal en el panel |
| El 443 no abre | `tvlister-admin tls` — sin certificado no hay HTTPS, y lo dice el arranque |
| Tras actualizar algo raro | `tvlister-admin health` y, si hace falta, volver: `tvlister-admin release v2.6.66` |
| Logs en vivo | `sudo journalctl -u tvlister24-7 -f` |

Ficha para copiar y pegar en un ticket:

```bash
sudo tvlister-admin status
sudo tvlister-admin doctor
sudo journalctl -u tvlister24-7 -n 80 --no-pager
```
