import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NETWORKS, WFS_URL } from '../src/power/config';
import type { Parcel } from '../src/power/compute';
import { fetchPower, searchBox } from '../src/power/fetchPower';

const ring = [[-68.9,-33],[-68.899,-33],[-68.899,-32.999],[-68.9,-32.999],[-68.9,-33]];
const parcel: Parcel = {
  type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] },
  properties: { NOMENCLATU: 'no enviar' }, bbox: [0, 0, 1, 1],
};
const line = {
  type: 'Feature', id: 'line.1',
  geometry: { type: 'LineString', coordinates: [ring[0], ring[1]] },
  properties: { distribuid: 'Cooperativa', tension_kv: '13,2', PROPIEDAD: 'Alta', TENSION: 132, CUIT: 'privado' },
};
const page = {
  type: 'FeatureCollection', numberMatched: 1, numberReturned: 1, totalFeatures: 1,
  crs: { properties: { name: 'urn:ogc:def:crs:EPSG::4326' } }, features: [line],
};
const empty = { ...page, features: [], numberMatched: 0, numberReturned: 0, totalFeatures: 0, crs: null };
const load = () => fetchPower(parcel, new AbortController().signal);

test('Redes consulta cuatro WFS con margen de 200 m, campos mínimos y sin atributos del lote', async t => {
  const calls: [URL, RequestInit][] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push([new URL(url), init]);
    return Response.json(page);
  });
  const result = await load();
  assert.equal(result.complete, true);
  assert.equal(calls.length, 4);
  assert.ok(!JSON.stringify(result).includes('privado'));
  const dx = 200 / (110000 * Math.cos(-32.9995 * Math.PI / 180)), dy = 200 / 110000;
  calls.forEach(([url, options], i) => {
    const query = url.searchParams;
    assert.equal(url.origin + url.pathname, WFS_URL);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(query.get('typeNames'), NETWORKS[i].layer);
    assert.equal(query.get('propertyName'), NETWORKS[i].fields);
    assert.equal(query.get('version'), '2.0.0');
    assert.equal(query.get('count'), '400');
    assert.equal(query.get('bbox'), [-68.9-dx,-33-dy,-68.899+dx,-32.999+dy,'EPSG:4326'].join(','));
    assert.ok(!url.href.includes('NOMENCLATU'));
    const p = result.sources[i].features[0].properties!;
    assert.equal(p.source, NETWORKS[i].id);
    assert.equal(p.voltageRaw, p.source === 'alta' ? '132' : '13,2');
    assert.equal(p.operator, p.source === 'alta' ? 'Alta' : 'Cooperativa');
  });
});

test('Redes conserva los tramos verificados y distingue vacío, fallo y truncamiento', async t => {
  const replies = [Response.json(page), Response.json(empty), new Response('', { status: 503 }),
    Response.json({ ...empty, numberMatched: 100 })];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  const result = await load();
  assert.equal(result.complete, false);
  assert.deepEqual(result.sources.map(s => [s.complete, s.features.length]), [[true,1],[true,0],[false,0],[false,0]]);
});

test('Redes descarta fuentes paginadas, con CRS dudoso, coordenadas erróneas o exceso de volumen', async t => {
  const wrong = (coordinates: number[][]) => Response.json({
    ...page, features: [{ ...line, geometry: { ...line.geometry, coordinates } }],
  });
  const replies = [
    Response.json({ ...page, crs: null }), Response.json({ ...page, links: [{ rel: 'next' }] }),
    wrong([[-33,-68.9],[-33,-68.899]]), wrong([[200,33],[-68.9,-33]]),
    wrong(Array(50_001).fill(ring[0])), Response.json(empty, {headers:{'Content-Length':'2500001'}}),
    new Response(JSON.stringify(empty) + ' '.repeat(2_500_000)), new Response('<ServiceException/>'),
  ];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  for (let i = 0; i < 2; i++) {
    const result = await load();
    assert.equal(result.complete, false);
    assert.ok(result.sources.every(s => !s.complete && !s.features.length));
  }
});

test('Una consulta vencida queda incompleta y una cancelada no emite resultados', async t => {
  const controller = new AbortController();
  const timeout = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => timeout.signal);
  const calls = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))));
  const pending = fetchPower(parcel, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(fetchPower(parcel, controller.signal), { name: 'AbortError' });
  assert.equal(calls.mock.callCount(), 4);
  const timed = load();
  timeout.abort();
  assert.equal((await timed).complete, false);
});

test('Redes no consulta puntos de referencia ni parcelas abiertas o demasiado extensas', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json(empty));
  await assert.rejects(fetchPower({ ...parcel, geometry: { type: 'Point', coordinates: ring[0] } } as unknown as Parcel,
    new AbortController().signal));
  assert.throws(() => searchBox({ ...parcel, geometry: { type: 'Polygon', coordinates: [ring.slice(0,-1)] } }));
  assert.throws(() => searchBox({ ...parcel, geometry: {
    type: 'MultiPolygon', coordinates: [[ring], [ring.map(([x,y]) => [x+1,y+1])]],
  } }));
  assert.equal(calls.mock.callCount(), 0);
});
