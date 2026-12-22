import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import TileState from 'ol/TileState.js';
import { baseTiles } from '../src/baseTiles';
import { BASES } from '../src/portalConfig';

type Raster = { value: string; width: number; height: number; close: () => void };

// Drive OpenLayers' loader all the way to the returned image. Canvas and the
// provider are simulated so the suite never requires internet or live imagery.
function setup(t: TestContext, reply: (path: string) => Response) {
  const calls: string[] = [];
  const drawn: unknown[][] = [];
  function canvas() {
    let current: Raster;
    const context = {
      clearRect() {},
      drawImage(image: Raster, ...args: number[]) {
        current = image;
        if (args.length === 8) drawn.push([image.value, ...args]);
      },
      getImageData() {
        const data = new Uint8ClampedArray(32 * 32 * 4).fill(current.value === 'grey' ? 204 : 58);
        for (let i = 3; i < data.length; i += 4) data[i] = 255;
        return { data };
      },
    };
    return { getContext: () => context };
  }
  const globals = {
    document: { createElement: canvas },
    createImageBitmap: async (blob: Blob) => ({ value: await blob.text(), width: 256, height: 256, close() {} }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = url.split('/MapServer/')[1];
    calls.push(path);
    return reply(path);
  });
  const tiles = baseTiles(BASES.satellite);
  t.after(tiles.dispose);
  async function load(z: number, x: number, y: number) {
    const tile = tiles.source.getTile(z, x, y, 1, tiles.source.getProjection()!);
    await new Promise<void>((resolve, reject) => {
      tile.addEventListener('change', () => {
        if (tile.getState() === TileState.LOADED) resolve();
        if (tile.getState() === TileState.ERROR) reject(new Error('No se pudo cargar la tesela'));
      });
      tile.load();
    });
    return tile.getData();
  }
  return { calls, drawn, tiles, load };
}

test('Con índice caído y mosaico gris HTTP 200, dos hermanos recuperan la misma imagen una sola vez', async t => {
  const { calls, drawn, tiles, load } = setup(t, path => path.startsWith('tilemap/')
    ? new Response(null, { status: 503 }) : new Response(path.startsWith('tile/18/') ? 'grey' : 'foto'));
  await Promise.all([load(18, 80695, 157104), load(18, 80694, 157104)]);
  assert.equal(calls.filter(p => p.startsWith('tilemap/')).length, 1);
  assert.equal(calls.filter(p => p === 'tile/17/78552/40347?blankTile=false').length, 1);
  assert.deepEqual(drawn.sort((a,b) => Number(a[1]) - Number(b[1])), [
    ['foto', 0, 0, 128, 128, 0, 0, 256, 256],
    ['foto', 128, 0, 128, 128, 0, 0, 256, 256],
  ]);
  assert.equal(tiles.hasGaps(), false);
  assert.equal(tiles.wasEnlarged(), true);
});

test('El índice evita pedir la imagen inexistente y respeta la cobertura nativa de la celda contigua', async t => {
  const data = new Array(1024).fill(1);
  data[(157104 - 157088) * 32 + 80695 - 80672] = 0;
  const { calls, load } = setup(t, path => path.startsWith('tilemap/')
    ? Response.json({ valid: true, location: { top: 157088, left: 80672, width: 32, height: 32 }, data })
    : new Response('foto'));
  await load(18, 80695, 157104);
  await load(18, 80694, 157104);
  assert.deepEqual(calls, ['tilemap/18/157088/80672/32/32', 'tile/17/78552/40347?blankTile=false',
    'tile/18/157104/80694?blankTile=false']);
});

test('Un corte total deja visible el respaldo técnico sin dibujar errores del proveedor', async t => {
  const { calls, drawn, load, tiles } = setup(t, () => { throw new TypeError('offline'); });
  await load(18, 80695, 157104);
  assert.equal(calls.filter(s => s.startsWith('tile/')).length, 5);
  assert.equal(drawn.length, 0);
  assert.equal(tiles.hasGaps(), true);
  assert.equal(tiles.wasEnlarged(), false);
});
