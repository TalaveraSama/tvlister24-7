// A preference for generated live playlists, not a playback authorization rule.
export function resolveLineOutput(requested, preferred, globalDefault = 'hls') {
  const normalize = (v) => v === 'm3u8' ? 'hls' : v;
  for (const value of [requested, preferred, globalDefault, 'hls']) {
    const format = normalize(value);
    if (['hls', 'ts', 'mnf'].includes(format)) return format;
  }
}
export function validLineOutput(value) {
  return ['inherit', 'hls', 'ts'].includes(value);
}
