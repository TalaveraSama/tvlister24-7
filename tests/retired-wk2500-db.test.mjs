import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const temporary = mkdtempSync(path.join(os.tmpdir(), 'tvlister-retired-db-'));
process.env.TVLISTER_DB_PATH = path.join(temporary, 'test.db');
const { db, initDb, resetPanelCatalog } = await import('../server/db.js');

test('fresh install has no WK2500 tables; upgrade leaves legacy data intact', () => {
  try {
    initDb();
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE name LIKE 'wk2500_%'").get().c, 0);
    resetPanelCatalog(); // Cleanup must work without the retired tables.
    db.exec('CREATE TABLE wk2500_channels (catv_ch INTEGER PRIMARY KEY, custom_name TEXT);');
    db.exec("INSERT INTO wk2500_channels VALUES (2, 'Legacy saved channel');");
    initDb();
    assert.equal(db.prepare('SELECT custom_name FROM wk2500_channels WHERE catv_ch=2').get().custom_name, 'Legacy saved channel');
    resetPanelCatalog();
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM wk2500_channels').get().c, 1);
  } finally {
    db.close();
    rmSync(temporary, { recursive: true, force: true });
  }
});
