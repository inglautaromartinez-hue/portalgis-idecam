import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ancestor, findImage, looksUnavailable } from '../src/imagery';

function sample(color: (i: number) => [number, number, number, number]) {
  const pixels = new Uint8ClampedArray(32 * 32 * 4);
  for (let i = 0; i < 32 * 32; i++) pixels.set(color(i), i * 4);
  return pixels;
}

test('Rechaza el aviso gris de Esri aunque llegue como JPEG válido, y los fondos transparentes', () => {
  const placeholder = sample(i => {
    // Fondo #ccc, pequeñas variaciones de compresión y letras claras.
    const gray = i % 29 === 0 ? 255 : i % 13 === 0 ? 203 : 204;
    return [gray, gray, gray, 255];
  });
  assert.equal(looksUnavailable(placeholder), true);
  assert.equal(looksUnavailable(new Uint8ClampedArray(32 * 32 * 4)), true);
});

test('Conserva paisajes, nieve y fotos oscuras de poco contraste', () => {
  const landscape = sample(i => [70 + (i % 95), 83 + (i % 122), 49 + (i % 71), 255]);
  const snow = sample(i => [237 + (i % 16), 239 + (i % 16), 248 + (i % 8), 255]);
  const dark = sample(i => [7 + (i % 6), 12 + (i % 4), 14 + (i % 5), 255]);
  for (const image of [landscape, snow, dark]) assert.equal(looksUnavailable(image), false);
});

test('Los recortes cubren exactamente cada cuadrante XYZ, incluidos los bordes del mundo', () => {
  for (let levels = 1; levels <= 4; levels++) {
    const count = 2 ** levels;
    const size = 256 / count;
    for (let x = 0; x < count; x++)
      for (let y = 0; y < count; y++) {
        assert.deepEqual(ancestor(levels, x, y, levels), {
          z: 0, x: 0, y: 0, sx: x * size, sy: y * size, size,
        });
      }
  }
});

test('Tunuyán a nivel 18 usa el cuadrante superior derecho de la foto de nivel 17', async () => {
  const calls: number[][] = [];
  const result = await findImage(18, 80695, 157104, async (z, x, y) => {
    calls.push([z, x, y]);
    return z === 17 ? 'foto' : null;
  }, new AbortController().signal);
  assert.deepEqual(calls, [[18, 80695, 157104], [17, 40347, 78552]]);
  assert.deepEqual(result, {
    image: 'foto',
    crop: { z: 17, x: 40347, y: 78552, sx: 128, sy: 0, size: 128 },
  });
});

test('Tunuyán a nivel 19 recupera la misma zona tras un error de red y una tesela vacía', async () => {
  const calls: number[][] = [];
  const result = await findImage(19, 161391, 314209, async (z, x, y) => {
    calls.push([z, x, y]);
    if (z === 19) throw new TypeError('Failed to fetch');
    return z === 18 ? null : 'foto';
  }, new AbortController().signal);
  assert.deepEqual(calls, [[19, 161391, 314209], [18, 80695, 157104], [17, 40347, 78552]]);
  assert.deepEqual(result, {
    image: 'foto',
    crop: { z: 17, x: 40347, y: 78552, sx: 192, sy: 64, size: 64 },
  });
});

test('Donde hay detalle nativo se conserva la imagen completa sin pedidos adicionales', async () => {
  let calls = 0;
  const result = await findImage(18, 80938, 156456, async () => {
    calls++;
    return 'Capital';
  }, new AbortController().signal);
  assert.equal(calls, 1);
  assert.deepEqual(result, {
    image: 'Capital',
    crop: { z: 18, x: 80938, y: 156456, sx: 0, sy: 0, size: 256 },
  });
});

test('Sin cobertura se detiene al cuarto antecesor o en el nivel cero', async () => {
  for (const levels of [[19, 18, 17, 16, 15], [2, 1, 0], [0]]) {
    const calls: number[] = [];
    const result = await findImage(levels[0], 0, 0, async z => {
      calls.push(z);
      return null;
    }, new AbortController().signal);
    assert.equal(result, null);
    assert.deepEqual(calls, levels);
  }
});

test('Cancelar antes o durante la carga descarta respuestas tardías y evita nuevos pedidos', async () => {
  for (const when of ['antes', 'durante', 'respuesta tardía']) {
    const controller = new AbortController();
    let calls = 0;
    if (when === 'antes') controller.abort();
    const lookup = findImage(18, 80695, 157104, async () => {
      calls++;
      controller.abort();
      return when === 'respuesta tardía' ? 'foto' : null;
    }, controller.signal);
    await assert.rejects(lookup, { name: 'AbortError' });
    assert.equal(calls, when === 'antes' ? 0 : 1);
  }
});
