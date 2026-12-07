import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { NO_COOPERATIVE, planteurCooperativeFilter } from './cooperativeFilter';

function seed(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE site_cooperatives (id TEXT PRIMARY KEY, site_id TEXT, status TEXT);
    CREATE TABLE planteurs (id TEXT PRIMARY KEY, site_id TEXT, site_cooperative_id TEXT, status TEXT);
    INSERT INTO site_cooperatives VALUES ('c1', 's1', 'active'), ('c2', 's1', 'active'), ('old', 's1', 'archived');
    INSERT INTO planteurs VALUES
      ('p1', 's1', 'c1', 'active'),
      ('p2', 's1', 'c2', 'active'),
      ('p3', 's1', NULL, 'active'),
      ('p4', 's1', '', 'active'),
      ('p5', 's1', 'old', 'active'),
      ('p6', 's1', 'c1', 'active');
  `);
  return db;
}

function ids(db: DatabaseSync, cooperativeId: string | null): string[] {
  const f = planteurCooperativeFilter(cooperativeId);
  const rows = db
    .prepare(`SELECT id FROM planteurs WHERE site_id = 's1' AND ${f.sql} ORDER BY id`)
    .all(...f.params) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

test('an opened cooperative shows only its planters', () => {
  const db = seed();
  assert.deepEqual(ids(db, 'c1'), ['p1', 'p6']);
  assert.deepEqual(ids(db, 'c2'), ['p2']);
});

test('"Sans coopérative" holds planters without one or with a removed one', () => {
  assert.deepEqual(ids(seed(), NO_COOPERATIVE), ['p3', 'p4', 'p5']);
});

test('no cooperative chosen shows the whole site', () => {
  assert.deepEqual(ids(seed(), null), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
});

test('a table alias is respected', () => {
  const f = planteurCooperativeFilter('c1', 'p');
  assert.equal(f.sql, 'p.site_cooperative_id = ?');
});
