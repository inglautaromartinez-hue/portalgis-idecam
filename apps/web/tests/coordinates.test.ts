import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseCrs, defaultCrs, faja2, isCrs, readCoordinates, systems, toGeographic, type Crs } from '../src/coordinates';

// Independent controls from PROJ / EPSG v12.029, always_xy=True, including
// inverse EPSG:9264 for POSGAR 2007. Tolerances test numerical agreement,
// not the survey accuracy of the original coordinates or datum operations.
const tunuyan: [number, number] = [-69.181037, -33.632306];
const controls: Record<Exclude<Crs, '4326'>, [number, number]> = {
  '5343': [1761587.36282444, 6275523.30192025],
  '5344': [2483203.42574232, 6279074.47726900],
  '5345': [3204801.55720941, 6274547.67241752],
  '22172': [2483203.20707100, 6279073.86664067],
  '22182': [2483203.20707109, 6279073.86661980],
  '22192': [2483292.57792935, 6279279.59684253],
  '32719': [483209.92578826, 6278597.29405215],
  '3857': [-7701197.81139062, -3979535.91853744],
};

function near(actual: number[], expected: number[], tolerance: number) {
  assert.ok(Math.hypot(actual[0] - expected[0], actual[1] - expected[1]) < tolerance,
    `Se obtuvo ${actual} en lugar de ${expected}`);
}

test('La selección prioriza el enlace válido, la preferencia guardada y finalmente POSGAR 2007 Faja 2', () => {
  assert.equal(defaultCrs, '5344');
  assert.equal(chooseCrs(null, null), '5344');
  assert.equal(chooseCrs(null, '4326'), '4326');
  assert.equal(chooseCrs('22172', '32719'), '22172');
  assert.equal(systems[defaultCrs].projection, faja2);
  for (const code of Object.keys(systems)) assert.ok(isCrs(code));
  for (const value of [null, '', 'EPSG:5344', '5344 ', '999999', 'constructor', 'toString', '__proto__']) {
    assert.equal(isCrs(value), false);
    assert.equal(chooseCrs(value, '32719'), '32719');
    assert.equal(chooseCrs(value, value), '5344');
  }
});

test('La barra de Tunuyán conserva Este y Norte en metros con formato local y copia sin miles', () => {
  const result = readCoordinates(defaultCrs, ...tunuyan);
  assert.ok(result);
  assert.equal(result.first, '2.483.203,43');
  assert.equal(result.second, '6.279.074,48');
  assert.equal(result.copy, '2483203.43, 6279074.48');
  assert.equal(result.warning, '');
});

test('WGS 84 muestra y copia latitud primero sin invertir el orden geográfico interno', () => {
  const result = readCoordinates('4326', ...tunuyan);
  assert.ok(result);
  assert.equal(result.first, '-33.632306°');
  assert.equal(result.second, '-69.181037°');
  assert.equal(result.copy, '-33.632306, -69.181037');
  assert.deepEqual(toGeographic('4326', ...tunuyan), tunuyan);
});

for (const code of Object.keys(controls) as (keyof typeof controls)[]) {
  test(`EPSG:${code} coincide con PROJ y el par copiado recupera la posición de la captura`, () => {
    const expected = controls[code];
    near(systems[code].projection.forward(tunuyan), expected, 0.000001);
    const result = readCoordinates(code, ...tunuyan);
    assert.ok(result);
    assert.equal(result.copy, expected.map(v => v.toFixed(2)).join(', '));
    const [east, north] = result.copy.split(', ').map(Number);
    const point = toGeographic(code, east, north);
    assert.ok(point);
    near(point, tunuyan, 1e-7);
  });
}

test('Las fajas POSGAR 2007 conservan los valores de control dentro de sus zonas', () => {
  const zones: [Crs, [number, number], [number, number]][] = [
    ['5343', [-70.55, -36.5], [1629911.43094986, 5959963.93450938]],
    ['5344', [-68.84725, -32.88982], [2514292.91905480, 6361427.29238888]],
    ['5345', [-67.08, -34.62], [3400953.25611938, 6168999.16266807]],
  ];
  for (const [code, lonLat, eastNorth] of zones) {
    const read = readCoordinates(code, ...lonLat);
    assert.ok(read);
    assert.equal(read.warning, '');
    assert.equal(read.copy, eastNorth.map(v => v.toFixed(2)).join(', '));
    const location = toGeographic(code, ...eastNorth);
    assert.ok(location);
    near(location, lonLat, 1e-8);
  }
});

test('La barra advierte sobre fajas ajenas, zonas UTM y la aproximación de Campo Inchauspe', () => {
  for (const code of ['5343', '5345'] as const) assert.match(readCoordinates(code, ...tunuyan)!.warning, /fuera/i);
  assert.match(readCoordinates('22192', ...tunuyan)!.warning, /aproximada/i);
  assert.equal(readCoordinates('32719', ...tunuyan)!.warning, '');
  for (const [lon,lat] of [[-73,-33],[-65,-33],[-69,1],[-69,-81]]) {
    assert.match(readCoordinates('32719', lon, lat)!.warning, /fuera/i);
  }
});

test('Se descartan números inválidos, proyecciones imposibles y coordenadas fuera del mapa', () => {
  for (const code of Object.keys(systems) as Crs[]) {
    for (const bad of [NaN, Infinity, -Infinity]) {
      assert.equal(readCoordinates(code, bad, -33), undefined);
      assert.equal(readCoordinates(code, -69, bad), undefined);
      assert.equal(toGeographic(code, bad, 6279074), undefined);
      assert.equal(toGeographic(code, 2483203, bad), undefined);
    }
    assert.equal(toGeographic(code, 1e9, 1e9), undefined);
  }
  for (const [lon, lat] of [[181, 0], [-181, 0], [0, 89], [0, -89]]) {
    assert.equal(toGeographic('4326', lon, lat), undefined);
  }
});
