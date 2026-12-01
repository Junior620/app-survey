import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildGeoAnswer,
  decodeGeoAnswer,
  describeGeoAnswer,
  encodeGeoAnswer,
  geoAnswerMatches,
  geoAnswerVertices,
  geoCaptureError,
  type GeoVertex,
} from './geoAnswer';
import { validateQuestion } from './surveyEngine';
import type { QuestionDefinition } from '@appsurvey/shared';

const at = '2026-12-01T09:00:00.000Z';
const gps = (lng: number, lat: number, accuracy = 4): GeoVertex => ({ position: [lng, lat], accuracy, fromGps: true });
const map = (lng: number, lat: number): GeoVertex => ({ position: [lng, lat], accuracy: null, fromGps: false });

describe('GPS question answers', () => {
  it('stores a point with its accuracy, 6 decimals', () => {
    const a = buildGeoAnswer('geopoint', [gps(-5.30000049, 6.9000001, 3.46)], at);
    assert.deepEqual(a, {
      type: 'Point',
      coordinates: [-5.3, 6.9],
      accuracy_m: 3.5,
      method: 'gps',
      captured_at: at,
    });
    assert.deepEqual(decodeGeoAnswer(encodeGeoAnswer(a)), a);
    assert.match(describeGeoAnswer(a), /^6,900000, -5,300000 · précision 3,5 m$/);
  });

  it('measures a line and marks mixed captures', () => {
    const a = buildGeoAnswer('geotrace', [gps(-5.3, 6.9), map(-5.299, 6.9)], at);
    assert.equal(a.type, 'LineString');
    if (a.type !== 'LineString') return;
    assert.equal(a.method, 'mixed');
    assert.equal(a.accuracy_m, 4);
    assert.ok(Math.abs(a.length_m - 110) < 2);
  });

  it('closes and measures a shape, and refuses a crossing one', () => {
    const square = [map(-5.3, 6.9), map(-5.299, 6.9), map(-5.299, 6.901), map(-5.3, 6.901)];
    const a = buildGeoAnswer('geoshape', square, at);
    assert.equal(a.type, 'Polygon');
    if (a.type !== 'Polygon') return;
    assert.equal(a.coordinates[0]!.length, 5);
    assert.ok(Math.abs(a.area_ha - 1.22) < 0.02);
    assert.equal(a.method, 'map');
    assert.equal(a.accuracy_m, null);
    // Reopened for editing: 4 vertices again.
    assert.equal(geoAnswerVertices(a).length, 4);

    const bowtie = [square[0]!, square[2]!, square[1]!, square[3]!];
    assert.match(geoCaptureError('geoshape', bowtie) ?? '', /croise/);
    assert.throws(() => buildGeoAnswer('geoshape', bowtie, at));
  });

  it('requires enough points', () => {
    assert.equal(geoCaptureError('geopoint', []), 'Aucune position.');
    assert.match(geoCaptureError('geotrace', [gps(0, 0)]) ?? '', /au moins 2/);
    assert.match(geoCaptureError('geoshape', [gps(0, 0), gps(0.001, 0)]) ?? '', /au moins 3/);
  });

  it('rejects unreadable values', () => {
    assert.equal(decodeGeoAnswer(''), null);
    assert.equal(decodeGeoAnswer('{oops'), null);
    assert.equal(decodeGeoAnswer(JSON.stringify({ type: 'Point', coordinates: [200, 0] })), null);
    assert.equal(decodeGeoAnswer(42), null);
  });

  it('is checked by the survey engine', () => {
    const q = {
      stableKey: 'q_gps',
      type: 'geoshape',
      required: true,
      validation: {},
      label: { fr: 'Surface' },
    } as unknown as QuestionDefinition;
    assert.equal(validateQuestion(q, null)?.code, 'required');
    const point = encodeGeoAnswer(buildGeoAnswer('geopoint', [gps(-5.3, 6.9)], at));
    assert.equal(validateQuestion(q, point)?.code, 'geo_invalid');
    const shape = encodeGeoAnswer(
      buildGeoAnswer('geoshape', [map(-5.3, 6.9), map(-5.299, 6.9), map(-5.299, 6.901)], at)
    );
    assert.equal(validateQuestion(q, shape), null);
    assert.equal(geoAnswerMatches('geoshape', decodeGeoAnswer(shape)!), true);
  });
});
