# v2.6.71-rc.6 — directo solo TS (opt-in)

TVLISTER_LIVE_TS_ONLY=1 obliga salida TS en listas de directo, incluso ante output=hls o preferencia HLS por línea. API Xtream anuncia únicamente ['ts']. Rechaza .m3u8 de directo, hls_out, hls_proxy y MNF públicos con 403. No envía TS disfrazado de manifiesto. La ruta corta sin extensión usa TS.

No convierte clientes que tengan HLS guardado: deben seleccionar TS/recargar lista. La WebTV que depende de HLS puede dejar de reproducir directos; previews de administrador permanecen disponibles. VOD/catch-up mantienen sus propias rutas y formatos. No se modifica la segmentación interna necesaria para producir TS. En un despliegue con nodos, activar política en todos y comprobar la salida de cada edge; no garantiza políticas remotas.

Configuración reversible por drop-in de systemd, sin cambiar base:

```
[Service]
Environment=TVLISTER_LIVE_TS_ONLY=1
```

Mantiene todas las correcciones y limitaciones de rc.5. Es versión de prueba, no latest estable. 44 pruebas aprobadas, build correcto; sin validación con televisores reales. Rechazar HLS no asegura que todas las apps cambien automáticamente a TS.
