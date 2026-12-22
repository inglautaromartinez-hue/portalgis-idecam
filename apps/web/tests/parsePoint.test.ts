import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCoordinates, systems, type Crs } from '../src/coordinates';
import { parsePoint } from '../src/parsePoint';

const point = [-69.181037, -33.632306];

test('Copiar en la barra y buscar devuelve el mismo punto en cada sistema disponible', () => {
  for (const system of Object.keys(systems) as Crs[]) {
    const shown = readCoordinates(system, point[0], point[1]);
    assert.ok(shown);
    const result = parsePoint(shown.copy, system);
    assert.ok(result && result.every((n, i) => Math.abs(n - point[i]) < 1e-7), system);
  }
});

test('La búsqueda interpreta la pareja Este, Norte copiada y el formato decimal argentino', () => {
  for (const text of [
    '2483203.43, 6279074.48',
    '2483203.43,6279074.48',
    '2483203.43 6279074.48',
    '2483203,43; 6279074,48',
    ' 2.483.203,43   6.279.074,48 ',
  ]) {
    const result = parsePoint(text, '5344');
    assert.ok(result && result.every((n, i) => Math.abs(n - point[i]) < 1e-7), text);
  }
});

test('Los metros se transforman con el sistema elegido y se rechazan en el modo geográfico', () => {
  for (const [system, text] of [
    ['22172', '2483203.21, 6279073.87'],
    ['32719', '483209.93, 6278597.29'],
    ['3857', '-7701197.81, -3979535.92'],
  ] as const) {
    const result = parsePoint(text, system);
    assert.ok(result && result.every((n, i) => Math.abs(n - point[i]) < 1e-7), text);
    assert.equal(parsePoint(text, '4326'), undefined);
  }
});

test('Latitud, longitud y direcciones de Maps siempre usan grados, con prioridad del punto explícito', () => {
  for (const system of ['5344', '4326'] as const) {
    for (const text of [
      '−33.632306°, −69.181037°',
      '-33.632306, -69.181037',
      '-33,632306; -69,181037',
      'https://maps.google.com/?q=-33.632306%2C-69.181037',
      'https://maps.google.com/?q=-33.632306%2C+-69.181037',
      'https://www.google.com/maps/search/?api=1&query=-33.632306%2C%20-69.181037',
      'https://www.google.com/maps/@-33.632306,-69.181037,18z',
      'https://www.google.com/maps/place/abc/@-32,-68,12z/data=!3d-33.632306!4d-69.181037!16sABC',
    ]) assert.deepEqual(parsePoint(text, system), point, text);
  }
});

test('La búsqueda descarta pares incompletos, grados fuera de rango y fragmentos de otros números', () => {
  for (const text of [
    '2483203.43', '2483203.43, ', '6279074.48, 2483203.43', '2483203.43, 6279074.48m', '2483203.43, 6279074.4.8',
    '2483203.43, 6279074.48, 0', '152483202627889600001', '-33.63, -690', '86, -69', '-33.6, -69.',
    'https://maps.google.com/?q=-33.632306,-690000', 'https://www.google.com/maps/@-33.63,-69.181037x',
  ]) assert.equal(parsePoint(text, '5344'), undefined, text);
});
