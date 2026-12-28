import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatDate, formatDateTime, formatDayKey, formatFcfa, formatHa, formatKg, formatPercent, formatTime } from './format';

describe('Formats français, heure de Douala', () => {
  it('JJ/MM/AAAA dans le fuseau Africa/Douala (UTC+1)', () => {
    assert.equal(formatDate('2026-12-15T23:30:00Z'), '16/12/2026');
    assert.equal(formatDateTime('2026-12-15T23:30:00Z'), '16/12/2026 à 00:30');
    assert.equal(formatTime('2026-12-15T23:30:00Z'), '00:30');
    assert.equal(formatTime(null), '—');
    assert.equal(formatDayKey('2026-12-03'), '03/12/2026');
    assert.equal(formatDate(null), '—');
  });

  it('pourcentage, FCFA, kg, ha', () => {
    assert.equal(formatPercent(0.625), '62,5\u00a0%');
    assert.equal(formatFcfa(150000), '150\u00a0000\u00a0FCFA');
    assert.equal(formatKg(12.5), '12,5\u00a0kg');
    assert.equal(formatHa(1.25), '1,25\u00a0ha');
  });
});
