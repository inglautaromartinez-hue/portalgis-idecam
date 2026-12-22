import { test } from 'node:test';
import assert from 'node:assert/strict';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import { fromLonLat } from 'ol/proj.js';
import { ViewCache, loadFrame } from '../src/viewport';
import { FALLBACK } from '../src/wfs';
import { readLink } from '../src/portalConfig';
const center = fromLonLat([-68.846, -32.889]);
const [x, y] = center;
const view = { extent: [x - 100, y - 100, x + 100, y + 100], zoom: 17 };
const defs = FALLBACK.filter((l) => l.parcel);
const page = () => ({
  features: [new Feature(new Point(center))],
  partial: false,
  missing: 0,
  received: 1,
  total: 1,
});
test('Only the relevant department is requested in Capital; returning to a cached view makes no request', async () => {
  const cache = new ViewCache();
  const log: string[] = [];
  const signal = new AbortController().signal;
  const run = () =>
    loadFrame(
      defs,
      view,
      cache,
      {},
      signal,
      () => {},
      async (l) => {
        log.push(l.parcel!);
        return page();
      },
      async () => ['01'],
    );
  await run();
  await run();
  assert.deepEqual(log, ['01']);
});
test('A late response does not overwrite a newer view', async () => {
  const c = new AbortController();
  let calls = 0;
  await loadFrame(
    [defs[0]],
    view,
    new ViewCache(),
    {},
    c.signal,
    () => calls++,
    async () => {
      c.abort();
      return page();
    },
  );
  assert.equal(calls, 1);
});
test('Page cap and overview zoom prevent unlimited WFS traffic', async () => {
  let calls = 0;
  let incomplete = false;
  const run = (zoom: number) =>
    loadFrame(
      [defs[0]],
      { ...view, zoom },
      new ViewCache(),
      {},
      new AbortController().signal,
      (r) => {
        incomplete = r[defs[0].id].partial;
      },
      async () => {
        calls++;
        return { ...page(), partial: true };
      },
    );
  await run(8);
  assert.equal(calls, 0);
  await run(17);
  assert.equal(calls, 3);
  assert.equal(incomplete, true);
});
test('Partial and slim responses cannot poison detailed cache', async () => {
  const cache = new ViewCache();
  let calls = 0;
  for (const zoom of [15, 17, 17]) {
    await loadFrame(
      [defs[0]],
      { ...view, zoom },
      cache,
      {},
      new AbortController().signal,
      () => {},
      async () => {
        calls++;
        return page();
      },
    );
  }
  assert.equal(calls, 2);
});
test('Shared maps accept only known bases, numeric NC and valid coordinates', () => {
  const config = readLink(
    '#map=-68.9,-32.2,16&base=light&nc=041602002200000600005&layers=parcelas&layers=geonode%3Adistritos',
  );
  assert.equal(config.selected, '041602002200000600005');
  assert.equal(config.base, 'light');
  assert.equal(config.ids.length, 2);
  const invalid = readLink('#map=NaN,91,55&base=__proto__&nc=abc');
  assert.equal(invalid.selected, '');
  assert.equal(invalid.base, 'satellite');
});
