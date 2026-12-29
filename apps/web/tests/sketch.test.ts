import assert from 'node:assert/strict';
import test from 'node:test';
import LineString from 'ol/geom/LineString.js';
import Polygon from 'ol/geom/Polygon.js';
import { fromLonLat } from 'ol/proj.js';
import { readLocal, serialize, summary } from '../src/sketchGeo';

const a = fromLonLat([-68.85, -32.90]);
const b = fromLonLat([-68.849, -32.90]);
const c = fromLonLat([-68.849, -32.899]);
const point = { type: 'Point', coordinates: [-68.85, -32.9] };
const lot = { type: 'Feature', id: 'parcela.7', properties: { nombre: 'Lote 7', tipo: 'Relevamiento', NC: '0000123' }, geometry: point };

test('El tramo y el total se calculan sobre la esfera sin sumar el punto móvil', () => {
  const start = summary(new LineString([a, a]), true);
  const preview = summary(new LineString([a, b, b]), true);
  const final = summary(new LineString([a, b]));
  assert.equal(start.count, 1);
  assert.equal(preview.count, 2);
  assert.equal(preview.segment, final.primary);
  assert.equal(final.primary, preview.primary);
  // At Mendoza's latitude 0.001° of longitude is ~93 m, not 111 projected metres.
  assert.match(final.primary, /^93[,.]\d+ m$/);
  assert.equal(final.coord, '-32.900000, -68.849000');
});

test('El área y el perímetro de cierre coinciden con la vista previa sin duplicar vértices', () => {
  const initial = summary(new Polygon([[a, a]]), true);
  assert.equal(initial.count, 1);
  const preview = summary(new Polygon([[a, b, c, c, a]]), true);
  const final = summary(new Polygon([[a, b, c, a]]));
  assert.equal(preview.count, 3);
  assert.equal(final.count, 3);
  assert.equal(preview.primary, final.primary);
  assert.equal(preview.perimeter, final.perimeter);
  assert.equal(preview.segment, final.segment);
  assert.match(final.primary, /m²$/);
  assert.match(final.perimeter, /^34\d[,.]\d+ m$/);
});

test('GeoJSON conserva atributos, ceros iniciales, identificadores y el orden longitud, latitud', () => {
  const local = readLocal('\uFEFF' + JSON.stringify(lot), []);
  assert.equal(local.length, 1);
  const geometry = local[0].getGeometry()!;
  assert.equal(summary(geometry).primary, '-32.900000, -68.850000');
  assert.equal(geometry.getExtent()[0], a[0]);
  const output = JSON.parse(serialize(local));
  assert.equal(output.type, 'FeatureCollection');
  const [item] = output.features;
  assert.equal(item.id, lot.id);
  assert.deepEqual(item.properties, lot.properties);
  item.geometry.coordinates.forEach((v: number, i: number) => assert.ok(Math.abs(v - point.coordinates[i]) < 1e-9));
  assert.throws(() => readLocal(JSON.stringify(output), local), /identificador/);
});

test('El conteo de vértices descuenta el cierre de cada anillo multiparte', () => {
  const ring = [[-68.85,-32.9], [-68.849,-32.9], [-68.849,-32.899], [-68.85,-32.9]];
  const other = ring.map(([lon, lat]) => [lon + 0.01, lat]);
  const local = readLocal(JSON.stringify({type: 'MultiPolygon', coordinates: [[ring], [other]]}), []);
  assert.equal(summary(local[0].getGeometry()!).count, 6);
});

test('No acepta lotes parciales, coordenadas proyectadas, anillos abiertos ni campos reservados', () => {
  const errors = [
    { type: 'FeatureCollection', features: [lot, lot] },
    { type: 'FeatureCollection', features: [lot, { ...lot, id: 'otra', geometry: null }] },
    { type: 'FeatureCollection', features: Array(1001).fill(lot) },
    { ...point, coordinates: [2510362, 6102199] },
    { ...point, crs: { type: 'name', properties: { name: 'EPSG:3857' } } },
    { type: 'Polygon', coordinates: [[[0,0],[1,0],[1,1],[0,1]]] },
    { type: 'LineString', coordinates: [[0,0],[1,1,2]] },
    { ...lot, properties: { geometry: 'dato' } },
  ];
  for (const sample of errors) assert.throws(() => readLocal(JSON.stringify(sample), []));
  assert.throws(() => readLocal('no es JSON', []), /JSON/);
});
