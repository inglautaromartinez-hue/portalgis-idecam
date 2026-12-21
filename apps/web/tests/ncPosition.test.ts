import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ncPosition } from '../src/ncPosition';

test('La NC posicional de Tunuyán y su matriz dan el mismo punto en longitud y latitud', () => {
  const point = ncPosition('152483202627889600001');
  assert.ok(point);
  assert.ok(Math.abs(point[0] + 69.18105573) < 1e-7);
  assert.ok(Math.abs(point[1] + 33.63391509) < 1e-7);
  assert.deepEqual(ncPosition('1524832026278896'), point);
  assert.deepEqual(ncPosition(' 15-2483202.6278896 / 00009 '), point);
  assert.ok(ncPosition('01 2514293 6361427'));
});

test('No estima una ubicación para NC no posicionales, inválidas o fuera del departamento', () => {
  for (const raw of [
    '041602002200000600005', '150000000000000000000', '152483202627889', '15248320262788960000',
    '1524832026278896000010', '15x24832026278896', '15-2483202,6278896', '-1524832026278896',
    '9924832026278896', '0124832026278896', '1520000006000000', '1524832026999999',
  ]) assert.equal(ncPosition(raw), undefined, raw);
});
