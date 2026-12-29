import test from 'node:test';
import assert from 'node:assert/strict';
import Polygon from 'ol/geom/Polygon.js';
import MultiPolygon from 'ol/geom/MultiPolygon.js';
import { fromLonLat } from 'ol/proj.js';
import { faja2 } from '../src/coordinates';
import { parcelMetrics, parcelRings, vertexCsv } from '../src/parcelCad';
import { parcelRows, reportSymbols, formatSide } from '../src/reportCoordinates';
import { reportRings } from '../src/reportSides';

// Capital: a real four-corner boundary with 11 intermediate WFS points.
// The largest departure from the chord is 10.27 mm, using full precision.
const source = [
  [-68.84747216,-32.88929072], [-68.84750975,-32.88943332], [-68.84751198,-32.88944171],
  [-68.84753671,-32.88953606], [-68.84757178,-32.88953006], [-68.84758471,-32.88952791],
  [-68.84763731,-32.88951914], [-68.84764650,-32.88951753], [-68.84768713,-32.88951073],
  [-68.84767768,-32.88947627], [-68.84766950,-32.88944642], [-68.84764656,-32.88936262],
  [-68.84763849,-32.88933358], [-68.84761916,-32.88926286], [-68.84748061,-32.88928911],
].map(pt => fromLonLat(pt));
const close = (points: number[][]) => [...points, points[0]];
const projected = (ring: number[][]) => close(ring.map(([x, y]) =>
  fromLonLat(faja2.inverse([2514200 + x, 6361400 + y]))));
const frame = new Polygon([projected([[-25,130], [140,130], [140,10], [-25,10]])]);

test('Capital · los rótulos y la tabla usan las mismas cuatro esquinas y cotas del lado completo', () => {
  const geometry = new MultiPolygon([[close(source)]]);
  const before = vertexCsv(parcelRings(geometry));
  const original = parcelRows(geometry, '5344', 'original');
  assert.equal(original.total, 15);
  for (const crs of ['5344', '32719', '3857'] as const) {
    const parcel = parcelRows(geometry, crs);
    assert.equal(parcel.originalTotal, 15);
    assert.equal(parcel.total, 4);
    assert.deepEqual(parcel.rows.map(r => r.fromPoint), [0,3,8,13].map(i => source[i]));
    assert.deepEqual(parcel.rows.map(r => r.to), ['V2','V3','V4','V1']);
    assert.deepEqual(parcel.rows.map(r => formatSide(r.length)), ['27,87','14,35','28,22','14,10']);
    const marks = reportSymbols(parcel, frame, 170);
    assert.deepEqual(marks.dimensions.map(d => d.text), ['27,87 m','14,35 m','28,22 m','14,10 m']);
    assert.deepEqual(marks.vertices.map(v => v.label), ['V1','V2','V3','V4']);
  }
  assert.equal(vertexCsv(parcelRings(geometry)), before);
  assert.equal(parcelMetrics(geometry)?.area.toFixed(2), '398.69');
  assert.equal(parcelMetrics(geometry)?.perimeter.toFixed(2), '84.54');
});

test('El cierre puede estar en medio de un lado, en ambos sentidos de recorrido', () => {
  for (const ring of [source, [...source].reverse()]) {
    for (let i = 0; i < source.length; i++) {
      const points = [...ring.slice(i), ...ring.slice(0,i)];
      const rows = parcelRows(new Polygon([close(points)]), '5344').rows;
      const expected = points.filter(p => [0,3,8,13].includes(source.indexOf(p)));
      assert.deepEqual(rows.map(r => r.fromPoint), expected);
      assert.deepEqual(rows[3].toPoint, rows[0].fromPoint);
    }
  }
});

test('Conserva una ochava pequeña, un retranqueo y desvíos que se acumulan aunque el giro local sea pequeño', () => {
  const shapes = [
    [[0,0],[10,0],[10,9.99],[9.99,10],[0,10]],
    [[0,0],[2,0],[2,.01],[6,.01],[6,0],[10,0],[10,10],[0,10]],
    [[0,0],[10,.012],[20,.022],[30,.012],[40,0],[40,20],[0,20]],
    [[0,0],[10,.016],[20,0],[20,10],[0,10]],
    [[0,0],[10,0],[9,0],[20,0],[20,10],[0,10]],
  ];
  for (const ring of shapes)
    assert.equal(reportRings(new Polygon([projected(ring)])).total, ring.length);
});

test('Agrupa cada parte y cada hueco por separado, sin unirlos ni alterar su cierre', () => {
  const box = (x:number,y:number,s:number) => projected([[x,y],[x+s/2,y],[x+s,y],[x+s,y+s],[x,y+s]]);
  const lots = new MultiPolygon([[box(0,0,30),box(5,5,8).reverse()], [box(50,0,20)]]);
  const grouped = parcelRows(lots, '5344');
  assert.equal(grouped.total,12);
  assert.equal(grouped.originalTotal,15);
  assert.deepEqual([0,4,8].map(i => grouped.rows[i].label),['P1 · A1 · V1','P1 · A2 · V1','P2 · A1 · V1']);
  for (const i of [0,4,8]) assert.deepEqual(grouped.rows[i+3].toPoint,grouped.rows[i].fromPoint);
  assert.equal(parcelRows(lots,'5344','original').total,15);
});

test('Encuadre de celular · las cuatro cotas caben aunque deba acortarse una línea guía', () => {
  const parcel = parcelRows(new Polygon([close(source)]), '5344');
  const portrait = new Polygon([projected([[32.7,104.2],[97.2,104.2],[97.2,-6.1],[32.7,-6.1]])]);
  const width = 84 * 390 / 667;
  const { dimensions, vertices } = reportSymbols(parcel, portrait, width);
  assert.equal(dimensions.length, 4);
  assert.equal(vertices.length, 4);
  assert.ok(dimensions.every(d => d.x >= 8.9 && d.x <= width - 8.9));
});
