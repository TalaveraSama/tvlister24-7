// A preference for generated live playlists, not a playback authorization rule.
export function resolveLineOutput(requested, preferred, globalDefault = 'ts') {
  const normalize = (v) => v === 'm3u8' ? 'hls' : v;
  for (const value of [requested, preferred, globalDefault, 'ts']) {
    const format = normalize(value);
    if (['hls', 'ts', 'mnf'].includes(format)) return format;
  }
}
export function validLineOutput(value) {
  return ['inherit', 'hls', 'ts'].includes(value);
}

export function advertisedLineOutputs(preferred, globalDefault) {
  const format = resolveLineOutput(undefined, preferred, globalDefault);
  return format === 'hls' ? ['m3u8', 'ts', 'mnf']
    : format === 'mnf' ? ['mnf', 'ts', 'm3u8'] : ['ts', 'm3u8', 'mnf'];
}

// Deliberate one-time policy change for TS-first rollout; subsequent admin edits persist.
export function migrateTsPrimary(db) {
  const key = 'ts_primary_rc3_applied';
  if (db.prepare('SELECT value FROM settings WHERE key = ?').get(key)) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    const prior = db.prepare("SELECT value FROM settings WHERE key = 'default_output_format'").get()?.value || '';
    const save = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    save.run('ts_primary_previous_output', prior);
    save.run('default_output_format', 'ts');
    save.run(key, '1');
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
