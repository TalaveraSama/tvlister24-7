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
