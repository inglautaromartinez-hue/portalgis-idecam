import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaTest } from '../src/reportArea.ts';
import { reportFields, reportFieldLabel, reportParcelMetrics } from '../src/reportFieldProfiles.ts';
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

test('El perfil parcelario no imprime valores de origen ni duplica la superficie calculada', () => {
  const fields = ['FID', 'NRO_PLANO', 'PADRON', 'NOMENCLATU', 'SUPERFICIE', 'SUPERFIC_1', 'SUPERFIC_2',
    'SUPERFIC_3', 'USO', 'DESCRIPCIO', 'Uso_inmueb', 'VUT', 'AVALUO_TER', 'AVALUO_MEJ', 'SUP_CART_M2'];
  assert.deepEqual(reportFields('Maipú', [...fields, 'CUIT_TITUL'], 'recommended', true), ['NOMENCLATU', 'PADRON', 'NRO_PLANO']);
  assert.deepEqual(reportFields('Parcelario provincial', fields, 'all', true), ['FID', 'NRO_PLANO', 'PADRON', 'NOMENCLATU']);
  assert.deepEqual(reportFields('Maipú', fields, 'none', true), []);
  assert.deepEqual(reportFields('Embalses', ['DESCRIPCIO', 'SUPERFICIE'], 'all', false), ['DESCRIPCIO', 'SUPERFICIE']);
  assert.equal(reportFieldLabel('Padron_ren'), 'Padrón de Rentas');
});

test('Las medidas del informe usan dos decimales y no inventan un área si falla la geometría', () => {
  assert.equal(reportParcelMetrics({area: 152, perimeter: 62.318}), 'Superficie cartográfica 152,00 m² · Perímetro 62,32 m');
  assert.equal(reportParcelMetrics(undefined), 'Medidas cartográficas no disponibles');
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
