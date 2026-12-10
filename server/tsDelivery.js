// Shared live feeds cannot pause a producer for one slow viewer. Never drop
// arbitrary MPEG-TS packets; close only the lagging response instead.
export function createTsResponseWriter(res, { maxBufferedBytes = 2 * 1024 * 1024 } = {}) {
  return chunk => {
    if (res.destroyed || res.writableEnded) return false;
    if (res.writableLength + chunk.length > maxBufferedBytes) {
      res.destroy();
      return false;
    }
    return res.write(chunk);
  };
}

// Watches the individual response, not the shared channel. A player must
// reconnect after closure; never restart a healthy producer for one viewer.
export function guardTsResponse(req, res, {
  startupMs = 20000, idleMs = 20000, blockedMs = 10000,
  now = Date.now, schedule = setInterval, cancel = clearInterval,
  onTimeout = () => {}
} = {}) {
  if (res.__tsGuard) return res.__tsGuard;
  req.socket?.setNoDelay?.(true);
  req.socket?.setKeepAlive?.(true, 15000);
  req.socket?.setTimeout?.(0);
  const started = now();
  let lastData = null, blockedAt = null, stopped = false;
  const original = res.write;
  const write = function(chunk, ...args) {
    const result = original.call(this, chunk, ...args);
    if (chunk?.length) lastData = now();
    if (!result && blockedAt === null) blockedAt = now();
    return result;
  };
  const drain = () => { blockedAt = null; };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancel(timer);
    res.removeListener('drain', drain);
    res.removeListener('close', stop);
    res.removeListener('finish', stop);
    if (res.write === write) res.write = original;
    delete res.__tsGuard;
  };
  const tick = () => {
    if (res.destroyed || res.writableEnded) return stop();
    const elapsed = now();
    const reason = blockedAt !== null && elapsed-blockedAt >= blockedMs ? 'slow_client'
      : lastData === null && elapsed-started >= startupMs ? 'startup_timeout'
      : lastData !== null && elapsed-lastData >= idleMs ? 'source_idle' : null;
    if (!reason) return;
    stop();
    try { onTimeout(reason); } catch { /* metrics must never break delivery */ }
    res.destroy();
  };
  const timer = schedule(tick, 1000);
  timer.unref?.();
  res.write = write;
  res.on('drain', drain);
  res.once('close', stop);
  res.once('finish', stop);
  res.__tsGuard = {stop};
  return res.__tsGuard;
}
