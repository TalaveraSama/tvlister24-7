import { guardTsResponse } from './tsDelivery.js';
import { spawn } from 'node:child_process';

// Per-viewer copy/remux: owns its process until the HTTP response ends.
export function pipeContinuousTs(req, res, { bin, url, userAgent = 'TVLister', spawnProcess = spawn }) {
  if (res.destroyed || req.aborted) return null;
  guardTsResponse(req, res);
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'error',
    '-probesize', '5000000', '-analyzeduration', '4000000',
    '-fflags', '+genpts+discardcorrupt', '-rw_timeout', '10000000', '-user_agent', userAgent, '-i', url,
    '-map', '0:v:0?', '-map', '0:a:0?', '-c', 'copy',
    '-f', 'mpegts', '-mpegts_flags', '+resend_headers',
    '-muxdelay', '0', '-muxpreload', '0', '-flush_packets', '1', 'pipe:1'];
  let child;
  try { child = spawnProcess(bin, args, { stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch { res.status(502).end('No se pudo iniciar la entrega TS'); return null; }
  let ended = false;
  let killTimer;
  const stop = () => {
    if (ended) return;
    ended = true;
    child.stdout?.unpipe(res);
    child.kill('SIGTERM');
    killTimer = setTimeout(() => { if (child.exitCode == null && child.signalCode == null) child.kill('SIGKILL'); }, 2000);
    killTimer.unref?.();
  };
  res.once('close', stop);
  child.once('error', () => {
    if (!res.destroyed && !res.writableEnded) {
      if (!res.headersSent) res.status(502);
      res.end();
    }
    stop();
  });
  child.once('close', () => {
    ended = true;
    clearTimeout(killTimer);
    if (!res.destroyed && !res.writableEnded) {
      if (!res.headersSent) res.status(502);
      res.end();
    }
  });
  res.setHeader('Content-Type', 'video/mp2t');
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  child.stdout.pipe(res);
  return child;
}
