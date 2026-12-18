import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { FALLBACK, departmentsInView, query, search } from '../src/wfs';

const parcels = FALLBACK.filter(l => l.parcel);
const signal = new AbortController().signal;
const bbox = [-68.85, -32.90, -68.84, -32.89];
const feature = {
  type: 'Feature', id: 'parcela.1', properties: { PADRON: '01-001234' },
  geometry: { type: 'Point', coordinates: [-68.845, -32.895] },
};
const page = (features: unknown[], totalFeatures = features.length) => ({ type: 'FeatureCollection', features, totalFeatures });
function mockWfs(t: TestContext, ...results: unknown[]) {
  const calls: URLSearchParams[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(new URL(url).searchParams);
    return Response.json(results.shift() ?? page([]));
  });
  return calls;
}

test('Un solo parcelario por departamento y la fuente vigente de Luján', () => {
  assert.equal(parcels.length, 18);
  assert.equal(new Set(parcels.map(l => l.parcel)).size, 18);
  assert.equal(parcels.find(l => l.parcel === '06')?.typeName, 'geonode:lujan2');
  assert.equal(new Set(FALLBACK.map(l => l.id)).size, FALLBACK.length);
});

test('La selección departamental intersecta polígonos y pide sólo códigos', async t => {
  const codes = ['01', 5, '05'].map(CODIGO_DEP => ({ geometry: null, properties: { CODIGO_DEP } }));
  const calls = mockWfs(t, page(codes));
  assert.deepEqual(await departmentsInView(bbox, signal), ['01', '05']);
  assert.equal(calls[0].get('typeName'), 'geonode:DEPARTAMENTOS_4326');
  assert.equal(calls[0].get('propertyName'), 'CODIGO_DEP');
  assert.equal(calls[0].get('CQL_FILTER'),
    'INTERSECTS(the_geom,POLYGON((-68.85 -32.9,-68.84 -32.9,-68.84 -32.89,-68.85 -32.89,-68.85 -32.9)))');
});

test('La ausencia de índices válidos deja disponible la búsqueda por envolvente', async t => {
  const calls = mockWfs(t, page([{ properties: { CODIGO_DEP: '99' } }]), page([], 2), 'error');
  assert.deepEqual(await departmentsInView(bbox, AbortSignal.abort()), []);
  assert.deepEqual(await departmentsInView([NaN, 0, 0, 1], signal), []);
  for (let i = 0; i < 3; i++) assert.deepEqual(await departmentsInView(bbox, signal), []);
  assert.equal(calls.length, 3);
});

test('Si el WFS de límites falla, aún se pueden consultar los parcelarios', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('offline'); });
  assert.deepEqual(await departmentsInView(bbox, signal), []);
});

test('El BBOX y el resultado usan ejes correctos, paginación estable y atributos acotados', async t => {
  const calls = mockWfs(t, page([feature], 3));
  const batch = await query(parcels[0], bbox, signal, { limit: 1, offset: 1, slim: true });
  assert.equal(calls[0].get('bbox'), '-68.85,-32.9,-68.84,-32.89,EPSG:4326');
  assert.equal(calls[0].get('sortBy'), 'fid_1 A');
  assert.equal(calls[0].get('startIndex'), '1');
  assert.equal(calls[0].get('maxFeatures'), '1');
  assert.ok(!calls[0].get('propertyName')?.includes('CUIT'));
  assert.equal(batch.partial, true);
  const [x, y] = batch.features[0].getGeometry()!.getExtent();
  assert.ok(x < -7600000 && x > -7700000 && y < -3800000 && y > -3900000);
});

test('Unidades funcionales consultan primero la NC exacta y luego la matriz de 16 dígitos', async t => {
  const calls = mockWfs(t, page([]), page([feature]));
  const result = await search(FALLBACK, 'nc', '06 1234 5678 0123 45 00009', signal);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].get('typeName'), 'geonode:lujan2');
  assert.equal(calls[0].get('CQL_FILTER'), "(NOMENCLATU = '061234567801234500009')");
  assert.equal(calls[1].get('CQL_FILTER'), "(NOMENCLATU LIKE '0612345678012345%')");
  assert.equal(result.matrix, true);
  assert.equal(result.items[0].layer.parcel, '06');
});

test('NC con geometría nula representa una coincidencia sin ubicación, no otra unidad', async t => {
  const calls = mockWfs(t, page([{ ...feature, geometry: null }]));
  const result = await search(FALLBACK, 'nc', '011234567801234500009', signal);
  assert.equal(calls.length, 1);
  assert.equal(result.missing, 1);
  assert.equal(result.matrix, false);
  assert.equal(result.items.length, 0);
});

test('Ruteo por padrón rural y plano sin confundir números con prefijos coincidentes', async t => {
  const calls = mockWfs(t);
  await search(FALLBACK, 'padron', '68-001234', signal);
  await search(FALLBACK, 'plano', '16-106', signal);
  await search(FALLBACK, 'plano', '06-45160-3', signal);
  assert.equal(calls[0].get('typeName'), 'geonode:a__LGS_GRP_oct_GENERAL_ALVEAR');
  assert.equal(calls[0].get('CQL_FILTER'), "(PADRON = '68-001234')");
  assert.match(calls[1].get('CQL_FILTER')!, /LIKE '16-106-%'/);
  assert.equal(calls[2].get('CQL_FILTER'), "(NRO_PLANO = '06-45160-3')");
});

test('Los objetos de mensura usan un solo filtro espacial y temático', async t => {
  const calls = mockWfs(t);
  await query(FALLBACK.find(l => l.id.endsWith('#mensura-ph'))!, bbox, signal);
  assert.equal(calls[0].has('bbox'), false);
  assert.equal(calls[0].get('typeName'), 'geonode:parcelas_intervenciones');
  assert.match(calls[0].get('CQL_FILTER')!, /PROPIEDAD HORIZONTAL.*BBOX\(the_geom,.*'EPSG:4326'/);
});

test('Cancelación, entradas inválidas y filtros arbitrarios no generan solicitudes', async t => {
  const calls = mockWfs(t);
  await assert.rejects(search(FALLBACK, 'nc', '01', signal));
  await assert.rejects(search(FALLBACK, 'plano', "01-123' OR 1=1", signal));
  await assert.rejects(search(FALLBACK, 'padron', '68-001234', AbortSignal.abort()), { name: 'AbortError' });
  await assert.rejects(query(parcels[0], [1, 2, 3, NaN], signal));
  assert.equal(calls.length, 0);
});

test('El visor omite valores fiscales, uso y superficies de origen incluso si el WFS ignora propertyName', async t => {
  const { columns, csv, aggregate } = await import('../src/attributeData');
  const { matches } = await import('../src/matches');
  const { default: GeoJSON } = await import('ol/format/GeoJSON.js');
  const { AREA_FIELD, isHiddenParcelField, metricsFor } = await import('../src/parcelPublic');
  const raw = {
    ...feature, properties: { ...feature.properties, CODIGO_USO: 23, DESCRIPCIO: 'ejemplo oculto',
      Uso_inmueb: 'ejemplo oculto', USO: 'ejemplo oculto', VUT: 1212, AVALUO_TER: 2222, AVALUO_MEJ: 3434,
      AVALUO_TOT: 5656, SUPERFICIE: 0, SUPERFIC_1: 1006, SUPERFIC_2: 1006, SUPERFIC_3: 614,
      SUP_CART_M2: 987654321, ZONA: 'Urbana', NOMENCLATU: '010000000000000000001' },
    geometry: { type: 'Polygon', coordinates: [[[-68.85, -32.89], [-68.85, -32.8902],
      [-68.8498, -32.8902], [-68.8498, -32.89], [-68.85, -32.89]]] },
  };
  const calls = mockWfs(t, page([raw]), page([raw]), page([raw]));
  const selected = await search(FALLBACK, 'nc', raw.properties.NOMENCLATU, signal);
  const f = selected.items[0].feature, rows = [{feature: f, name: 'Capital'}];
  const fields = columns(rows);
  assert.deepEqual(fields, ['NOMENCLATU','PADRON',AREA_FIELD,'ZONA']);
  const area = f.get(AREA_FIELD);
  assert.ok(area > 400 && area < 430);
  assert.equal(area, Number(metricsFor(f)!.area.toFixed(2)));
  assert.equal(aggregate(rows,'ZONA',AREA_FIELD)[0].sum,area);
  assert.equal(matches(f, { field: AREA_FIELD, op:'equals', value: String(area).replace('.', ',') }), true);
  assert.equal(matches(f, { field:'*', op:'contains', value:'oculto' }), false);
  const text = csv([fields,fields.map(key => f.get(key))]) + new GeoJSON().writeFeature(f);
  assert.doesNotMatch(text,/SUPERFIC|VUT|AVALUO|CODIGO_USO|DESCRIPCIO|Uso_inmueb|oculto|987654321/i);
  for (const slim of [true, false]) {
    const result = await query(parcels[0], bbox, signal, { slim });
    assert.equal(result.features[0].get(AREA_FIELD),area);
  }
  for (const call of calls) {
    const props = call.get('propertyName')!.split(',');
    assert.ok(props.includes('the_geom') && props.includes('NOMENCLATU'));
    assert.ok(!props.some(isHiddenParcelField) && !props.includes(AREA_FIELD));
  }
});

test('Las 18 fuentes y sus variantes históricas usan campos explícitos y preservan los derechos de riego', async () => {
  const { parcelFields, isHiddenParcelField } = await import('../src/parcelPublic');
  for (const layer of [...parcels, ...FALLBACK.filter(l=>/parcelas_|parcelario_irrigado/i.test(l.typeName)),
    ...['lujan', 'lujan0', 'lujan1','a__LGS_GRP_oct_LUJAN_DE_CUYO0','a__LGS_GRP_oct_LUJAN_DE_CUYO1',
      'vuturb','Secano'].map(id=>({...FALLBACK[0],parcel:undefined,typeName:'geonode:'+id}))]) {
    const props = parcelFields(layer)!;
    assert.ok(props.includes('the_geom') && !props.some(isHiddenParcelField), layer.typeName);
    if (/parcelas_/i.test(layer.typeName)) assert.ok(props.includes('Uso_riego') && props.includes('Tipo_der_r'));
  }
  const other = FALLBACK.find(l=>l.typeName.endsWith('DEPARTAMENTOS_4326'))!;
  assert.equal(parcelFields(other),undefined);
});
