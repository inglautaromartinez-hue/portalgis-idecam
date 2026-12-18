import test from 'node:test';
import assert from 'node:assert/strict';
import Polygon from 'ol/geom/Polygon.js';
import MultiPolygon from 'ol/geom/MultiPolygon.js';
import Point from 'ol/geom/Point.js';
import { fromLonLat } from 'ol/proj.js';
import { parcelDxf, parcelMetrics, parcelRings, vertexCsv } from '../src/parcelCad';

function box(x: number, y: number, d: number) {
  return [[x,y],[x+d,y],[x+d,y+d],[x,y+d],[x,y]].map(p=>fromLonLat(p));
}
const outer = box(-68.845,-32.889,0.001);
const hole = box(-68.8448,-32.8888,0.0002).reverse();
const second = box(-68.8,-32.889,0.001);
test('EPSG:5344 reproduce el punto de control de PROJ con X Este e Y Norte', () => {
  const rings = parcelRings(new Polygon([outer]));
  const {east,north} = rings[0].vertices[0];
  assert.ok(Math.abs(east - 2514503.583643833)<0.001);
  assert.ok(Math.abs(north - 6361517.9255339)<0.001);
  assert.equal(rings[0].vertices.length,4);
  assert.match(vertexCsv(rings),/1,1,exterior,1,2514503\.5836,6361517\.9255,5344/);
});
test('DXF cierra cada contorno, distingue interiores y no repite el primer vértice', () => {
  const rings = parcelRings(new MultiPolygon([[outer,hole],[second]]));
  const dxf = parcelDxf(rings).replaceAll('\r','');
  assert.equal(dxf.match(/0\nLWPOLYLINE\n/g)?.length,3);
  assert.equal(dxf.match(/90\n4\n70\n1\n/g)?.length,3);
  assert.ok(dxf.includes('PARTE_1_INTERIOR_1') && dxf.includes('PARTE_2_EXTERIOR'));
  assert.ok(dxf.includes('$INSUNITS\n70\n6'));
  assert.equal(vertexCsv(rings).trim().split('\n').length,13);
  assert.ok(vertexCsv(rings).includes('1,2,interior,1,'));
});
test('Se rechazan polígonos vacíos o degenerados', () => {
  assert.throws(()=>parcelRings(undefined));
  assert.throws(()=>parcelRings(new Polygon([])));
  assert.throws(()=>parcelRings(new Polygon([[outer[0],outer[0],outer[1],outer[0]]])));
});

// Control rectangles transformed independently from EPSG:5344 with pyproj.
function closed(points: number[][]) {
  return [...points, points[0]].map(p => fromLonLat(p));
}
const lot = closed([
  [-68.84503801755473, -32.88916168016981], [-68.8447174027561, -32.889161282481076],
  [-68.84471771731634, -32.888980944527496], [-68.8450383314655, -32.8889813422135],
]);
const patio = closed([
  [-68.84501667463017, -32.88914361988743], [-68.84496323884083, -32.889143553653966],
  [-68.84496330165348, -32.88910748606313], [-68.84501673742113, -32.889107552296494],
]);
const annex = closed([
  [-68.84396930158388, -32.88916035134418], [-68.84388380430926, -32.889160244643605],
  [-68.84388393080914, -32.88908810946563], [-68.84396942801449, -32.88908821616593],
]);

test('Superficie cartográfica y perímetro en Faja 2, con actualización al editar la geometría', () => {
  const polygon = new Polygon([lot]);
  const original = polygon.getCoordinates();
  const values = parcelMetrics(polygon)!;
  assert.ok(Math.abs(values.area - 30 * 20) < 0.001);
  assert.ok(Math.abs(values.perimeter - 100) < 0.001);
  assert.deepEqual(polygon.getCoordinates(), original);
  polygon.setCoordinates([annex]);
  assert.ok(Math.abs(parcelMetrics(polygon)!.area - 64) < 0.001);
});

test('Se suman las partes, se descuentan los huecos y se miden todos los contornos', () => {
  for (const hole of [patio, [...patio].reverse()]) {
    const polygon = new MultiPolygon([[lot, hole], [[...annex].reverse()]]);
    const values = parcelMetrics(polygon)!;
    assert.ok(Math.abs(values.area - (30 * 20 - 5 * 4 + 8 * 8)) < 0.001);
    assert.ok(Math.abs(values.perimeter - (100 + 18 + 32)) < 0.001);
  }
});

test('No se asignan superficies a geometrías ausentes, abiertas o degeneradas', () => {
  for (const geometry of [
    undefined, new Point(lot[0]), new Polygon([]), new Polygon([lot.slice(0, -1)]),
    new Polygon([[lot[0], lot[0], lot[1], lot[0]]]),
    new Polygon([[lot[0], lot[2], lot[1], lot[3], lot[0]]]),
    new Polygon([lot, annex]),
    new Polygon([[lot[0], lot[1], [NaN, 0], lot[0]]]),
    new MultiPolygon([[lot], [patio, annex]]),
  ]) assert.equal(parcelMetrics(geometry), undefined);
});
