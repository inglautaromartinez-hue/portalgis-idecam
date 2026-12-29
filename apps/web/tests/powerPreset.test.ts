import test from 'node:test';
import assert from 'node:assert/strict';
import { lineString, polygon } from '@turf/helpers';
import { PARCELS, readLink } from '../src/portalConfig';
import { NETWORKS, powerLayers } from '../src/power/config';
import { writePreset, writeWorkspace } from '../src/power/session';
import { compute } from '../src/power/compute';
import { studyExport, studyTitle } from '../src/power/exports';

const nc = '052513547653987000009';

test('Redes · el enlace directo activa las cuatro redes y conserva la NC con cero inicial', () => {
  const direct = readLink('#tema=redes&nc=' + nc + '&mt=toString');
  assert.equal(direct.power, true);
  assert.equal(direct.selected, nc);
  assert.equal(direct.hasMap, false);
  assert.equal(direct.scenario, 'unknown');
  assert.equal(powerLayers.length, 4);
  assert.deepEqual(direct.ids, [PARCELS, ...powerLayers]);
  assert.deepEqual(readLink('#mt=compact').ids, [PARCELS]);
  assert.equal(readLink('#mt=compact').scenario, 'unknown');
});

test('Redes · compartir mantiene encuadre, escenario y visibilidad explícita', () => {
  const params = new URLSearchParams({ nc, map: '-68.855,-32.904,18', base: 'light' });
  writePreset(params, true, 'compact');
  for (const id of [PARCELS, powerLayers[1], powerLayers[1]]) params.append('layers', id);
  const shared = readLink('#' + params);
  assert.equal(shared.power, true);
  assert.equal(shared.scenario, 'compact');
  assert.equal(shared.selected, nc);
  assert.deepEqual(shared.ids, [PARCELS, powerLayers[1]]);
  assert.equal(shared.hasMap, true);
  assert.deepEqual(shared.center, [-68.855, -32.904]);
  assert.equal(shared.zoom, 18);
  assert.equal(shared.base, 'light');
  params.set('layers', PARCELS);
  assert.deepEqual(readLink('#' + params).ids, [PARCELS]);
  params.set('layers', '');
  assert.deepEqual(readLink('#' + params).ids, []);
  writePreset(params, false, 'compact');
  assert.equal(params.has('tema') || params.has('mt'), false);
  assert.equal(params.get('nc'), nc);
});

const hidden = { CUIT_TITUL: 'privado', VUT: 'privado', SUPERFICIE: 'privado', USO: 'privado' };
const parcel = polygon([[[-68.851,-32.901],[-68.849,-32.901],[-68.849,-32.899],[-68.851,-32.899],[-68.851,-32.901]]], hidden);
const line = lineString([[-68.85,-32.902],[-68.85,-32.898]], { ...hidden, sourceId: '=1+1', voltageRaw: '13,2' });
function incomplete(crosses: boolean) {
  return compute(parcel, {
    complete: false, queriedAt: '2026-12-29T12:00:00Z',
    sources: NETWORKS.map(({ id }) => ({
      id, complete: id !== 'alta', features: id === 'edemsa' && crosses ? [line] : [],
    })),
  }, 'compact');
}

test('Redes · las descargas parciales advierten la fuente faltante y excluyen atributos privados', () => {
  const result = incomplete(true);
  assert.equal(studyTitle(result), 'Cruce estimado parcial');
  const csv = studyExport('csv', nc, parcel, result);
  const geo = studyExport('geojson', nc, parcel, result);
  for (const text of [csv, geo]) {
    assert.doesNotMatch(text, /privado|CUIT_TITUL|VUT|SUPERFICIE|USO/);
    assert.match(text, /Consulta incompleta.*Alta tensión/);
    assert.match(text, /No acreditan una servidumbre/);
  }
  assert.ok(csv.includes('"' + nc + '","REFERENCE_INTERSECTION","false","Compacta"'));
  assert.ok(csv.includes('"\'=1+1"'));
  const { features } = JSON.parse(geo);
  assert.deepEqual(features.map((f: GeoJSON.Feature) => f.properties?.tipo), ['parcela', 'cruce_minimo', 'cruce_maximo', 'tramo']);
  for (const { properties } of features) {
    assert.equal(properties.nc, nc);
    assert.equal(properties.completo, false);
    assert.equal(properties.union_max_m2, result.areaMax);
  }
});

test('Redes · una consulta parcial vacía nunca se exporta como ausencia de cruce', () => {
  const result = incomplete(false);
  assert.equal(studyTitle(result), 'Resultado indeterminado');
  const csv = studyExport('csv', nc, parcel, result);
  assert.match(csv, /"INDETERMINATE","false"/);
  const { features } = JSON.parse(studyExport('geojson', nc, parcel, result));
  assert.equal(features.length, 1);
  assert.equal(features[0].properties.estado, 'INDETERMINATE');
  assert.equal(features[0].properties.union_min_m2, null);
  assert.equal(features[0].properties.union_max_m2, null);
});

test('Redes · restaurar el mapa descarta el escenario y las capas temáticas, incluso sin capas visibles', () => {
  const params = new URLSearchParams('tema=redes&mt=open&label=PADRON&layers=vieja&deps=12');
  writeWorkspace(params, true, 'unknown', [PARCELS, ...powerLayers], []);
  assert.equal(params.toString(), 'tema=redes');
  writeWorkspace(params, false, 'compact', [], ['05'], 'NRO_PLANO');
  const restored = readLink('#' + params);
  assert.equal(restored.power, false);
  assert.equal(restored.scenario, 'unknown');
  assert.deepEqual(restored.ids, []);
  assert.deepEqual(restored.departments, ['05']);
  assert.equal(restored.label, 'NRO_PLANO');
});
