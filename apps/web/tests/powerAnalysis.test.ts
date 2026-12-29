import test from 'node:test';
import assert from 'node:assert/strict';
import type { Feature } from 'geojson';
import { lineString, multiLineString, multiPolygon, polygon } from '@turf/helpers';
import { compute, type Networks } from '../src/power/compute';

function square(d: number, x = -68.85, y = -32.9) {
  return [[x-d,y-d],[x+d,y-d],[x+d,y+d],[x-d,y+d],[x-d,y-d]];
}
const lot = polygon([square(0.0001)]);
function line(voltageRaw = '13,2 kV', x = -68.85) {
  return lineString([[x,-32.901],[x,-32.899]], { sourceId: 'A', voltageRaw });
}
function networks(features: Feature[], complete = true): Networks {
  return {
    sources: [
      { id: 'edemsa', complete: true, features },
      { id: 'edeste', complete: true, features: [] },
      { id: 'cooperativas', complete: true, features: [] },
      { id: 'alta', complete, features: [] },
    ],
    complete, queriedAt: '2026-12-29T11:00:00Z',
  };
}

test('Redes · solo se muestran intersecciones de referencia y tramos recortados', () => {
  const r = compute(lot, networks([line(), line('132', -68.8485)]));
  assert.equal(r.status, 'REFERENCE_INTERSECTION');
  assert.equal(r.referenceOnly, true);
  assert.equal(r.documentedCorridors, 0);
  assert.equal(r.view.rows.length, 1);
  assert.equal(r.view.rows[0].distanceMeters, 0);
  assert.equal(r.view.rows[0].voltage, 13.2);
  assert.equal(r.view.lines.features.length, 1);
  const clipped = r.view.lines.features[0].geometry;
  assert.ok(clipped.type === 'LineString' && clipped.coordinates[0][1] > -32.901);
  assert.ok(Math.abs(r.areaMin - 100.08) < 0.1);
  assert.ok(Math.abs(r.areaMax - 177.91) < 0.1);
  assert.ok(r.overlapMin && r.overlapMax && r.areaMax < r.parcelArea);
  const side = compute(lot, networks([line('33', -68.85012)]));
  assert.ok(side.view.rows[0].distanceMeters > 0 && side.view.rows[0].distanceMeters < 2.5);
});

test('Redes · al superponer trazas se calcula la unión y se distinguen escenarios', () => {
  const r = compute(lot, networks([line()]));
  const twice = compute(lot, networks([line(), line('33')]));
  assert.equal(twice.affected, 2);
  assert.ok(Math.abs(twice.areaMin - r.areaMin) < 0.001);
  assert.ok(Math.abs(twice.areaMax - r.areaMax) < 0.001);
  assert.equal(compute(lot, networks([line()]), 'open').areaMin, r.areaMax);
  assert.equal(compute(lot, networks([line()]), 'bundled').areaMax, r.areaMin);
  const compact = compute(lot, networks([line()]), 'compact').view.rows[0];
  assert.deepEqual([compact.minHalfWidth, compact.maxHalfWidth], [2.6, 2.65]);
  for (const [kv, half] of [[66, 11], [132, 14]]) {
    const hit = compute(lot, networks([line(String(kv))])).view.rows[0];
    assert.deepEqual([hit.minHalfWidth, hit.maxHalfWidth], [half, half]);
  }
});

test('Redes · fuente caída o tensión sin ancho no implican ausencia de cruce', () => {
  assert.equal(compute(lot, networks([], false)).status, 'INDETERMINATE');
  const r = compute(lot, networks([line()], false));
  assert.equal(r.status, 'REFERENCE_INTERSECTION');
  assert.equal(r.complete, false);
  assert.deepEqual(r.failedSources, ['alta']);
  for (const kv of ['7,62', '220', '500', '13.2/33', '33000', '']) {
    const unknown = compute(lot, networks([line(kv)]));
    assert.equal(unknown.status, 'INDETERMINATE');
    assert.equal(unknown.unknownNear, 1);
    assert.equal(unknown.view.rows.length, 0);
    assert.equal(unknown.overlapMax, null);
  }
  const none = compute(lot, networks([line('33', -68.849)]));
  assert.equal(none.status, 'NO_REFERENCE_INTERSECTION');
  assert.equal(none.view.lines.features.length, 0);
});

test('Redes · se respetan los agujeros y las partes, sin reparar polígonos inválidos', () => {
  const patio = polygon([square(0.001), square(0.0005).reverse()]);
  const inside = lineString([[-68.85,-32.9001],[-68.85,-32.8999]], line().properties);
  assert.equal(compute(patio, networks([inside])).status, 'NO_REFERENCE_INTERSECTION');
  const parts = multiPolygon([[square(0.0001)], [square(0.0001, -68.852)]]);
  const both = multiLineString([line().geometry.coordinates, line('33', -68.852).geometry.coordinates], line().properties);
  const affected = compute(parts, networks([both]));
  assert.equal(affected.status, 'REFERENCE_INTERSECTION');
  assert.equal(affected.overlapMax?.geometry.type, 'MultiPolygon');
  const [a,b,c,d] = square(0.0001);
  assert.throws(() => compute(polygon([[a,c,b,d,a]]), networks([])), /PARCEL_INVALID/);
  assert.throws(() => compute(polygon([square(0.6)]), networks([])));
});
