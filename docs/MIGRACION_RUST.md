# Migración progresiva a Rust

## Estado real de esta entrega

**No es una reescritura completa.** El backend existente tiene unas 43.000 líneas,
y la UI es React. Se añade un primer componente nativo: el pacer de salida CATV
UDP IPv4 de bitrate fijo. Autenticación, SQLite, APIs IPTV, programadores,
YouTube, Jellyfin y el resto del control continúan en Node.js. No se cambia la
base de datos ni se necesita migrar datos.

La implementación original continúa siendo el valor predeterminado. No se
prometen mejoras de rendimiento sin medirlas en el equipo de destino.

## Compilar y probar

Se necesita Rust >= 1.74 y Node.js 22 para el adaptador/pruebas:

```sh
npm run build:rust
npm run test:rust
# Análisis estático adicional:
cargo clippy --manifest-path rust/udp-pacer/Cargo.toml --locked --all-targets -- -D warnings
```

El crate no utiliza dependencias externas ni código `unsafe`. Cargo.lock está
versionado. La imagen Docker compila y copia el binario mediante una etapa
Rust independiente; Node sigue ejecutando el panel. El workflow de release compila y empaqueta el worker para Linux x86_64
en `native/`. El instalador permite activarlo con `--rust`; no requiere
compilador en el destino. Esta pre-release requiere Ubuntu 22.04+/Debian 12+
y systemd. Ver `RELEASE_NOTES_v2.6.68-rust.1.md`.

## Activar

```sh
export TVLISTER_CATV_PACER=on
export TVLISTER_CATV_PACER_ENGINE=rust
# Opcional si no se usa la ubicación por defecto de cargo build:
export TVLISTER_RUST_PACER_BIN=/usr/local/bin/tvlister-udp-pacer
npm start
```

En Compose, añadir las dos primeras variables a `environment` y reconstruir la
imagen. La ruta del binario ya está configurada en Dockerfile.

Sólo se elige Rust cuando:

- El canal tiene `muxrate_kbps` entero entre 100 y 200000.
- El destino es una dirección IPv4 literal y un puerto válido.
- No usa RTP, emisor personalizado ni `bindIp` específico.
- Existe el binario configurado.

Si no se cumplen esas condiciones se conserva el pacer JavaScript. La existencia
del archivo no garantiza que sea ejecutable: un fallo al arrancarlo detiene ese
worker y aparece en `last_error`; no se oculta con un cambio automático de motor.
Para volver a JavaScript, retirar `TVLISTER_CATV_PACER_ENGINE` y reiniciar.

## Arquitectura y límites

`server/catvUdpPacer.js` conserva la factoría y su contrato (`start`, `push`,
`needsDrain`, `drain`, `feed`, `stats`, `close`). El adaptador Rust usa `spawn`
sin shell y envía MPEG-TS por stdin. Un hilo lector Rust alimenta un canal
sincrónico de 16 bloques de hasta 42112 bytes; el consumidor sólo pide otro
bloque cuando lo necesita. No hay una segunda cola de crecimiento ilimitado.
Incluyendo bloques en tránsito y el alineador, los buffers de datos del worker
son del orden de 1 MiB, más runtime y buffers del SO.

El pipe de Node propaga contrapresión. Un productor que la ignore y supere
1 MiB pendiente detiene el worker con error explícito: no se permite agotar la
memoria del panel. Los productores UDP no pueden garantizar entrega sin
pérdidas; para ellos hay que dimensionar el bitrate o conservar el motor actual.
Un timeout de `drain` también detiene el worker y libera los esperadores.

El reloj usa `Instant`, no la hora de pared. Tras un envío programa el siguiente
con un intervalo completo: nunca paga deuda con una ráfaga. El planificador del
SO y el coste de envío pueden reducir el bitrate efectivo, especialmente con
188 bytes y bitrates altos. Esto **no es un planificador de tiempo real** ni
sustituye al pacing del kernel/NIC. Medir en el receptor antes de producción.

La resincronización exige dos bytes de sincronía separados por 188 bytes;
retiene fragmentos entre lecturas. Al EOF rellena el datagrama final con paquetes
nulos completos y descarta fragmentos incompletos con aviso. Si sólo llega un
paquete aislado sin una segunda sincronía, no lo considera una fuente validada.
Los errores de socket son terminales y se notifican por stderr/salida no cero.
`close` desde Node es una cancelación inmediata, no un vaciado garantizado.

Telemetría JSON acotada por stdout: bytes enviados correctamente, datagramas,
paquetes nulos, bytes descartados y kbps de la última ventana. El adaptador
expone `engine: rust`. El pico y la duración de la cola interna aún no se miden:
se devuelven como `null`, y `steady` es `false` (no se inventan medidas).
`pipe_queue_kb` mide sólo el pipe del proceso Node.

## Pruebas y próximos pasos

- Unitarias Rust: validación, nulos MPEG-TS, lecturas fragmentadas,
  resincronización y acotación ante basura.
- Adaptador Node: opt-in, compatibilidad/fallback, ciclo de vida, telemetría,
  exceso de cola y binario ausente.
- Integración con binario real: receptor UDP local, orden de payload,
  fragmentación, EOF y rechazo de configuración inválida.
- Workflow `.github/workflows/rust.yml`: Clippy, unitarias, compilación release
  y pruebas Node con el binario real.

Antes de ampliar la migración: ejecutar esas pruebas con Rust y comparar CPU,
RSS, bitrate recibido y pico/media con 1/10/100 canales. Después añadir paridad
RTP, multicast con NIC específica y control automático; separar contratos de
APIs/autenticación/persistencia antes de sustituir el servidor HTTP. Una
reescritura de UI a WebAssembly no es necesaria para migrar el backend.
