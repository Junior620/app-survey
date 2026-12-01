import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseMappingQualityReport } from './qualityReport';

describe('mapping quality report', () => {
  it('reads the server answer', () => {
    const r = parseMappingQualityReport({
      generated_at: '2026-12-01T10:00:00Z',
      plots_mapped: 12,
      polygons: 9,
      area_gap_pct: 30,
      invalid: [{ parcelle_id: 'p1', code: 'P-001', name: null, reason: 'Self-intersection[1 2]' }],
      overlaps: [{ a_id: 'p2', a_code: 'P-002', b_id: 'p3', b_code: 'P-003', overlap_ha: '0.0812', overlap_pct: 6.2 }],
      area_gaps: [{ parcelle_id: 'p4', code: 'P-004', name: 'Bas-fond', declared_ha: 2, measured_ha: 3.1, gap_pct: 55 }],
    });
    assert.equal(r.plotsMapped, 12);
    assert.equal(r.invalid[0]!.code, 'P-001');
    assert.equal(r.overlaps[0]!.overlapHa, 0.0812);
    assert.equal(r.areaGaps[0]!.gapPct, 55);
  });

  it('survives an empty or broken answer', () => {
    const r = parseMappingQualityReport(null);
    assert.equal(r.plotsMapped, 0);
    assert.deepEqual(r.overlaps, []);
    assert.equal(r.areaGapPct, 30);
  });
});
