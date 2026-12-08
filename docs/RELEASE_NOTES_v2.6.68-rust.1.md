# TVLister 24/7 v2.6.68-rust.1 — prueba experimental

Primera entrega parcial de Rust. No reemplaza toda la aplicación ni la versión estable.

## Instalación de prueba

Requisitos: Ubuntu 22.04/24.04 o Debian 12+, **x86_64**, systemd y acceso a Internet.
En Windows, usar una VM Linux o WSL2 con systemd habilitado. No es un .exe nativo.

Preferir una VM limpia: el instalador registra/actualiza el servicio `tvlister24-7`.
Cambiar el puerto no crea una segunda instancia aislada. Hacer copia de seguridad
si ya hay una instalación. No se ha probado una instalación completa en un PC físico.

```bash
curl -fL --retry 3 -o install-tvlister-rust.sh \
  https://github.com/TalaveraSama/tvlister24-7/releases/download/v2.6.68-rust.1/install.sh
# Revisar el script antes de ejecutarlo como root:
less install-tvlister-rust.sh
sudo bash install-tvlister-rust.sh --tag v2.6.68-rust.1 --port 8095 --rust
```

Abrir http://localhost:8095 en la misma máquina (o la IP de la VM).
El puerto puede mantenerse si se actualiza una instalación existente.
Consultar estado y errores:

```bash
sudo systemctl status tvlister24-7 --no-pager
sudo journalctl -u tvlister24-7 -n 100 --no-pager
```

El paquete incluye el worker Rust precompilado; no requiere instalar Rust en el PC.
`--rust` activa el motor experimental en el servicio. Para probarlo se necesita un
canal CATV con bitrate fijo (`muxrate_kbps`, 100–200000), UDP IPv4 y sin RTP ni NIC
específica. Los demás casos siguen usando JavaScript. Ver `docs/MIGRACION_RUST.md`.

El checksum SHA256 del paquete se publica en `SHA256SUMS` junto al instalador.
La pre-release no sustituye `latest`: instalar siempre con este tag explícito.

## Desactivar la prueba Rust

```bash
sudo mkdir -p /etc/systemd/system/tvlister24-7.service.d
printf '[Service]\nEnvironment=TVLISTER_CATV_PACER_ENGINE=javascript\n' | \
  sudo tee /etc/systemd/system/tvlister24-7.service.d/disable-rust.conf
sudo systemctl daemon-reload
sudo systemctl restart tvlister24-7
```

Esto conserva el pacer JavaScript. Para reactivar Rust, retirar ese archivo de
override y recargar/reiniciar el servicio.
