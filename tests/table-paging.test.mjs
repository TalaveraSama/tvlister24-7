import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paginateRows } from '../src/lib/tablePaging.js';
const rows = Array.from({ length: 57 }, (_, id) => ({ id }));
test('paging slices without mutating and clamps after deletion/filtering', () => {
  assert.equal(paginateRows(rows, 1, 25).rows.length, 25);
  assert.equal(paginateRows(rows, 2, 25).rows[0].id, 25);
  assert.equal(paginateRows(rows, 99, 25).page, 3);
  assert.equal(paginateRows(rows, 99, 25).rows.length, 7);
  assert.equal(paginateRows(rows.slice(0, 3), 3, 25).page, 1);
  assert.equal(paginateRows(rows, 0, -1).pageSize, 25);
  assert.equal(paginateRows(rows, 0, 50).page, 1);
  assert.equal(rows.length, 57);
  assert.deepEqual(paginateRows([], 9, 25).rows, []);
});
