import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';

const names = ['DashboardPage', 'LiveStreamsPage', 'VodPage', 'Channels247Page', 'UsersDevicesPage', 'BouquetsPage', 'ResellersPage', 'ServersSecurityPage', 'HeadendNodesPage', 'Flussonic2312Page', 'IngestProtocolsPage', 'FfmpegEnginePage', 'XuiImportPage', 'AccessCodesPage', 'EpgMessagesPage'];
const temp = new URL('../.tmp-harness/all-admin-tests/', import.meta.url);
await mkdir(temp, { recursive: true });
await build({ entryPoints: names.map((name) => `src/pages/${name}.jsx`), bundle: true, platform: 'node', format: 'esm', packages: 'external', outdir: temp.pathname, outExtension: { '.js': '.mjs' } });
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://panel.test' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
window.scrollTo = () => {};
const { createRoot } = await import('react-dom/client');
const fixtures = {
  '/api/system': { servers: [], profiles: [], firewall: [], settings: {}, admins: [], snapshots: [], telemetry: {} },
  '/api/system/readiness': { checks: [] },
  '/api/system/ffmpeg-efficiency': { workers: [], optimizations: [] },
  '/api/system/ffmpeg-engine': { config: {}, defaults: {}, presets: [] },
  '/api/xui/detect': { localSqlBackups: [] },
  '/api/resellers': { resellers: [], logs: [] },
  '/api/ingest/status': { endpoints: [], running: false },
  '/api/epg': { sources: [], programs: [] },
  '/api/messages': { messages: [], claims: [] },
  '/api/devices/registry': null,
  '/api/flussonic-2312/servers': { servers: [], totalPanelStreams: 0 },
  '/api/headend/existing-summary': { hosts: [], totalUnassigned: 0 },
  '/api/flussonic-2312/panel-hosts-summary': { hosts: [] }
};
for (const url of ['/api/streams', '/api/categories', '/api/vod', '/api/vod/folders', '/api/series', '/api/channels247', '/api/lines', '/api/bouquets', '/api/packages', '/api/headend/nodes']) fixtures[url] = [];
globalThis.fetch = async (url) => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => structuredClone(fixtures[url] ?? {}) });

test('all 15 administrative destinations mount with empty-service fixtures', async (t) => {
  try {
    for (const name of names) await t.test(name, async () => {
      const { default: Page } = await import(new URL(`${name}.mjs`, temp));
      const root = createRoot(document.getElementById('root'));
      try {
        await act(async () => { root.render(React.createElement(Page, { user: { role: 'admin', username: 'operator' }, onPreview() {}, setActiveTab() {}, onRefreshUser() {} })); });
        assert.ok(document.getElementById('root').textContent.trim().length > 0);
        assert.ok(!document.getElementById('root').textContent.includes('WK2500'));
      } finally { await act(async () => root.unmount()); }
    });
  } finally {
    dom.window.close();
    await rm(temp, { recursive: true, force: true });
  }
});
