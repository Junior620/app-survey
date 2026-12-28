import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  COOPERATIVE_COUNTS_SQL,
  SEARCH_PLANTERS_SQL,
  SEARCH_PLOTS_SQL,
  plotOwnerName,
  searchLocalCopy,
  type SearchableCopy,
  type SearchPlanter,
  type SearchPlot,
} from './localCopyViews';

function emptyDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, status TEXT);
    CREATE TABLE site_cooperatives (id TEXT PRIMARY KEY, site_id TEXT, name TEXT, status TEXT);
    CREATE TABLE planteurs (id TEXT PRIMARY KEY, code TEXT, nom TEXT, prenoms TEXT, telephone TEXT,
      site_id TEXT, site_cooperative_id TEXT, status TEXT);
    CREATE TABLE parcelles (id TEXT PRIMARY KEY, code TEXT, name TEXT, planteur_id TEXT, site_id TEXT,
      superficie_mesuree_ha REAL, mapping_status TEXT, status TEXT);
  `);
  return db;
}

function filledDb(): DatabaseSync {
  const db = emptyDb();
  db.exec(`
    INSERT INTO sites VALUES ('s1', 'Site A', 'active'), ('s2', 'Site B', 'archived');
    INSERT INTO site_cooperatives VALUES ('c1', 's1', 'Coop 1', 'active'), ('c2', 's1', 'Coop 2', 'archived');
    INSERT INTO planteurs VALUES
      ('p1', 'T-001', 'Testé', 'Zoé', '600000001', 's1', 'c1', 'active'),
      ('p2', 'T-002', 'Essai', 'Anne', NULL, 's1', 'c2', 'active'),
      ('p3', 'T-003', 'Testé', 'Parti', NULL, 's1', 'c1', 'archived');
    INSERT INTO parcelles VALUES
      ('l1', 'T-001-P1', 'Parcelle 1', 'p1', 's1', 2.5, 'contour_complete', 'active'),
      ('l2', 'T-001-P2', 'Parcelle 2', 'p1', 's1', NULL, 'not_started', 'active'),
      ('l3', 'T-002-P1', 'Parcelle 1', 'p2', 's1', NULL, 'contour_draft', 'active'),
      ('l4', 'T-002-P2', 'Parcelle 2', 'p2', 's1', 1, 'validated', 'archived');
  `);
  return db;
}

const read = (db: DatabaseSync): SearchableCopy => ({
  planters: db.prepare(SEARCH_PLANTERS_SQL).all() as unknown as SearchPlanter[],
  plots: db.prepare(SEARCH_PLOTS_SQL).all() as unknown as SearchPlot[],
});

describe('chiffres de l’accueil Visiteur', () => {
  it('un téléphone vide affiche zéro partout', () => {
    assert.deepEqual({ ...emptyDb().prepare(COOPERATIVE_COUNTS_SQL).get() }, { sites: 0, planteurs: 0, parcelles: 0, parcellesCartographiees: 0 });
  });

  it('compte les fiches actives ; un contour en cours n’est pas une parcelle cartographiée', () => {
    assert.deepEqual({ ...filledDb().prepare(COOPERATIVE_COUNTS_SQL).get() }, { sites: 1, planteurs: 2, parcelles: 3, parcellesCartographiees: 1 });
  });
});

describe('recherche dans la copie du téléphone', () => {
  const copy = read(filledDb());
  const found = (query: string) => {
    const r = searchLocalCopy(copy, query);
    return r && { planters: r.planters.map((p) => p.id), plots: r.plots.map((p) => p.id) };
  };

  it('ne montre rien tant que rien n’est tapé, ni pour un nom inconnu', () => {
    assert.equal(found(''), null);
    assert.equal(found('  z '), null);
    assert.deepEqual(found('inconnu'), { planters: [], plots: [] });
    assert.deepEqual(searchLocalCopy({ planters: [], plots: [] }, 'zoe'), { planters: [], plots: [] });
  });

  it('trouve par nom, sans les accents et dans les deux sens, avec les parcelles du planteur', () => {
    assert.deepEqual(found('teste zoe'), { planters: ['p1'], plots: ['l1', 'l2'] });
    assert.deepEqual(found('ZOÉ TESTÉ'), { planters: ['p1'], plots: ['l1', 'l2'] });
  });

  it('trouve par code, sans les fiches archivées', () => {
    assert.deepEqual(found('t-00'), { planters: ['p2', 'p1'], plots: ['l1', 'l2', 'l3'] });
    assert.deepEqual(found('t-001-p1'), { planters: [], plots: ['l1'] });
    assert.deepEqual(found('t-003'), { planters: [], plots: [] });
  });

  it('donne le site, la coopérative active et le planteur, jamais le téléphone', () => {
    const [p1, p2] = ['p1', 'p2'].map((id) => copy.planters.find((p) => p.id === id)!);
    assert.equal(p1.siteName, 'Site A');
    assert.equal(p1.cooperativeName, 'Coop 1');
    assert.equal(p2.cooperativeName, null);
    assert.equal('telephone' in p1, false);
    assert.equal(plotOwnerName(copy.plots[0]), 'Zoé Testé');
  });
});
