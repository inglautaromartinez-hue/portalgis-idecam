import { test } from 'node:test';
import assert from 'node:assert/strict';
import Polygon from 'ol/geom/Polygon.js';
import MultiPolygon from 'ol/geom/MultiPolygon.js';
import { fromLonLat } from 'ol/proj.js';
import { frameRows, parcelRows, reportCrs, reportSymbols } from '../src/reportCoordinates';
import { parcelMetrics, parcelRings, vertexCsv } from '../src/parcelCad';
import { systems, type Crs } from '../src/coordinates';

const [x, y] = fromLonLat([-69.181037, -33.632306]);
const ring = (s: number) => [[x-s,y+s],[x+s,y+s],[x+s,y-s],[x-s,y-s],[x-s,y+s]];
const frame = new Polygon([ring(150)]);
const lot = new Polygon([ring(30)]);

test('Las esquinas del informe siempre se imprimen en un sistema plano', () => {
  for (const code of Object.keys(systems) as Crs[]) {
    const crs = reportCrs(code);
    assert.equal(crs, code === '4326' ? '5344' : code);
    const rows = frameRows(frame, crs);
    assert.deepEqual(rows.map(row => row.label[0]), ['A', 'B', 'C', 'D']);
    assert.ok(rows.every(row => row.value && !row.value.first.includes('°')));
    assert.equal(new Set(rows.map(row => row.value?.copy)).size, 4);
  }
});

test('Cada esquina se calcula en su posición real y las etiquetas coinciden con la numeración del CSV', () => {
  const rotated = frame.clone();
  rotated.rotate(Math.PI / 4, [x, y]);
  const corner = frameRows(rotated, '3857')[0];
  assert.equal(corner.value?.copy, (x-150*Math.SQRT2).toFixed(2) + ', ' + y.toFixed(2));
  const p = parcelRows(lot, '5344');
  assert.equal(p.total, 4);
  const vertices = vertexCsv(parcelRings(lot)).trim().split('\r\n').slice(1);
  assert.deepEqual(p.rows.map(row => row.value?.copy), vertices.map(
    line => line.split(',').slice(4, 6).map(s => (+s).toFixed(2)).join(', ')));
  const labels = reportSymbols(p, frame, 150).vertices;
  assert.deepEqual(labels.map(label => label.label), ['V1','V2','V3','V4']);
  assert.deepEqual(labels.map(label => [label.left, label.top]), [[40,40],[60,40],[60,60],[40,60]]);
  assert.equal(reportSymbols(p, new Polygon([ring(10)]), 120).vertices.length, 0);
});

test('Se respetan partes, huecos y parcelas de más de 200 lados sin duplicar el cierre', () => {
  const multi = new MultiPolygon([[ring(32), ring(5)], [ring(5).map(([a,b]) => [a+60,b])]]);
  const p = parcelRows(multi, '5344');
  assert.equal(p.total, 12);
  assert.equal(p.rows[4].label, 'P1 · A2 · V1');
  assert.equal(p.rows[8].label, 'P2 · A1 · V1');
  assert.equal(reportSymbols(p, frame, 150).vertices.length, 0);
  const dense = Array.from({length: 275}, (_, i) => [x+Math.cos(i*2*Math.PI/275), y+Math.sin(i*2*Math.PI/275)]);
  const many = parcelRows(new Polygon([[...dense, dense[0]]]), '32719');
  assert.equal(many.total, 275);
  assert.equal(many.rows.length, 275);
  assert.equal(parcelRows(undefined, '32719').total, 0);
});

test('Las cinco cotas incluyen el cierre corto y suman el perímetro de la parcela, aun con otro SRC', () => {
  const points = [[-23,-57],[-23,53],[17,53],[17,-61],[-19,-61],[-23,-57]]
    .map(([a,b]) => [x+a,y+b]);
  const geometry = new Polygon([points]);
  const source = parcelRings(geometry)[0].vertices;
  const expected = source.map((v,i) => {
    const next = source[(i + 1) % source.length];
    return Math.hypot(next.east - v.east, next.north - v.north);
  });
  for (const crs of ['5344','32719','3857'] as const) {
    const parcel = parcelRows(geometry, crs);
    assert.deepEqual(parcel.rows.map(row => row.to), ['V2','V3','V4','V5','V1']);
    assert.deepEqual(parcel.rows.map(row => row.length), expected);
    const marks = reportSymbols(parcel, new Polygon([ring(90)]), 84);
    assert.equal(marks.dimensions.length, 5);
    assert.equal(marks.vertices.length, 5);
    assert.ok(Math.abs(parcel.rows.reduce((sum, row) => sum + row.length, 0) - parcelMetrics(geometry)!.perimeter) < .00001);
  }
});

test('Cada anillo se acota por separado y el encuadre no cambia la longitud ni elimina filas', () => {
  const parcel = parcelRows(new Polygon([ring(42), ring(7)]), '5344');
  assert.deepEqual(parcel.rows.map(row => row.to), ['V2','V3','V4','V1','V2','V3','V4','V1']);
  assert.ok(parcel.rows[7].length < parcel.rows[3].length);
  assert.equal(reportSymbols(parcel, new Polygon([ring(4)]), 100).dimensions.length, 0);
  assert.equal(parcel.total, 8);
});
