/** Server geography report (RPC mapping_quality_report): pure parsing, tested with node:test. */

export type MappingQualityReport = {
  generatedAt: string;
  plotsMapped: number;
  polygons: number;
  areaGapPct: number;
  invalid: Array<{ parcelleId: string; code: string | null; name: string | null; reason: string }>;
  overlaps: Array<{
    aId: string;
    aCode: string | null;
    bId: string;
    bCode: string | null;
    overlapHa: number;
    overlapPct: number | null;
  }>;
  areaGaps: Array<{
    parcelleId: string;
    code: string | null;
    name: string | null;
    declaredHa: number;
    measuredHa: number;
    gapPct: number;
  }>;
};

const n = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0) || 0);
const s = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const arr = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v : []);

/** Reads the server's answer (snake_case JSON) into the screen's shape. Pure. */
export function parseMappingQualityReport(raw: unknown): MappingQualityReport {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    generatedAt: s(r.generated_at) ?? new Date().toISOString(),
    plotsMapped: n(r.plots_mapped),
    polygons: n(r.polygons),
    areaGapPct: n(r.area_gap_pct) || 30,
    invalid: arr(r.invalid).map((x) => ({
      parcelleId: String(x.parcelle_id ?? ''),
      code: s(x.code),
      name: s(x.name),
      reason: s(x.reason) ?? '',
    })),
    overlaps: arr(r.overlaps).map((x) => ({
      aId: String(x.a_id ?? ''),
      aCode: s(x.a_code),
      bId: String(x.b_id ?? ''),
      bCode: s(x.b_code),
      overlapHa: n(x.overlap_ha),
      overlapPct: x.overlap_pct == null ? null : n(x.overlap_pct),
    })),
    areaGaps: arr(r.area_gaps).map((x) => ({
      parcelleId: String(x.parcelle_id ?? ''),
      code: s(x.code),
      name: s(x.name),
      declaredHa: n(x.declared_ha),
      measuredHa: n(x.measured_ha),
      gapPct: n(x.gap_pct),
    })),
  };
}
