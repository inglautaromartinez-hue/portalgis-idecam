import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { FALLBACK, departmentsInView, query, search } from '../src/wfs';
import { referenceFor } from '../src/NcReference';
import { AREA_FIELD, isHiddenParcelField } from '../src/parcelPublic';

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

const nc = '152483202627889600001';
const matrix = nc.slice(0, 16);
const otherUnit = matrix + '00002';
const sourceName = (code: string) => parcels.find(l => l.parcel === code)!.typeName;
const record = (code: string, value: string) => ({
  ...feature, id: sourceName(code).split(':')[1] + '.20740',
  properties: { ...feature.properties, NOMENCLATU: value },
});
const sourceNames = (call: URLSearchParams) => call.get('typeName')!.split(',');

function mockParcelSources(t: TestContext, answer: (codes: string[], filter: string) => ReturnType<typeof page> | Response) {
  const calls: URLSearchParams[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const call = new URL(url).searchParams;
    calls.push(call);
    const codes = sourceNames(call).map(name => parcels.find(l => l.typeName === name)!.parcel!);
    const result = answer(codes, call.get('CQL_FILTER') ?? '');
    return result instanceof Response ? result : Response.json(result);
  });
  return calls;
}

function checkPublicFields(call: URLSearchParams) {
  const names = sourceNames(call);
  const fields = call.get('propertyName')!;
  const groups = names.length === 1 ? [fields] : fields.slice(1, -1).split(')(');
  assert.equal(groups.length, names.length);
  for (const group of groups) {
    const props = group.split(',');
    assert.ok(props.includes('the_geom') && props.includes('NOMENCLATU'));
    assert.ok(!props.some(isHiddenParcelField) && !props.includes(AREA_FIELD));
  }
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

test('Una NC sin coincidencias agota los 18 WFS sin BBOX, incluso con catálogo y departamento restringidos', async t => {
  const calls = mockParcelSources(t, () => page([]));
  const progress: number[][] = [];
  const result = await search([parcels[0]], 'nc', nc, signal, '01', (n, total) => progress.push([n, total]));
  assert.deepEqual(calls.flatMap(sourceNames).sort(), parcels.map(l => l.typeName).sort());
  for (const call of calls) {
    checkPublicFields(call);
    assert.equal(call.has('bbox'), false);
    assert.deepEqual(call.get('CQL_FILTER')!.split(';'), sourceNames(call).map(() => "(NOMENCLATU LIKE '" + matrix + "%')"));
  }
  assert.deepEqual(progress.at(-1), [18, 18]);
  assert.equal(result.sources, 18);
  assert.deepEqual(result.failed, []);
  assert.equal(result.total, 0);
  assert.equal(result.matrix, false);
  assert.equal(result.items.length, 0);
  const ref = referenceFor('15 2483202 6278896 00001', result);
  assert.equal(ref?.digits, nc);
  assert.deepEqual(ref?.failed, []);
  assert.match(ref!.message, /18 WFS/);
  assert.deepEqual(ref!.alternatives, []);
  assert.deepEqual(referenceFor(matrix, result)?.point, ref!.point);
  assert.equal(referenceFor('041602002200000600005', result), undefined);
  assert.equal(referenceFor(nc, { ...result, partial: true }), undefined);
});

test('La NC exacta en otro departamento prevalece sobre una unidad de la matriz en el departamento del prefijo', async t => {
  const calls = mockParcelSources(t, codes => page(codes.flatMap(code =>
    code === '15' ? [record(code, otherUnit)] : code === '06' ? [record(code, nc)] : [])));
  const result = await search([], 'nc', '15 2483202 6278896 00001', signal);
  assert.deepEqual(calls.flatMap(sourceNames).sort(), parcels.map(l => l.typeName).sort());
  assert.equal(result.matrix, false);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].layer.parcel, '06');
  assert.equal(result.items[0].feature.get('NOMENCLATU'), nc);
  assert.equal(referenceFor(nc, result), undefined);
});

test('La matriz de 16 dígitos se distingue de una alternativa a una unidad ausente', async t => {
  mockParcelSources(t, codes => page(codes.includes('15') ? [record('15', otherUnit)] : []));
  const direct = await search([], 'nc', matrix, signal);
  assert.equal(direct.matrix, false);
  assert.equal(referenceFor(matrix, direct), undefined);
  assert.equal(direct.items[0].layer.parcel, '15');
  const alternative = await search([], 'nc', nc, signal);
  assert.equal(alternative.matrix, true);
  assert.equal(alternative.items[0].feature.get('NOMENCLATU'), otherUnit);
  const ref = referenceFor(nc, alternative);
  assert.equal(ref?.digits, nc);
  assert.match(ref!.message, /otras unidades/);
  assert.equal(ref!.alternatives[0].feature.get('NOMENCLATU'), otherUnit);
});

test('Cuando se trunca la matriz, el WFS vuelve a buscar la unidad exacta fuera de la primera página', async t => {
  const calls = mockParcelSources(t, (codes, filter) => {
    if (!codes.includes('15')) return page([]);
    return filter.includes('LIKE') ? page([record('15', otherUnit)], 101) : page([record('15', nc)]);
  });
  const result = await search(FALLBACK, 'nc', nc, signal);
  const exact = calls.filter(call => call.get('CQL_FILTER')!.includes("NOMENCLATU = '" + nc + "'"));
  assert.equal(exact.length, 1);
  assert.ok(sourceNames(exact[0]).includes(sourceName('15')));
  assert.equal(result.items[0].feature.get('NOMENCLATU'), nc);
  assert.equal(result.partial, false);
  assert.equal(result.matrix, false);
});

test('Si la matriz se trunca y la consulta exacta descarta la unidad, se centra en la NC solicitada', async t => {
  const calls = mockParcelSources(t, (codes, filter) =>
    codes.includes('15') && filter.includes('LIKE') ? page([record('15', otherUnit)], 101) : page([]));
  const result = await search(FALLBACK, 'nc', nc, signal);
  assert.ok(calls.some(call => call.get('CQL_FILTER')!.includes("NOMENCLATU = '" + nc + "'")));
  assert.equal(result.partial, true);
  assert.equal(result.matrix, true);
  assert.equal(referenceFor(nc, result)?.digits, nc);
});

test('La NC exacta con geometría nula conserva la coincidencia aunque otra unidad tenga geometría', async t => {
  mockParcelSources(t, codes => page(codes.includes('15') ?
    [{ ...record('15', nc), geometry: null }, record('15', otherUnit)] : []));
  const result = await search(FALLBACK, 'nc', nc, signal);
  assert.equal(result.missing, 1);
  assert.equal(result.matrix, false);
  assert.equal(result.items.length, 0);
  assert.match(referenceFor(nc, result)!.message, /sin geometría/);
});

test('Un fallo en el grupo se recupera consultando cada departamento afectado por separado', async t => {
  const calls = mockParcelSources(t, codes => {
    if (codes.length > 1 && codes.includes('15')) return new Response(null, { status: 503 });
    return page(codes.includes('15') ? [record('15', nc)] : []);
  });
  const result = await search(FALLBACK, 'nc', nc, signal);
  const group = calls.find(c => sourceNames(c).length > 1 && sourceNames(c).includes(sourceName('15')))!;
  assert.deepEqual(calls.filter(c => sourceNames(c).length === 1).flatMap(sourceNames).sort(), sourceNames(group).sort());
  assert.deepEqual(result.failed, []);
  assert.equal(result.items[0].feature.get('NOMENCLATU'), nc);
  assert.equal(referenceFor(nc, result), undefined);
});

test('Con un WFS caído se ubica la NC posicional y se omiten las otras unidades de la matriz', async t => {
  mockParcelSources(t, codes => {
    if (codes.includes('06')) return new Response(null, { status: 503 });
    return page(codes.includes('15') ? [record('15', otherUnit)] : []);
  });
  const result = await search(FALLBACK, 'nc', nc, signal);
  assert.deepEqual(result.failed, ['Luján de Cuyo']);
  const ref = referenceFor(nc, result);
  assert.ok(ref);
  assert.deepEqual(ref.failed, ['Luján de Cuyo']);
  assert.match(ref.message, /Faltó verificar Luján de Cuyo/);
  assert.ok(Math.abs(ref.point[0] + 69.18105573) < 1e-7);
  assert.ok(Math.abs(ref.point[1] + 33.63391509) < 1e-7);
  assert.deepEqual(ref.alternatives, []);
  assert.equal(result.total, undefined);
  assert.equal(result.matrix, false);
  assert.equal(result.items.length, 0);
});

test('Con los 18 WFS inaccesibles se ubican la NC y su matriz, pero no se inventa una posición para una NC tradicional', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('offline'); });
  const result = await search(FALLBACK, 'nc', nc, signal);
  const ref = referenceFor(nc, result);
  assert.equal(ref?.failed.length, 18);
  assert.match(ref!.message, /ningún WFS/);
  assert.doesNotMatch(ref!.message, /no se encontró/i);
  const direct = await search(FALLBACK, 'nc', matrix, signal);
  assert.deepEqual(referenceFor(matrix, direct)?.point, ref!.point);
  assert.equal(referenceFor('041602002200000600005', result), undefined);
});

test('Una consulta incompleta permite abrir las coincidencias verificadas sin elegir una unidad por defecto', async t => {
  mockParcelSources(t, codes => {
    if (codes.includes('06') || codes.includes('01')) return new Response(null, { status: 503 });
    return page(codes.includes('15') ? [record('15', otherUnit), record('15', nc)] : []);
  });
  const unit = referenceFor(nc, await search(FALLBACK, 'nc', nc, signal));
  assert.match(unit!.message, /2 de 18/);
  assert.deepEqual(unit!.alternatives.map(h => h.feature.get('NOMENCLATU')), [nc]);
  const direct = referenceFor(matrix, await search(FALLBACK, 'nc', matrix, signal));
  assert.equal(direct!.alternatives.length, 2);
  assert.deepEqual(direct!.point, unit!.point);
});

test('Un recuento incompleto nunca confirma la ausencia de una parcela', async t => {
  mockParcelSources(t, codes => codes.includes('15') ? page([], 1) : page([]));
  const result = await search(FALLBACK, 'nc', nc, signal);
  assert.deepEqual(result.failed, ['Tunuyán']);
  assert.match(referenceFor(nc, result)!.message, /Faltó verificar Tunuyán/);
  assert.equal(result.total, undefined);
});

test('La cancelación en curso descarta las respuestas y evita lanzar reintentos', async t => {
  const controller = new AbortController();
  const calls = mockParcelSources(t, () => new Response(null, { status: 503 }));
  const pending = search(FALLBACK, 'nc', nc, controller.signal);
  assert.ok(calls.length > 0);
  const started = calls.length;
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(calls.length, started);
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
  await assert.rejects(search(FALLBACK, 'nc', nc, AbortSignal.abort()), { name: 'AbortError' });
  await assert.rejects(search(FALLBACK, 'plano', "01-123' OR 1=1", signal));
  await assert.rejects(search(FALLBACK, 'padron', '68-001234', AbortSignal.abort()), { name: 'AbortError' });
  await assert.rejects(query(parcels[0], [1, 2, 3, NaN], signal));
  assert.equal(calls.length, 0);
});

test('El visor omite valores fiscales, uso y superficies de origen incluso si el WFS ignora propertyName', async t => {
  const { columns, csv, aggregate } = await import('../src/attributeData');
  const { matches } = await import('../src/matches');
  const { default: GeoJSON } = await import('ol/format/GeoJSON.js');
  const { metricsFor } = await import('../src/parcelPublic');
  const raw = {
    ...record('01', '010000000000000000001'), properties: { ...feature.properties, CODIGO_USO: 23, DESCRIPCIO: 'ejemplo oculto',
      Uso_inmueb: 'ejemplo oculto', USO: 'ejemplo oculto', VUT: 1212, AVALUO_TER: 2222, AVALUO_MEJ: 3434,
      AVALUO_TOT: 5656, SUPERFICIE: 0, SUPERFIC_1: 1006, SUPERFIC_2: 1006, SUPERFIC_3: 614,
      SUP_CART_M2: 987654321, ZONA: 'Urbana', NOMENCLATU: '010000000000000000001' },
    geometry: { type: 'Polygon', coordinates: [[[-68.85, -32.89], [-68.85, -32.8902],
      [-68.8498, -32.8902], [-68.8498, -32.89], [-68.85, -32.89]]] },
  };
  const calls = mockParcelSources(t, codes => page(codes.includes('01') ? [raw] : []));
  const selected = await search(FALLBACK, 'nc', raw.properties.NOMENCLATU, signal);
  assert.deepEqual(calls.flatMap(sourceNames).sort(), parcels.map(l => l.typeName).sort());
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
  calls.forEach(checkPublicFields);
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
