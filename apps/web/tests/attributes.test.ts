import test from 'node:test';
import assert from 'node:assert/strict';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import { matches } from '../src/matches';
import { aggregate, columns, compareValues, csv } from '../src/attributeData';

const rows = [null, '4,5', '', 0, 's/d', 6].map((sup, i) => ({
  name: 'Parcelas',
  feature: new Feature({ geometry: new Point([0, 0]), sup, distrito: i === 0 ? null : 'Maipú', PADRON: '00123' }),
}));

test('El filtro considera acentos, ceros iniciales y valores nulos', () => {
  assert.equal(matches(rows[0].feature, { field: 'PADRON', op: 'equals', value: '123' }), false);
  assert.equal(matches(rows[1].feature, { field: '*', op: 'contains', value: 'MAIPU' }), true);
  assert.equal(matches(rows[0].feature, { field: 'distrito', op: 'contains', value: 'null' }), false);
  assert.equal(matches(rows[3].feature, { field: 'sup', op: 'equals', value: '0' }), true);
  assert.deepEqual(columns(rows), ['PADRON', 'distrito', 'sup']);
});

test('El promedio cuenta ceros y excluye valores ausentes y no numéricos', () => {
  assert.deepEqual(aggregate(rows, 'distrito', 'sup'), [
    { label: 'Maipú', count: 5, valid: 3, sum: 10.5, avg: 3.5 },
    { label: null, count: 1, valid: 0, sum: null, avg: null },
  ]);
});

test('El CSV conserva identificadores y escapa comillas, separadores y fórmulas', () => {
  assert.equal(csv([['00123', 'a;b"c', '  =1+2', '@X', -2]]), '\uFEFF"00123";"a;b""c";"\'  =1+2";"\'@X";"-2"');
});

test('Las nomenclaturas de 21 cifras se ordenan sin perder el último dígito', () => {
  assert.ok(compareValues('041602002200000600005', '041602002200000600006') < 0);
  assert.ok(compareValues('10,2', '5,2') > 0);
});
