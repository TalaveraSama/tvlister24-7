#!/usr/bin/env node
// Standalone pacing regression tests. WK2500 integration was retired.
process.env.TVLISTER_CATV_PACER = 'on';
let fails = 0;
const ok = (label, condition, extra = '') => {
  if (!condition) fails += 1;
  console.log(`${condition ? 'ok' : 'FALLO'} ${label} ${extra}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// ===================== 1. Detalles del pacer (sin red) ======================
const { CatvUdpPacer, buildNullDatagram, createCatvPacer } = await import('../server/catvUdpPacer.js');

{
  const dg = buildNullDatagram(1316);
  let aligned = true;
  for (let i = 0; i < 1316; i += 188) {
    if (dg[i] !== 0x47) aligned = false;
    const pid = ((dg[i + 1] & 0x1f) << 8) | dg[i + 2];
    if (pid !== 0x1fff) aligned = false;
  }
  ok('El relleno CBR son paquetes nulos TS válidos (PID 0x1FFF, 7 por datagrama)', aligned);
}

{
  // RTP: cabecera de 12 bytes, PT 33 y secuencia creciente.
  const out = [];
  const pacer = new CatvUdpPacer({ host: 'x', port: 1, rtp: true, targetKbps: 2000, send: (b) => out.push(b) });
  pacer.push(Buffer.alloc(1316 * 20, 0x47));
  await sleep(120);
  await pacer.close();
  const first = out[0] || Buffer.alloc(0);
  ok('RTP: versión 2 y payload type 33 (MPEG-TS)', first[0] === 0x80 && first[1] === 33, `0x${first[0]?.toString(16)}/pt ${first[1]}`);
  ok('RTP: datagrama = cabecera 12 + 1316 de TS', out.every((b) => b.length === 1328), `${first.length} bytes`);
  const seqs = out.slice(0, 5).map((b) => b.readUInt16BE(2));
  const creciente = seqs.every((s, i) => i === 0 || s === ((seqs[i - 1] + 1) & 0xffff));
  ok('RTP: la secuencia sube de uno en uno', creciente, seqs.join(','));
}

{
  // Si el origen se corta, la portadora sigue con nulos (el modulador no ve un
  // hueco) pero el panel puede saber que no hay datos reales.
  const pacer = new CatvUdpPacer({ host: 'x', port: 1, targetKbps: 2500, send: () => {} });
  pacer.push(Buffer.alloc(1316 * 100, 0x47));
  await sleep(4500); // el relleno arranca al segundo de tener datos y tarda en estabilizarse
  const st = pacer.stats();
  await pacer.close();
  ok(
    'Origen cortado: la portadora se mantiene con relleno (y se marca sin datos)',
    st.null_pct > 50 && st.idle_payload_ms > 500 && st.sent_kbps > 2000,
    `relleno ${st.null_pct}% · ${st.idle_payload_ms} ms sin datos · ${st.sent_kbps} kbps`
  );
}

{
  // Contrapresión: una cola enorme no se tira, se espera.
  const sent = [];
  const pacer = new CatvUdpPacer({ host: 'x', port: 1, targetKbps: 1000, send: (b) => sent.push(b.length) });
  const antes = sent.length;
  pacer.push(Buffer.alloc(1024 * 1024, 0x47));
  ok('Contrapresión: avisa cuando la cola pasó el máximo', pacer.needsDrain() === true, `${Math.round(pacer.queuedBytes / 1024)} KB en cola`);
  pacer.drain(3000);
  await sleep(3400); // el reloj del pacer no mantiene vivo el proceso: se espera con un timer normal
  const despues = sent.length;
  ok('Contrapresión: `drain()` no pierde datos (sigue enviando)', despues > antes, `${despues - antes} datagramas`);
  await pacer.close();
}

{
  // Objetivo automático: con un origen de 2 Mbps el pacer debe quedarse cerca
  // de 2 Mbps (+10 %), no en 30 Mbps ni en el arranque de 3 Mbps.
  const sent = [];
  const pacer = new CatvUdpPacer({ host: 'x', port: 1, send: (b) => sent.push(b.length) });
  const CHUNK = Math.round((2000 * 1000 / 8) * 2);
  const data = Buffer.alloc(CHUNK, 0x47);
  const feeder = setInterval(() => pacer.push(data), 2000);
  pacer.push(data);
  await sleep(26000);
  clearInterval(feeder);
  await pacer.close();
  const st = pacer.stats();
  ok(
    'Objetivo automático: se ajusta al bitrate real del canal (2 Mbps)',
    st.target_kbps >= 2000 && st.target_kbps <= 2600,
    `objetivo ${st.target_kbps} kbps · pico ${st.peak_kbps} kbps · relleno ${st.null_pct}%`
  );
  ok('Objetivo automático: la salida queda plana', st.burst_ratio > 0 && st.burst_ratio <= 1.3, `pico/media ${st.burst_ratio}`);
}

{
  // Bucle de eventos cargado (SQLite, HTTP, 100 canales): el pacer no debe
  // perder ritmo por ello. Fue un fallo real: con el crédito limitado a 12 ms,
  // un retraso de 100 ms dejaba la salida corta y la cola crecía sin fin.
  const pacer = new CatvUdpPacer({ host: 'x', port: 1, targetKbps: 2250, send: () => {} });
  const CHUNK = Math.round((2000 * 1000 / 8) * 2);
  const data = Buffer.alloc(CHUNK, 0x47);
  const feeder = setInterval(() => pacer.push(data), 2000);
  const busy = setInterval(() => {
    const t = Date.now();
    while (Date.now() - t < 8) {
      /* bloquea el hilo 8 ms cada 30 ms */
    }
  }, 30);
  pacer.push(data);
  await sleep(8000);
  clearInterval(feeder);
  clearInterval(busy);
  const st = pacer.stats();
  await pacer.close();
  ok(
    'Con el bucle de eventos cargado mantiene el ritmo (sin quedarse corto)',
    st.sent_kbps > 2250 * 0.9 && st.sent_kbps < 2250 * 1.1,
    `${st.sent_kbps} kbps de 2250 · cola ${st.queue_ms} ms`
  );
}

{
  // Por defecto está APAGADO: la salida nativa vuelve a ser la de siempre.
  const guardado = process.env.TVLISTER_CATV_PACER;
  delete process.env.TVLISTER_CATV_PACER;
  const off = createCatvPacer({ slotRow: { udp_host: '127.0.0.1', udp_port: 1 }, transport: { pktSize: 1316 } });
  process.env.TVLISTER_CATV_PACER = guardado;
  ok('Por defecto NO se usa el pacer (salida nativa de siempre)', off === null);
}

{
  // Origen desalineado (empieza a mitad de paquete): el pacer resincroniza a
  // 0x47. Sin esto, todos los datagramas salen corridos y el modulador congela.
  const out = [];
  const pacer = new CatvUdpPacer({ host: 'x', port: 1, targetKbps: 3000, send: (b) => out.push(b) });
  const base = Buffer.alloc(188 * 20, 0xff);
  for (let i = 0; i < base.length; i += 188) {
    base[i] = 0x47;
    base[i + 1] = 0x11;
    base[i + 2] = 0x02;
    base[i + 3] = 0x10;
  }
  pacer.push(base.subarray(100)); // arranca 100 bytes dentro de un paquete
  await sleep(400);
  await pacer.close();
  const dg = out.find((b) => b.length === 1316) || Buffer.alloc(0);
  let alineado = Boolean(dg.length);
  for (let i = 0; i < dg.length; i += 188) if (dg[i] !== 0x47) alineado = false;
  ok('Origen desalineado: el pacer resincroniza a 0x47', alineado, `${out.length} datagrama(s), resyncs ${pacer.stats().resyncs}`);
}

console.log(`${fails} fallo(s)`);
process.exitCode = fails ? 1 : 0;
