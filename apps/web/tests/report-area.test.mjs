import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaTest } from '../src/reportArea.ts';
import { recommendedReportFields, reportFieldLabel } from '../src/reportFieldProfiles.ts';
import { Polygon, MultiPolygon, Point, LineString, GeometryCollection } from 'ol/geom.js';

const ring = (a, b) => [[a,a],[a,b],[b,b],[b,a],[a,a]];
const matches = areaTest(new Polygon([ring(0, 10), ring(3, 7)]));

test('El informe distingue contención, agujeros y contacto', () => {
  assert.equal(matches(new Point([2,2])), true);
  assert.equal(matches(new Point([5,5])), false);
  assert.equal(matches(new Point([3,5])), true);
  assert.equal(matches(new Polygon([ring(4,6)])), false);
  assert.equal(matches(new Polygon([ring(-2,13), ring(-1,11)])), false);
  assert.equal(matches(new Polygon([ring(-2,13)])), true);
  assert.equal(matches(new MultiPolygon([[ring(4,6)],[ring(10,12)]])), true);
  assert.equal(matches(new MultiPolygon([[ring(4,6)],[ring(11,12)]])), false);
  assert.equal(matches(undefined), false);
});
test('Los segmentos no se reducen a la envolvente', () => {
  assert.equal(matches(new LineString([[-1,9.5],[0.1,11]])), false);
  assert.equal(matches(new LineString([[-1,10],[12,10]])), true);
  assert.equal(matches(new LineString([[-1,11],[11,11]])), false);
  assert.equal(matches(new GeometryCollection([new LineString([[-1,5],[12,5]])])), true);
});

test('Las capas identificadas por departamento usan el perfil parcelario sin datos de titulares', () => {
  const fields = ['FID', 'CUIT_TITUL', 'NRO_PLANO', 'PADRON', 'NOMENCLATU', 'SUPERFICIE'];
  assert.deepEqual(recommendedReportFields('Maipú', fields), ['NOMENCLATU', 'PADRON', 'SUPERFICIE', 'NRO_PLANO']);
  assert.equal(reportFieldLabel('Padron_ren'), 'Padrón de Rentas');
});

test('La intersección indexada preserva los huecos y los bordes en polígonos densos', () => {
  function circle(radius) {
    const points = Array.from({length: 256}, (_, i) => {
      const angle = Math.PI * 2 * i / 256;
      return [radius * Math.cos(angle), radius * Math.sin(angle)];
    });
    return [...points, points[0]];
  }
  const matches = areaTest(new Polygon([circle(20), circle(10).reverse()]));
  assert.equal(matches(new Point([0, 0])), false);
  assert.equal(matches(new Point([15, 0])), true);
  assert.equal(matches(new Point([19, 19])), false);
  assert.equal(matches(new Point([20, 0])), true);
  assert.equal(matches(new LineString([[-30,2], [30,2]])), true);
  assert.equal(matches(new LineString([[-2,3], [2,3]])), false);
});
