/** Optional, fixed-rate UDP worker. No shell, no native Node ABI dependency. */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_BIN = fileURLToPath(new URL('../rust/udp-pacer/target/release/tvlister-udp-pacer', import.meta.url));
const MAX_PENDING = 1024 * 1024;

export function rustPacerBinary() {
  return path.resolve(process.env.TVLISTER_RUST_PACER_BIN || DEFAULT_BIN);
}

export function canUseRustPacer(opts) {
  // Automatic rate tuning, RTP and custom multicast interfaces stay on the
  // existing implementation until those protocols have native parity tests.
  return process.env.TVLISTER_CATV_PACER_ENGINE === 'rust'
    && !opts.send && !opts.rtp && !opts.bindIp && isIPv4(opts.host)
    && Number.isInteger(opts.port) && opts.port > 0 && opts.port <= 65535
    && opts.targetKbps >= 100 && opts.targetKbps <= 200000
    && Number.isInteger(opts.targetKbps) && existsSync(rustPacerBinary());
}

export class RustCatvPacer {
  constructor(opts) {
    this.opts = opts;
    this.stopped = false;
    this.child = null;
    this.lastError = '';
    this.socketErrors = 0;
    this.telemetry = {};
    this.lastPayloadAt = 0;
    this.waiters = new Set();
  }

  start() {
    if (this.stopped || this.child) return;
    const o = this.opts;
    const child = spawn(rustPacerBinary(), [
      `${o.host}:${o.port}`, '0.0.0.0', String(o.targetKbps),
      String(o.pktSize === 188 ? 188 : 1316),
      String(Math.min(255, Math.max(1, Number(o.ttl) || 16))), o.fill === false ? '0' : '1'
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;
    const fail = (error) => {
      if (this.stopped) return;
      this.lastError = String(error?.message || error).slice(0, 160);
      this.socketErrors += 1;
      // Do not silently switch sockets or replay buffered video on failure.
      this.close();
    };
    child.on('error', fail);
    child.stdin.on('error', fail);
    child.once('exit', (code, signal) => {
      if (!this.stopped) fail(`worker Rust terminado (${code ?? signal})`);
    });
    let pending = '';
    child.stdout.on('data', (data) => {
      pending += data.toString();
      if (pending.length > 16384) return fail('telemetría Rust fuera de límite');
      let end;
      while ((end = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 1);
        try { this.telemetry = JSON.parse(line); } catch { fail('telemetría Rust inválida'); }
      }
    });
    child.stderr.on('data', (data) => { this.lastError = data.toString().trim().slice(0, 160); });
  }

  push(chunk) {
    if (this.stopped) return false;
    if (!this.child) this.start();
    const input = this.child.stdin;
    // Protect callers that ignore backpressure (e.g. some UDP producers).
    // Stopping is explicit; accepting indefinitely would exhaust the panel.
    if (input.writableLength + chunk.length > MAX_PENDING) {
      this.lastError = 'cola Rust excedida: el productor no respetó la contrapresión';
      this.socketErrors += 1;
      this.close();
      return false;
    }
    if (chunk.length) this.lastPayloadAt = performance.now();
    return input.write(chunk);
  }

  needsDrain() { return !this.stopped && Boolean(this.child?.stdin.writableNeedDrain); }

  drain(timeoutMs = 15000) {
    if (!this.needsDrain()) return Promise.resolve();
    return new Promise((resolve) => {
      const input = this.child.stdin;
      const done = () => {
        clearTimeout(timer);
        input.off('drain', done);
        this.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(() => {
        this.lastError = 'timeout de contrapresión del worker Rust';
        this.socketErrors += 1;
        this.close();
      }, timeoutMs);
      timer.unref?.();
      this.waiters.add(done);
      input.once('drain', done);
    });
  }

  async feed(chunk) { this.push(chunk); await this.drain(); }

  stats() {
    const t = this.telemetry;
    return {
      engine: 'rust', target_kbps: this.opts.targetKbps, target_mode: 'fijo',
      sent_kbps: t.sent_kbps || 0, sent_bytes: t.sent_bytes || 0,
      datagrams: t.datagrams || 0, null_packets: t.null_packets || 0,
      null_pct: t.datagrams ? Math.round(100 * (t.null_packets || 0) / (t.datagrams * ((this.opts.pktSize === 188 ? 188 : 1316) / 188))) : 0,
      idle_payload_ms: this.lastPayloadAt ? Math.round(performance.now() - this.lastPayloadAt) : 0,
      // Peak/worker-queue measurements are not implemented yet. Do not claim stability.
      peak_kbps: null, max_peak_kbps: null, steady: false, queue_ms: null,
      discarded_bytes: t.discarded_bytes || 0,
      // This is the Node pipe queue, not a fabricated worker queue estimate.
      pipe_queue_kb: Math.round((this.child?.stdin.writableLength || 0) / 1024),
      rtp: false, pkt_size: this.opts.pktSize === 188 ? 188 : 1316,
      socket_errors: this.socketErrors, last_error: this.lastError,
      stopped: this.stopped
    };
  }

  async close() {
    if (this.stopped) return;
    this.stopped = true;
    for (const done of this.waiters) done();
    this.child?.stdin.destroy();
    this.child?.kill('SIGTERM');
  }
}
