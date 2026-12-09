import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLineOutput, validLineOutput, advertisedLineOutputs, migrateTsPrimary } from '../server/lineOutput.js';
test('line preference and backward compatible explicit output precedence', () => {
  assert.equal(resolveLineOutput(undefined, 'ts', 'hls'), 'ts');
  assert.equal(resolveLineOutput(undefined, 'hls', 'ts'), 'hls');
  assert.equal(resolveLineOutput(undefined, 'inherit', 'ts'), 'ts');
  assert.equal(resolveLineOutput('m3u8', 'ts', 'ts'), 'hls');
  assert.equal(resolveLineOutput('mnf', 'ts'), 'mnf');
  assert.equal(resolveLineOutput(undefined, undefined, undefined), 'ts');
  assert.equal(resolveLineOutput('invalid', 'ts'), 'ts');
  for (const value of ['inherit', 'hls', 'ts']) assert.ok(validLineOutput(value));
  for (const value of [null, '', [], 'm3u8']) assert.equal(validLineOutput(value), false);
});

test('TS primary advertised first, HLS remains explicit alternative', () => {
  assert.deepEqual(advertisedLineOutputs('inherit', 'ts'), ['ts','m3u8','mnf']);
  assert.deepEqual(advertisedLineOutputs('hls','ts'), ['m3u8','ts','mnf']);
});
test('migration switches global once and preserves later choices and per-line preferences', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY,value TEXT); INSERT INTO settings VALUES ('default_output_format','hls'); CREATE TABLE lines (preferred_output TEXT); INSERT INTO lines VALUES ('hls');");
  migrateTsPrimary(db);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='default_output_format'").get().value,'ts');
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='ts_primary_previous_output'").get().value,'hls');
  db.exec("UPDATE settings SET value='hls' WHERE key='default_output_format'");
  migrateTsPrimary(db);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='default_output_format'").get().value,'hls');
  assert.equal(db.prepare('SELECT preferred_output FROM lines').get().preferred_output,'hls');
  db.close();
});
