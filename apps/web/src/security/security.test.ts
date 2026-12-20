import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { maskPayload } from './masking';
import { sensitiveEntries, sensitiveKeyList } from './sensitiveKeys';
import { builtInSnapshots } from '../survey/versionRegistry';
import { RESPONSES } from '../demo/fixtures';

const sensitive = new Map(sensitiveKeyList(builtInSnapshots()).map((e) => [e.key, e.category]));
const fixture = (id: string) => RESPONSES.find((r) => r.id === id)!;

describe('Liste des clés sensibles = table serveur (migration 020)', () => {
  it('les lignes insérées dans web_sensitive_keys sont exactement sensitiveEntries()', () => {
    const sql = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/020_web_portal.sql', import.meta.url)), 'utf8');
    const block = sql.split('insert into public.web_sensitive_keys')[1].split('on conflict')[0];
    const rows = [...block.matchAll(/\('(\w+)',\s*'([\w-]+)',\s*'(\w+)'\)/g)].map((m) => ({ kind: m[1], key: m[2], category: m[3] }));
    const sort = (list: Array<{ kind: string; key: string }>) => [...list].sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));
    assert.deepEqual(sort(rows), sort(sensitiveEntries(builtInSnapshots())));
  });
});

describe('Masquage (copie du serveur pour la démonstration)', () => {
  it('auditeur : enfants et revenus masqués, rowId gardés', () => {
    const r = fixture('rep-09');
    const m = maskPayload({ payload: r.payload, templateKey: r.templateKey, profile: 'auditeur', sensitiveKeys: sensitive });
    const rows = (m.payload.rosters as Record<string, Array<Record<string, unknown>>>).hh_roster;
    assert.deepEqual(rows.map((x) => [x.rowId, x.sourceValue, x.nameMasked]), [
      ['m-1', null, 'enfant'],
      ['m-2', null, 'enfant'],
    ]);
    assert.deepEqual(m.maskedCategories, ['enfant', 'revenu']);
    assert.ok(!JSON.stringify(m.payload).includes('Enfant Fictif'));
  });

  it("agent : questionnaire de protection de l'enfant vidé", () => {
    const r = fixture('rep-10');
    assert.deepEqual(maskPayload({ payload: r.payload, templateKey: r.templateKey, profile: 'agent', sensitiveKeys: sensitive }), {
      payload: {},
      maskedCategories: ['enfant'],
    });
  });

  it('administrateur : rien de masqué', () => {
    const r = fixture('rep-09');
    const m = maskPayload({ payload: r.payload, templateKey: r.templateKey, profile: 'admin', sensitiveKeys: sensitive });
    assert.deepEqual(m.maskedCategories, []);
    assert.deepEqual(m.payload, r.payload);
  });

  it('position GPS (GeoJSON en texte) masquée hors administrateur', () => {
    const payload = { answers: { pos: { value: '{"type":"Point","coordinates":[9.9,4.9]}', activity: { active: true, reason: null } } }, rosters: {}, meta: { responseShape: 'hierarchical' } };
    const m = maskPayload({ payload, templateKey: 'x', profile: 'durabilite', sensitiveKeys: sensitive });
    assert.deepEqual((m.payload.answers as Record<string, { value: unknown }>).pos.value, { masked: 'gps' });
  });
});

describe('Mode Démonstration interdit en production', () => {
  it('le build refuse --mode demo et VITE_DEMO=1', async () => {
    const config = (await import('../../vite.config')).default as unknown as (env: { mode: string; command: string }) => unknown;
    assert.throws(() => config({ mode: 'demo', command: 'build' }), /Démonstration/);
    const before = process.env.VITE_DEMO;
    process.env.VITE_DEMO = '1';
    try {
      assert.throws(() => config({ mode: 'production', command: 'build' }), /Démonstration/);
    } finally {
      if (before === undefined) delete process.env.VITE_DEMO;
      else process.env.VITE_DEMO = before;
    }
    assert.doesNotThrow(() => config({ mode: 'demo', command: 'serve' }));
  });
});
