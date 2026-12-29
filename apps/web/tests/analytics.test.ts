import test from 'node:test';
import assert from 'node:assert/strict';
import { publicView } from '../src/analytics';

const base = 'https://portalgis-idecam.vercel.app/';

test('Analytics envía solo la portada, incluso con una NC, un encuadre y parámetros en el enlace', () => {
  const input = {
    type: 'pageview' as const,
    url: base + 'lote/012345?padron=999999&utm_source=prueba#tema=redes&nc=000000000000000000001&map=-68,-32,16',
    properties: { layer: 'privada' },
  };
  assert.deepEqual(publicView(input), { type: 'pageview', url: base });
  assert.deepEqual(publicView({ type: 'pageview', url: base }), { type: 'pageview', url: base });
});

test('Analytics excluye eventos, vistas previas, localhost y orígenes no válidos', () => {
  assert.equal(publicView({ type: 'event', url: base }), null);
  for (const url of ['https://portalgis-idecam-prueba.vercel.app/', 'http://localhost:3000/', 'invalido']) {
    assert.equal(publicView({ type: 'pageview', url }), null);
  }
});
