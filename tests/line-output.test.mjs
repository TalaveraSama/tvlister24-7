import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLineOutput, validLineOutput } from '../server/lineOutput.js';
test('line preference and backward compatible explicit output precedence', () => {
  assert.equal(resolveLineOutput(undefined, 'ts', 'hls'), 'ts');
  assert.equal(resolveLineOutput(undefined, 'hls', 'ts'), 'hls');
  assert.equal(resolveLineOutput(undefined, 'inherit', 'ts'), 'ts');
  assert.equal(resolveLineOutput('m3u8', 'ts', 'ts'), 'hls');
  assert.equal(resolveLineOutput('mnf', 'ts'), 'mnf');
  assert.equal(resolveLineOutput(undefined, undefined, undefined), 'hls');
  assert.equal(resolveLineOutput('invalid', 'ts'), 'ts');
  for (const value of ['inherit', 'hls', 'ts']) assert.ok(validLineOutput(value));
  for (const value of [null, '', [], 'm3u8']) assert.equal(validLineOutput(value), false);
});
