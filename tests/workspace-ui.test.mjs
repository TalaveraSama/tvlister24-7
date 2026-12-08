import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';

const temp = new URL('../.tmp-harness/workspace-tests/', import.meta.url);
await mkdir(temp, { recursive: true });
await build({ entryPoints: ['src/pages/LoginPage.jsx', 'src/pages/BouquetsPage.jsx', 'src/pages/UsersDevicesPage.jsx', 'src/pages/ResellersPage.jsx'], bundle: true, platform: 'node', format: 'esm', packages: 'external', outdir: temp.pathname, outExtension: { '.js': '.mjs' } });
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://panel.test' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
const { default: Login } = await import(new URL('LoginPage.mjs', temp));
const { default: Bouquets } = await import(new URL('BouquetsPage.mjs', temp));
const { default: Lines } = await import(new URL('UsersDevicesPage.mjs', temp));
const { default: Resellers } = await import(new URL('ResellersPage.mjs', temp));
const host = document.getElementById('root');
let root;
const requests = [];
const click = async (element) => { assert.ok(element, 'Control exists'); await act(async () => { element.click(); }); };
const input = async (element, value) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
    element.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};
const button = (text) => [...host.querySelectorAll('button')].find((item) => item.textContent.includes(text));
const mount = async (Component, props = {}) => { root = createRoot(host); await act(async () => { root.render(React.createElement(Component, props)); }); };
const unmount = async () => { if (root) await act(async () => root.unmount()); root = null; };
const respond = (data, status = 200) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => structuredClone(data) });

test('modernized workspace interactions', async (t) => {
  try {
    await t.test('login preserves credentials contract, visibility, error and WebTV', async () => {
      let loggedIn; let portal = 0; let deny = true;
      globalThis.fetch = async (url, options) => {
        requests.push({ url, options });
        return deny ? respond({ error: 'Credenciales incorrectas' }, 401) : respond({ token: 'test-token', user: { username: 'operator' } });
      };
      await mount(Login, { onLoginSuccess: (user) => { loggedIn = user; }, onOpenWebTv: () => portal++ });
      assert.ok(host.querySelector('[type="submit"]').disabled);
      await input(host.querySelector('#panel-username'), ' operator ');
      await input(host.querySelector('#panel-password'), 'secret');
      await click(host.querySelector('[aria-label="Mostrar contraseña"]'));
      assert.equal(host.querySelector('#panel-password').type, 'text');
      await click(host.querySelector('[type="submit"]'));
      assert.match(host.querySelector('[role="alert"]').textContent, /Credenciales incorrectas/);
      assert.deepEqual(JSON.parse(requests.at(-1).options.body), { username: 'operator', password: 'secret' });
      deny = false;
      await click(host.querySelector('[type="submit"]'));
      assert.equal(loggedIn.username, 'operator');
      assert.equal(localStorage.getItem('tvlister_auth_token'), 'test-token');
      await click(button('WebTV'));
      assert.equal(portal, 1);
      await unmount(); localStorage.clear();
    });
    await t.test('bouquet search, unsaved changes, saving and category reorder use existing APIs', async () => {
      const saved = [{ id: 1, name: 'Básico', stream_ids: [10], channel247_ids: [], vod_ids: [] }];
      globalThis.fetch = async (url, options = {}) => {
        requests.push({ url, options });
        if (url === '/api/bouquets/1' && options.method === 'PUT') Object.assign(saved[0], JSON.parse(options.body));
        const data = { '/api/bouquets': saved, '/api/categories': [{ id: 1, name: 'Deportes', type: 'live' }, { id: 2, name: 'Noticias', type: 'live' }], '/api/streams': [{ id: 10, name: 'Canal uno' }, { id: 11, name: 'Canal dos' }], '/api/channels247': [], '/api/vod': [] };
        return respond(data[url] || { ok: true });
      };
      window.confirm = () => false;
      await mount(Bouquets);
      assert.ok(button('Guardar cambios').disabled);
      await input(host.querySelector('[aria-label="Buscar streams en vivo"]'), 'dos');
      assert.equal(host.querySelectorAll('input[type="checkbox"]').length, 1);
      await click(host.querySelector('input[type="checkbox"]'));
      assert.ok(!button('Guardar cambios').disabled);
      await click(button('Categorías'));
      assert.ok(host.querySelector('[aria-label="Buscar bouquets"]'), 'Dirty changes block switching');
      await click(button('Guardar cambios'));
      assert.deepEqual(saved[0].stream_ids, [10, 11]);
      assert.ok(button('Guardar cambios').disabled);
      await click(button('Categorías'));
      await click(host.querySelector('[aria-label="Bajar Deportes"]'));
      const reorder = requests.findLast((item) => item.url === '/api/categories/reorder');
      assert.deepEqual(JSON.parse(reorder.options.body), { orderedIds: [2, 1] });
      await unmount();
    });
    await t.test('lines pagination, search reset and density retain per-row actions', async () => {
      const lines = Array.from({ length: 31 }, (_, i) => ({ id: i + 1, username: `cliente-${String(i + 1).padStart(2, '0')}`, password: 'test', device_type: 'm3u', active_conns: 0, max_connections: 1, active_sessions: [], status: 'active', exp_date: '2027-12-31' }));
      globalThis.fetch = async (url) => respond(url === '/api/lines' ? lines : url === '/api/devices/registry' ? null : []);
      await mount(Lines, { user: { role: 'admin' }, onRefreshUser() {} });
      assert.equal(host.querySelectorAll('tbody tr').length, 25);
      await click(host.querySelector('[title="Página siguiente"]'));
      assert.equal(host.querySelectorAll('tbody tr').length, 6);
      await input(host.querySelector('[aria-label="Buscar líneas y sesiones"]'), 'cliente-01');
      assert.equal(host.querySelectorAll('tbody tr').length, 1);
      assert.match(host.querySelector('tbody').textContent, /cliente-01/);
      await click(button('Vista cómoda'));
      assert.equal(host.querySelector('table').dataset.density, 'comfortable');
      assert.ok(host.querySelector('[title="Editar línea"]'));
      await unmount();
    });
    await t.test('reseller workspaces preserve credit contract and do not encourage duplicate successful adjustments', async () => {
      let failReload = false;
      let adjustments = 0;
      const accounts = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, username: `reseller-${index + 1}`, role: 'reseller', credits: 25, line_count: 2 }));
      globalThis.fetch = async (url, options = {}) => {
        requests.push({ url, options });
        if (url === '/api/resellers/1/credits') {
          adjustments++; failReload = true;
          return respond({ ok: true });
        }
        if (url === '/api/resellers' && failReload) return respond({ error: 'Temporalmente sin conexión' }, 503);
        if (url === '/api/resellers') return respond({ resellers: accounts, logs: [{ id: 1, reseller_username: 'reseller-1', delta: 10, balance_after: 35, reason: 'Recarga', created_at: '2026-12-07' }] });
        if (url === '/api/packages') return respond([{ id: 1, name: 'Mensual', duration_days: 30, cost_credits: 1, max_connections: 1 }]);
        return respond({ ok: true });
      };
      await mount(Resellers);
      assert.equal(host.querySelectorAll('tbody tr').length, 25);
      await click(host.querySelector('[title="Página siguiente"]'));
      assert.equal(host.querySelectorAll('tbody tr').length, 5);
      await input(host.querySelector('[aria-label="Buscar en resellers"]'), 'reseller-1');
      await click([...host.querySelectorAll('tbody button')].find((element) => element.textContent.includes('Créditos')));
      assert.ok(host.querySelector('[role="dialog"]'));
      assert.equal(document.activeElement, host.querySelector('[role="dialog"]'));
      await click(button('Aplicar ajuste'));
      assert.equal(adjustments, 1);
      assert.equal(host.querySelector('[role="dialog"]'), null);
      assert.match(host.querySelector('[role="alert"]').textContent, /Operación aplicada/);
      const creditRequest = requests.findLast((item) => item.url === '/api/resellers/1/credits');
      assert.deepEqual(JSON.parse(creditRequest.options.body), { delta: 10, reason: 'Recarga de créditos' });
      failReload = false;
      await click(button('Actualizar'));
      await click(button('Paquetes'));
      assert.match(host.querySelector('tbody').textContent, /Mensual/);
      await click(host.querySelector('[aria-label="Eliminar paquete Mensual"]'));
      await click(button('Cancelar'));
      assert.equal(requests.filter((item) => item.url === '/api/packages/1' && item.options.method === 'DELETE').length, 0);
      await click(button('Crear paquete'));
      const dialog = host.querySelector('[role="dialog"]');
      const name = dialog.querySelector('input:not([type="number"]):not([type="checkbox"])');
      await input(name, 'Trimestral');
      await click([...dialog.querySelectorAll('button')].find((element) => element.textContent === 'Guardar'));
      const create = requests.findLast((item) => item.url === '/api/packages' && item.options.method === 'POST');
      assert.equal(JSON.parse(create.options.body).name, 'Trimestral');
      await click(button('Movimientos'));
      assert.match(host.querySelector('tbody').textContent, /Recarga/);
      await unmount();
    });
    await t.test('failed bouquet load is visible and retry recovers', async () => {
      globalThis.fetch = async () => respond({ error: 'Servidor no disponible' }, 503);
      await mount(Bouquets);
      assert.match(host.querySelector('[role="alert"]').textContent, /Servidor no disponible/);
      globalThis.fetch = async () => respond([]);
      await click(button('Reintentar carga'));
      assert.equal(host.querySelector('[role="alert"]'), null);
      assert.match(host.textContent, /Crea tu primer bouquet/);
      await unmount();
    });
  } finally {
    await unmount();
    dom.window.close();
    await rm(temp, { recursive: true, force: true });
  }
});
