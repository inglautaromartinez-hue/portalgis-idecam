import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { searchParcel } from '../src/ideParcel';
import { AREA_FIELD } from '../src/parcelPublic';
import { FALLBACK } from '../src/wfs';

const parcels = FALLBACK.filter(l => l.parcel);
const nc = '152483202627889600001';
const signal = new AbortController().signal;
const other = nc.slice(0, 16) + '00002';
const ring = [[-69.181, -33.633], [-69.180, -33.633], [-69.180, -33.634], [-69.181, -33.634], [-69.181, -33.633]];
const geometry = { type: 'Polygon', coordinates: [ring] };
const ide = { type: 'Feature', geometry, properties: {
  nc, calle: 'CALLE DE PRUEBA', altura: 'S/N', VUT: 123, AVALUO: 999, CUIT_TITUL: 'privado', USO: 'privado',
  SUPERFICIE: 10, SUP_CART_M2: 77, FUENTE: 'otra fuente', notes: 'ignorar',
} };
const wfs = (value: string, shape: unknown = geometry) => ({
  type: 'Feature', geometry: shape, properties: { NOMENCLATU: value }, id: 'a__LGS_GRP_oct_TUNUYAN.12',
});
const page = (...features: unknown[]) => ({ type: 'FeatureCollection', features, totalFeatures: features.length });
function setup(t: TestContext, answer: () => unknown, local: () => unknown = () => page()) {
  const calls: URL[] = [];
  const options: RequestInit[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const query = new URL(url);
    const layer = query.searchParams.get('typeName');
    calls.push(query);
    if (!layer) options.push(init);
    const body = !layer ? answer() : layer.includes('TUNUYAN') ? local() : page();
    return body instanceof Response ? body : Response.json(body);
  });
  return { calls, options };
}

test('La consulta de respaldo exige los 18 WFS, igualdad de NC y una lista de campos pública', async t => {
  const { calls, options } = setup(t, () => ({ ...page(ide), properties: { exceededTransferLimit: false } }));
  const result = await searchParcel([], 'nc', '15 2483202 6278896 00001', signal);
  const last = calls.pop()!;
  assert.deepEqual(calls.flatMap(u => u.searchParams.get('typeName')!.split(',')).sort(), parcels.map(l => l.typeName).sort());
  assert.equal(last.origin, 'https://ide.mendoza.gov.ar');
  assert.equal(decodeURIComponent(last.pathname), '/server/rest/services/Hosted/Parcelas_tunuyán_v1/FeatureServer/0/query');
  assert.equal(last.searchParams.get('where'), "nc = '" + nc + "'");
  assert.equal(last.searchParams.get('outFields'), 'nc,calle,altura');
  assert.equal(last.searchParams.get('outSR'), '4326');
  assert.equal(last.searchParams.get('resultRecordCount'), '2');
  assert.equal(options[0].credentials, 'omit');
  assert.equal(options[0].referrerPolicy, 'no-referrer');
  assert.ok(options[0].signal instanceof AbortSignal);
  assert.equal(result.total, 1);
  const [{ layer, feature }] = result.items;
  assert.equal(layer.name, 'Tunuyán · IDE Mendoza');
  assert.equal(layer.parcel, '15');
  assert.equal(layer.id, parcels.find(l => l.parcel === '15')!.id);
  assert.equal(feature.get('NOMENCLATU'), nc);
  assert.equal(feature.get('FUENTE'), 'IDE Mendoza');
  assert.equal(feature.get('NRO_PUERTA'), 'S/N');
  assert.deepEqual(feature.getKeys().sort(), [AREA_FIELD, 'geometry', 'NOMENCLATU', 'DEPARTAMEN', 'FUENTE', 'CALLE', 'NRO_PUERTA'].sort());
  assert.ok(feature.get(AREA_FIELD) > 10000 && feature.get(AREA_FIELD) < 11000);
  assert.ok(feature.getGeometry()!.getExtent()[0] < -7_000_000);
});

test('Los 18 departamentos tienen una única ruta verificada y un campo NC explícito', async t => {
  const { calls } = setup(t, () => page());
  for (const layer of parcels) {
    const value = layer.parcel + nc.slice(2);
    await searchParcel([], 'nc', value, signal);
    const query = calls.at(-1)!;
    const fields = query.searchParams.get('outFields')!.split(',');
    assert.ok(['nc', 'nomenclatu'].includes(fields[0]));
    assert.deepEqual(fields.slice(1), layer.parcel === '06' ? [] : ['calle', 'altura']);
    assert.equal(query.searchParams.get('where'), fields[0] + " = '" + value + "'");
  }
  assert.equal(new Set(calls.filter(u => u.hostname === 'ide.mendoza.gov.ar').map(u => u.pathname)).size, 18);
});

test('La NC exacta WFS con geometría, la búsqueda por matriz, padrón o plano y los fallos WFS no consultan la IDE', async t => {
  let failure = false;
  const { options } = setup(t, () => page(ide), () => failure ? new Response('', { status: 503 }) : page(wfs(nc)));
  const result = await searchParcel(parcels, 'nc', nc, signal);
  assert.equal(result.items[0].layer.name, 'Tunuyán');
  assert.equal(result.items[0].feature.get('FUENTE'), undefined);
  await searchParcel(parcels, 'nc', nc.slice(0, 16), signal);
  await searchParcel(parcels, 'padron', '15-123456', signal);
  await searchParcel(parcels, 'plano', '15-1234', signal);
  await searchParcel(parcels, 'nc', '99' + nc.slice(2), signal);
  failure = true;
  const incomplete = await searchParcel(parcels, 'nc', nc, signal);
  assert.deepEqual(incomplete.failed, ['Tunuyán']);
  assert.equal(options.length, 0);
});

test('Se admite la unidad exacta MultiPolygon al faltar la geometría WFS o si solo figuran otras unidades', async t => {
  let record = wfs(nc, null);
  setup(t, () => page({ ...ide, geometry: { type: 'MultiPolygon', coordinates: [[ring]] } }), () => page(record));
  for (const candidate of [wfs(nc, null), wfs(other)]) {
    record = candidate;
    const result = await searchParcel(parcels, 'nc', nc, signal);
    assert.equal(result.items[0].feature.getGeometry()?.getType(), 'MultiPolygon');
    assert.equal(result.items[0].feature.get('NOMENCLATU'), nc);
    assert.equal(result.missing, 0);
    assert.equal(result.matrix, false);
  }
});

test('Respuestas incompletas, ajenas o inválidas conservan las alternativas WFS sin seleccionar', async t => {
  let answer: unknown;
  setup(t, () => answer, () => page(wfs(other)));
  const invalid = [null, { type: 'Point', coordinates: ring[0] }, { type: 'Polygon', coordinates: [] },
    { type: 'Polygon', coordinates: [ring.slice(1)] },
    { type: 'Polygon', coordinates: [[ring[0], ring[2], ring[1], ring[3], ring[0]]] },
    { type: 'Polygon', coordinates: [ring.map(([x,y]) => [x - 10, y])] },
    { type: 'Polygon', coordinates: [ring.map(([x,y]) => [String(x), y])] }];
  for (answer of [page(), page(ide, ide), { ...page(ide), exceededTransferLimit: true },
    { ...page(ide), properties: { exceededTransferLimit: true } }, { error: {} },
    page({ ...ide, properties: { nc: other } }), ...invalid.map(geometry => page({ ...ide, geometry })),
    new Response('', { status: 503 }), new Response('no es JSON')]) {
    const result = await searchParcel(parcels, 'nc', nc, signal);
    assert.equal(result.matrix, true);
    assert.equal(result.items[0].feature.get('NOMENCLATU'), other);
  }
});

test('El tiempo de espera conserva el resultado WFS y una cancelación explícita detiene la búsqueda', async t => {
  const ctrl = new AbortController();
  let cancel = false;
  setup(t, () => {
    if (!cancel) throw new DOMException('Timeout', 'TimeoutError');
    ctrl.abort();
    return page(ide);
  });
  const original = await searchParcel(parcels, 'nc', nc, ctrl.signal);
  assert.equal(original.items.length, 0);
  assert.equal(original.ideFailed, true);
  cancel = true;
  await assert.rejects(searchParcel(parcels, 'nc', nc, ctrl.signal), { name: 'AbortError' });
});
