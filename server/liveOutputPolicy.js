// Deployment-level switch; independent of a client's saved output preference.
export function liveTsOnly() {
  return process.env.TVLISTER_LIVE_TS_ONLY === '1';
}
export function blockedPublicLiveOutput(pathname) {
  return /^\/(?:hls_out|hls_proxy|mnf)\//i.test(pathname)
    || /^\/live\/[^/]+\/[^/]+\/[^/]+\.m3u8$/i.test(pathname);
}
