import assert from 'node:assert/strict';
import test from 'node:test';
import { parcelDxf, type Ring } from '../src/parcelCad';

// Regression for the drawing that failed in AutoCAD 2021, Malargüe.
// Only coordinates, in the original order and at CSV precision.
const parcel = [
  [2446184.9672, 6075459.3713], [2446229.9629, 6075460.7287], [2446231.4661, 6075410.6426],
  [2446210.4581, 6075410.0084], [2446204.1987, 6075409.8210], [2446192.1991, 6075409.4627],
  [2446180.2003, 6075409.1055], [2446124.2053, 6075407.4243], [2446123.0219, 6075457.5212],
  [2446133.0114, 6075457.8120], [2446143.0109, 6075458.1129], [2446163.0089, 6075458.7135],
  [2446182.9969, 6075459.3051],
];
function ring(points: number[][], part = 1, index = 0): Ring {
  return { part, index, vertices: points.map(([east, north]) => ({ east, north, map: [] })) };
}

type RecordTags = [number, string][];
const field = (r: RecordTags, k: number) => r.find(([code]) => code === k)?.[1];
function parse(file: string) {
  assert.match(file, /^0\r\nSECTION\r\n[\x20-\x7e\r\n]+0\r\nEOF\r\n$/);
  assert.doesNotMatch(file, /(?<!\r)\n|\{\w+\}|NaN|Infinity|undefined/);
  const lines = file.slice(0, -2).split('\r\n');
  assert.equal(lines.length % 2, 0);
  const rows: RecordTags[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]);
    assert.ok(Number.isInteger(code) && code !== 999);
    if (code === 0 || code === 9) rows.push([]);
    rows.at(-1)!.push([code, lines[i + 1]]);
  }
  const all = (type: string) => rows.filter(r => r[0][1] === type);
  const tag = (type: string, code: number) => field(all(type)[0], code)!;
  const handles = new Set<string>();
  for (const r of rows) {
    if (r[0][0] !== 0) continue;
    const handle = field(r, r[0][1] === 'DIMSTYLE' ? 105 : 5);
    if (!handle) continue;
    assert.ok(!handles.has(handle), 'Identificador repetido ' + handle);
    assert.ok(parseInt(handle, 16) < parseInt(tag('$HANDSEED', 5), 16));
    handles.add(handle);
  }
  for (const r of rows) {
    for (const [code, value] of r) {
      if (((code >= 330 && code <= 369) || (code >= 390 && code <= 399)) && value !== '0')
        assert.ok(handles.has(value), 'Referencia sin destino ' + value);
    }
  }
  return { all, tag };
}

test('AutoCAD 2000 declara las capas, los bloques y el propietario de cada anillo', () => {
  const { all, tag } = parse(parcelDxf([
    ring(parcel), ring([[2446140,6075420],[2446145,6075421],[2446142,6075430]], 1, 1),
    ring(parcel.map(([x, y]) => [x+200, y]), 2),
  ]));
  assert.deepEqual(all('SECTION').map(r => field(r, 2)),
    ['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']);
  assert.equal(tag('$ACADVER', 1), 'AC1015');
  assert.equal(tag('$INSUNITS', 70), '6');
  assert.equal(tag('$MEASUREMENT', 70), '1');
  const model = field(all('BLOCK_RECORD').find(r => field(r, 2) === '*Model_Space')!, 5);
  assert.ok(model && all('BLOCK').some(r => field(r, 330) === model));
  const layers = all('LAYER').map(r => field(r, 2));
  assert.equal(Number(field(all('TABLE').find(r => field(r, 2) === 'LAYER')!, 70)), layers.length);
  const entities = all('LWPOLYLINE');
  assert.deepEqual(entities.map(r => field(r, 8)), ['PARTE_1_EXTERIOR','PARTE_1_INTERIOR_1','PARTE_2_EXTERIOR']);
  for (const r of entities) {
    assert.ok(layers.includes(field(r, 8)));
    assert.equal(field(r, 330), model);
    assert.equal(field(r, 70), '1');
    assert.equal(Number(field(r, 90)), r.filter(([k]) => k === 10).length);
  }
  assert.equal(Number(tag('$EXTMAX', 10)), 2446431.4661);
});

test('Malargüe conserva sus 13 vértices, el encuadre y el cierre en los dos formatos', () => {
  for (const version of ['R2000', 'R12'] as const) {
    const { all, tag } = parse(parcelDxf([ring(parcel)], version));
    const center = [Number(tag('VPORT',12)), Number(tag('VPORT',22))];
    const height = Number(tag('VPORT',40));
    for (const axis of [0,1]) {
      const values = parcel.map(p => p[axis]);
      assert.equal(Number(tag('$EXTMIN',10+axis*10)), Math.min(...values));
      assert.equal(Number(tag('$EXTMAX',10+axis*10)), Math.max(...values));
      assert.ok(values.every(v => Math.abs(v - center[axis]) < height / 2));
    }
    if (version === 'R12') {
      assert.equal(tag('$ACADVER',1),'AC1009');
      assert.equal(tag('POLYLINE',66),'1');
      assert.equal(tag('POLYLINE',70),'1');
      assert.equal(all('SEQEND').length,1);
      assert.equal(all('LWPOLYLINE').length,0);
      assert.ok(all('VERTEX').every(r => field(r,70) === undefined));
      assert.deepEqual(all('VERTEX').map(r => [Number(field(r,10)), Number(field(r,20))]), parcel);
    } else {
      const p = all('LWPOLYLINE')[0];
      assert.deepEqual(p.flatMap(([k,v],i) => k === 10 ? [[Number(v),Number(p[i+1][1])]] : []),parcel);
    }
  }
});

test('El DXF elimina solo tramos de longitud cero y rechaza contornos no exportables', () => {
  assert.throws(() => parcelDxf([]));
  assert.throws(() => parcelDxf([ring([[0,0],[1,1],[2,2]])]));
  assert.throws(() => parcelDxf([ring([[0,0],[0,1],[NaN,2]])]));
  const rounded = ring([[0,0],[0,0.00001],[1,1],[1,0],[0,0]]);
  assert.equal(parse(parcelDxf([rounded])).tag('LWPOLYLINE',90), '3');
  assert.equal(parse(parcelDxf([rounded], 'R12')).all('VERTEX').length, 3);
});
