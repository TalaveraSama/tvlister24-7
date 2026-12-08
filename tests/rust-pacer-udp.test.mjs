// Real binary test: run after cargo build. No external network or dependencies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rustPacerBinary } from '../server/rustCatvPacer.js';

test('native worker resynchronizes fragmented TS, pads EOF and exits', { timeout: 10000 }, async () => {
  const rx = dgram.createSocket('udp4');
  let child;
  try {
    rx.bind(0, '127.0.0.1');
    await once(rx, 'listening');
    const packets = [];
    rx.on('message', (buf) => packets.push(buf));
    child = spawn(rustPacerBinary(), [`127.0.0.1:${rx.address().port}`, '0.0.0.0', '3000', '1316', '16', '0']);
    let errors = '';
    child.stderr.on('data', (buf) => { errors += buf; });
    const finished = once(child, 'exit');
    const ts = Buffer.alloc(188, 0xab);
    ts[0] = 0x47;
    const input = Buffer.concat([Buffer.from([0, 1, 2]), ...Array.from({ length: 9 }, () => ts)]);
    child.stdin.write(input.subarray(0, 79));
    child.stdin.end(input.subarray(79));
    const [code] = await finished;
    assert.equal(code, 0, errors);
    // UDP events can arrive just after child exit.
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(packets.length, 2);
    const joined = Buffer.concat(packets);
    assert.deepEqual(joined.subarray(0, 188 * 9), Buffer.concat(Array.from({ length: 9 }, () => ts)));
    for (let off = 188 * 9; off < joined.length; off += 188) {
      assert.deepEqual([...joined.subarray(off, off + 4)], [0x47, 0x1f, 0xff, 0x10]);
    }
  } finally {
    child?.kill();
    rx.close();
  }
});

test('native worker rejects invalid bitrate without opening a stream', { timeout: 5000 }, async () => {
  const child = spawn(rustPacerBinary(), ['127.0.0.1:1234', '0.0.0.0', '0', '1316', '16', '1']);
  child.stderr.resume();
  const [code] = await once(child, 'exit');
  assert.equal(code, 1);
});
