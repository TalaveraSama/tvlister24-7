/** Wait for a genuinely released slot. Never evict an existing viewer. */
export async function waitForPlaybackSlot(attempt, {
  waitMs = 2000, intervalMs = 100, cancelled = () => false,
  now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
} = {}) {
  const deadline = now() + waitMs;
  for (;;) {
    if (cancelled()) return { allowed: false, error: 'Solicitud cancelada' };
    const result = attempt();
    if (result.allowed || now() >= deadline) return result;
    await sleep(Math.min(intervalMs, Math.max(0, deadline - now())));
  }
}
