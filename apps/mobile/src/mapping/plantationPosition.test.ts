import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPlantationPosition, parsePlantationPosition, plantationPositionFeature } from './plantationPosition';

test('a stored position is read back from JSON text or from a synced object', () => {
  const pos = { lat: 5.345678, lng: -4.012345, accuracyM: 6, altitude: 42, capturedAt: '2026-12-08T10:00:00Z' };
  assert.deepEqual(parsePlantationPosition(JSON.stringify(pos)), pos);
  assert.deepEqual(parsePlantationPosition(pos), pos);
  assert.deepEqual(parsePlantationPosition({ lat: '5.3', lng: '-4', accuracyM: null }), {
    lat: 5.3, lng: -4, accuracyM: null, altitude: null, capturedAt: '',
  });
});

test('missing or impossible positions are ignored', () => {
  assert.equal(parsePlantationPosition(null), null);
  assert.equal(parsePlantationPosition('pas du json'), null);
  assert.equal(parsePlantationPosition({ lat: 95, lng: 3 }), null);
  assert.equal(parsePlantationPosition({ lat: 5 }), null);
});

test('the position reads in degrees with N/S and E/O', () => {
  assert.equal(formatPlantationPosition({ lat: 5.345678, lng: -4.012346 }), '5,34568° N · 4,01235° O');
});

test('the position becomes a map point in longitude, latitude order', () => {
  const f = plantationPositionFeature({ lat: 5.3, lng: -4.1, accuracyM: 8, altitude: null, capturedAt: 'x' });
  assert.deepEqual(f.geometry, { type: 'Point', coordinates: [-4.1, 5.3] });
  assert.equal(f.properties.source, 'plantation_position');
});
