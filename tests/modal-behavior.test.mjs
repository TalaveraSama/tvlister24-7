import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdir, rm } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import React, { act, useState } from 'react';
const temp = new URL('../.tmp-harness/modal-tests/', import.meta.url);
await mkdir(temp, { recursive: true });
await build({ entryPoints: ['src/components/AdminDialog.jsx', 'src/components/AdminOverlay.jsx', 'src/lib/useUnsavedChanges.js'], bundle: true, splitting: true, platform: 'node', format: 'esm', packages: 'external', outdir: temp.pathname, outExtension: { '.js': '.mjs' } });
const dom = new JSDOM('<!doctype html><html><body><button id="trigger">Abrir</button><div id="root"></div></body></html>', { url: 'http://panel.test' });
globalThis.window = dom.window; globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
const { default: Dialog } = await import(new URL('components/AdminDialog.mjs', temp));
const { default: Overlay } = await import(new URL('components/AdminOverlay.mjs', temp));
const { requestNavigation, useUnsavedChanges } = await import(new URL('lib/useUnsavedChanges.mjs', temp));
const key = async (value, shiftKey = false) => act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, shiftKey, bubbles: true, cancelable: true })));
let root;
const mount = async (element) => { root = createRoot(document.getElementById('root')); await act(async () => root.render(element)); };
const unmount = async () => { if (root) await act(async () => root.unmount()); root = null; };

test('shared admin modal and navigation guard behaviour', async (t) => {
  try {
    await t.test('Escape closes only the topmost modal and restores focus/scroll', async () => {
      const trigger = document.getElementById('trigger'); trigger.focus();
      function Scenario() {
        const [outer, setOuter] = useState(true); const [inner, setInner] = useState(false);
        return outer && React.createElement(Dialog, { title: 'Padre', onClose: () => setOuter(false) },
          React.createElement('button', { onClick: () => setInner(true), id: 'inner-open' }, 'Abrir hijo'),
          inner && React.createElement(Overlay, { className: 'fixed', onClose: () => setInner(false) }, React.createElement('div', null, React.createElement('h3', null, 'Hijo'), React.createElement('button', { id: 'last' }, 'Último'))));
      }
      await mount(React.createElement(Scenario));
      assert.equal(document.body.style.overflow, 'hidden');
      document.getElementById('inner-open').focus();
      await act(async () => document.getElementById('inner-open').click());
      assert.equal(document.querySelectorAll('[role="dialog"]').length, 2);
      const child = document.querySelectorAll('[role="dialog"]')[1];
      assert.equal(document.getElementById(child.getAttribute('aria-labelledby')).textContent, 'Hijo');
      document.getElementById('last').focus(); await key('Tab');
      assert.equal(document.activeElement.id, 'last');
      await key('Escape');
      assert.equal(document.querySelectorAll('[role="dialog"]').length, 1);
      assert.equal(document.activeElement.id, 'inner-open');
      assert.equal(document.body.style.overflow, 'hidden');
      await key('Escape');
      assert.equal(document.querySelectorAll('[role="dialog"]').length, 0);
      assert.equal(document.body.style.overflow, '');
      assert.equal(document.activeElement.id, 'trigger');
      await unmount();
    });
    await t.test('busy dialog ignores Escape', async () => {
      let closed = 0;
      await mount(React.createElement(Dialog, { title: 'Guardando', busy: true, onClose: () => closed++ }, 'Contenido'));
      await key('Escape');
      assert.equal(closed, 0);
      assert.ok(document.querySelector('[aria-label="Cerrar ventana"]').disabled);
      await unmount();
    });
    await t.test('unsaved guard blocks or allows module navigation and cleans up', async () => {
      function Guard() { useUnsavedChanges(true); return React.createElement('p', null, 'Editando'); }
      await mount(React.createElement(Guard));
      window.confirm = () => false;
      assert.equal(requestNavigation(), false);
      window.confirm = () => true;
      assert.equal(requestNavigation(), true);
      await unmount();
      window.confirm = () => { throw new Error('Leaked guard'); };
      assert.equal(requestNavigation(), true);
    });
  } finally { await unmount(); dom.window.close(); await rm(temp, { recursive: true, force: true }); }
});
