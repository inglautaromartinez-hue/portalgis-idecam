import test from 'node:test';
import assert from 'node:assert/strict';
import Polygon from 'ol/geom/Polygon.js';
import MultiPolygon from 'ol/geom/MultiPolygon.js';
import { fromLonLat } from 'ol/proj.js';
import { parcelDxf, parcelRings, vertexCsv } from '../src/parcelCad';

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
