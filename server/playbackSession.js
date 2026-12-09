import crypto from 'node:crypto';
export function playbackSessionId(value) {
  return typeof value === 'string' && /^[a-f0-9]{48}$/.test(value) ? value : crypto.randomBytes(24).toString('hex');
}
export function tagHlsManifest(text, session) {
  const tag = (uri) => {
    if (!uri || /^(data:|skd:)/i.test(uri)) return uri;
    const hashIndex = uri.indexOf('#');
    const hash = hashIndex >= 0 ? uri.slice(hashIndex) : '';
    const base = hashIndex >= 0 ? uri.slice(0, hashIndex) : uri;
    const clean = base.replace(/([?&])_session=[^&]*/g, '$1').replace(/[?&]$/, '');
    return clean + (clean.includes('?') ? '&' : '?') + '_session=' + session + hash;
  };
  return text.split('\n').map(line => line.startsWith('#') ? line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${tag(uri)}"`) : line.trim() ? tag(line.trim()) : line).join('\n');
}
