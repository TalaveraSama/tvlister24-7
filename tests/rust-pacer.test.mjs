import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RustCatvPacer, canUseRustPacer } from '../server/rustCatvPacer.js';
import { createCatvPacer, CatvUdpPacer } from '../server/catvUdpPacer.js';

const options = { host: '127.0.0.1', port: 1234, targetKbps: 3000, pktSize: 1316 };

test('opt-in, protocol compatibility, worker lifecycle and bounds', async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'rust-pacer-test-'));
  const saved = { ...process.env };
  const workers = [];
  try {
    const bin = path.join(tmp, 'worker');
    writeFileSync(bin, `#!/usr/bin/env node
process.stdin.on('data', () => console.log(JSON.stringify({sent_bytes:1316,datagrams:1,sent_kbps:3000,null_packets:0})));
`, { mode: 0o755 });
    process.env.TVLISTER_RUST_PACER_BIN = bin;
    delete process.env.TVLISTER_CATV_PACER_ENGINE;
    assert.equal(canUseRustPacer(options), false);
    process.env.TVLISTER_CATV_PACER_ENGINE = 'rust';
    assert.equal(canUseRustPacer(options), true);
    for (const over of [{ rtp: true }, { targetKbps: 0 }, { bindIp: '10.0.0.1' }, { send() {} }, { host: 'example.org' }]) {
      assert.equal(canUseRustPacer({ ...options, ...over }), false);
    }
    process.env.TVLISTER_CATV_PACER = 'on';
    const factory = createCatvPacer({ slotRow: { udp_host: options.host, udp_port: options.port, muxrate_kbps: 3000 } });
    workers.push(factory);
    assert.ok(factory instanceof RustCatvPacer);
    assert.equal(factory.child, null);
    const fallback = createCatvPacer({ slotRow: { udp_host: options.host, udp_port: options.port } });
    workers.push(fallback);
    assert.ok(fallback instanceof CatvUdpPacer);
    factory.push(Buffer.alloc(188));
    for (let i = 0; i < 100 && !factory.stats().datagrams; i++) await delay(20);
    assert.equal(factory.stats().sent_bytes, 1316);
    await factory.close();
    assert.equal(factory.stopped, true);
    assert.equal(factory.push(Buffer.alloc(188)), false);
    assert.equal(factory.waiters.size, 0);

    const overflow = new RustCatvPacer(options);
    workers.push(overflow);
    assert.equal(overflow.push(Buffer.alloc(1024 * 1024 + 1)), false);
    assert.equal(overflow.stopped, true);
    assert.match(overflow.lastError, /contrapresión/);

    process.env.TVLISTER_RUST_PACER_BIN = path.join(tmp, 'missing');
    assert.equal(canUseRustPacer(options), false);
    const missing = new RustCatvPacer(options);
    workers.push(missing);
    missing.start();
    await delay(100);
    assert.equal(missing.stopped, true);
    assert.ok(missing.socketErrors > 0);
    await missing.drain();
  } finally {
    for (const worker of workers) await worker.close();
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    rmSync(tmp, { recursive: true, force: true });
  }
});
