import { test } from 'node:test';
import assert from 'node:assert/strict';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import { FALLBACK, query, search } from '../src/wfs';
import { parcelFields } from '../src/parcelPublic';
import { publicGeoJSON, isTaxIdField } from '../src/publicData';
import { readLocal, serialize } from '../src/sketchGeo';
import { columns, csv } from '../src/attributeData';
import { reportFields } from '../src/reportFieldProfiles';
import { matches } from '../src/matches';

const hidden = ['CUIT_TITUL', 'CuitTitular', 'CUIT', 'C.U.I.T. del titular', 'titular_cuit', 'NroCUIT', 'CUIL_CUIT'];
const privateValue = 'TEST-TAX-ID';
const attributes = { PADRON: '01-001234', CIRCUITO: 'A', ...Object.fromEntries(hidden.map(key => [key, privateValue])) };
const sample = {
  type: 'Feature', id: 'test.1', properties: {...attributes, datos:[{CUIT_TITUL:privateValue, ok:true}]},
  geometry: {type:'Point', coordinates:[-68.85, -32.9]},
};

test('Ningún parcelario solicita el CUIT en detalle ni a escala general', () => {
  for (const field of hidden) assert.equal(isTaxIdField(field),true,field);
  assert.equal(isTaxIdField('CIRCUITO'),false);
  for (const layer of FALLBACK.filter(l => l.parcel)) {
    for (const slim of [false,true]) {
      const fields = parcelFields(layer,slim)!;
      assert.ok(fields.includes('NOMENCLATU'));
      assert.ok(!fields.some(isTaxIdField));
    }
  }
});

test('La búsqueda, el CSV y las capas adicionales descartan CUIT aunque el servidor lo envíe', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({type:'FeatureCollection',features:[sample]}));
  const signal = new AbortController().signal;
  const lookup = await search(FALLBACK,'padron','01-001234',signal);
  const extra = await query(FALLBACK.find(l => l.id.endsWith('DEPARTAMENTOS_4326'))!,null,signal);
  for (const feature of [lookup.items[0].feature,extra.features[0]]) {
    assert.deepEqual(feature.get('datos'),[{ok:true}]);
    assert.ok(!feature.getKeys().some(isTaxIdField));
    const fields = columns([{name:'Prueba',feature}]);
    assert.ok(fields.includes('CIRCUITO'));
    assert.equal(matches(feature,{field:'*',op:'contains',value:privateValue}),false);
    assert.doesNotMatch(csv([fields,fields.map(k=>feature.get(k))]),/\bCUIT|TEST-TAX-ID/i);
    assert.doesNotMatch(publicGeoJSON([feature]),/\bCUIT|TEST-TAX-ID/i);
  }
});

test('Todas las salidas excluyen el identificador aun si se construye un objeto local con esos atributos', () => {
  const feature = new Feature({...attributes,geometry:new Point([1,2])});
  assert.deepEqual(columns([{name:'Prueba',feature}]),['PADRON','CIRCUITO']);
  for (const parcel of [true,false]) {
    for (const mode of ['recommended','all'] as const) {
      const fields = reportFields('Prueba',Object.keys(attributes),mode,parcel);
      assert.ok(!fields.some(isTaxIdField));
      assert.ok(fields.includes('PADRON'));
    }
  }
  assert.doesNotMatch(publicGeoJSON([feature]),/\bCUIT|TEST-TAX-ID/i);
  assert.equal(feature.get('CUIT_TITUL'),privateValue);
  const imported = readLocal(JSON.stringify(sample),[]);
  assert.ok(!imported[0].getKeys().some(isTaxIdField));
  assert.deepEqual(JSON.parse(serialize(imported)).features[0].properties,{PADRON:'01-001234',CIRCUITO:'A',datos:[{ok:true}]});
});
