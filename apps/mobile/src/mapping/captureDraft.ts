/**
 * Contour capture in progress, saved on the phone while the agent walks: it survives a crash,
 * a closed app or a flat battery. Pure functions (tested with node:test).
 */
import { parseCaptureMode, type ContourMode, type LngLat, type Vertex } from './geometry';

export type StoredCaptureDraft = {
  v: 1;
  mode: ContourMode;
  vertices: Vertex[];
  autoVertices: boolean;
  autoKind: 'distance' | 'time';
  spacingM: number;
  intervalS: number;
  /** Epoch milliseconds. */
  startedAt: number;
  lastVertexAt: number;
};

export function serializeCaptureDraft(draft: StoredCaptureDraft): string {
  return JSON.stringify(draft);
}

const isLngLat = (p: unknown): p is LngLat =>
  Array.isArray(p) &&
  p.length >= 2 &&
  typeof p[0] === 'number' &&
  typeof p[1] === 'number' &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= 90;

const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Reads a saved draft back; null when missing, unreadable or empty. */
export function parseCaptureDraft(json: string | null | undefined): StoredCaptureDraft | null {
  if (!json) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || raw.v !== 1) return null;
  const mode = parseCaptureMode(raw.mode);
  if (mode === 'point') return null;
  const vertices: Vertex[] = [];
  for (const item of Array.isArray(raw.vertices) ? raw.vertices : []) {
    const v = item as Record<string, unknown>;
    if (!isLngLat(v?.position)) continue;
    vertices.push({
      position: [v.position[0], v.position[1]],
      accuracy: numOrNull(v.accuracy),
      mocked: v.mocked === true || undefined,
      edited: v.edited === true || undefined,
      altitude: numOrNull(v.altitude),
      capturedAt: numOrNull(v.capturedAt),
      source: v.source === 'manual' || v.source === 'map' || v.source === 'auto' ? v.source : undefined,
      justification: typeof v.justification === 'string' && v.justification ? v.justification : undefined,
    });
  }
  if (vertices.length === 0) return null;
  const startedAt = numOrNull(raw.startedAt) ?? Date.now();
  return {
    v: 1,
    mode,
    vertices,
    autoVertices: raw.autoVertices !== false,
    autoKind: raw.autoKind === 'time' ? 'time' : 'distance',
    spacingM: numOrNull(raw.spacingM) ?? 5,
    intervalS: numOrNull(raw.intervalS) ?? 10,
    startedAt,
    lastVertexAt: numOrNull(raw.lastVertexAt) ?? startedAt,
  };
}

/** “10 h 42”, for the resume prompt. */
export function formatClock(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`;
}

/** “12:34” (or “1:02:03”), for the capture timer. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}
