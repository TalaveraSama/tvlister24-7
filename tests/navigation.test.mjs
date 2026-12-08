import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { navigation, getNavigation } from '../src/lib/navigation.js';

test('admin destinations are grouped, unique and match actual App routes', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const items = getNavigation('admin').flatMap((group) => group.items);
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
  assert.equal(items.length, 15);
  for (const item of items) assert.ok(app.includes(`activeTab === '${item.id}'`), item.id);
  assert.ok(!JSON.stringify(navigation).toLowerCase().includes('wk2500'));
});

test('reseller sees only permitted destinations; missing/unknown roles fail closed', () => {
  assert.deepEqual(getNavigation('reseller').flatMap((group) => group.items.map((item) => item.id)), ['dashboard', 'lines']);
  assert.deepEqual(getNavigation(undefined), []);
  assert.deepEqual(getNavigation('unknown'), []);
});

test('section search ignores accents/case and excludes empty groups', () => {
  assert.deepEqual(getNavigation('admin', 'PELICULAS').flatMap((group) => group.items.map((item) => item.id)), ['vod']);
  assert.equal(getNavigation('admin', 'infraestructura')[0].items.length, 5);
  assert.deepEqual(getNavigation('reseller', 'servidores'), []);
  assert.deepEqual(getNavigation('admin', 'no existe'), []);
});

test('WK2500 runtime is removed, including CLI imports and startup hooks', () => {
  const server = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  const cli = readFileSync(new URL('../scripts/tvlister-admin.sh', import.meta.url), 'utf8');
  assert.ok(!server.includes('wk2500Manager'));
  assert.ok(!server.includes('resumeEnabledWk2500'));
  assert.ok(!cli.includes('./server/wk2500Manager'));
  assert.ok(server.includes("res.status(410).json"));
  assert.equal(existsSync(new URL('../src/pages/Wk2500CatvPage.jsx', import.meta.url)), false);
});
