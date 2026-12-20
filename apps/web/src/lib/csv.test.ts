import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ResponseRow } from '../domain/types';
import { csvCell, responsesCsv } from './csv';

test('csvCell neutralise les formules et protège les séparateurs', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+237 6'), "'+237 6");
  assert.equal(csvCell('@a'), "'@a");
  assert.equal(csvCell('a;b'), '"a;b"');
  assert.equal(csvCell('00003'), '00003');
  assert.equal(csvCell(null), '');
});

test('responsesCsv : BOM, CRLF, nom masqué, date de Douala', () => {
  const row: ResponseRow = {
    id: 'r1', siteId: 's', siteName: 'Nord', campaignId: 'c', templateKey: 'k', templateVersion: '15', status: 'submitted',
    targetId: 't', planterCode: 'C-0001', planterName: null, agentName: 'Agent', receivedAt: '2026-12-15T23:30:00Z',
  };
  const csv = responsesCsv([row], () => 'Enquête');
  assert.ok(csv.startsWith('\ufeffIdentifiant réponse;'));
  assert.ok(csv.includes('\r\nr1;Nord;Enquête;15;Finalisée;C-0001;Masqué;Agent;16/12/2026 à 00:30\r\n'));
});
