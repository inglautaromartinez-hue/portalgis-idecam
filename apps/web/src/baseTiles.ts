import ImageTile from 'ol/source/ImageTile.js';
import type View from 'ol/View.js';
import { BASES } from './portalConfig';
import { findImage, looksUnavailable } from './imagery';

type Config = (typeof BASES)[keyof typeof BASES];
export type BaseQuality = 'native' | 'enlarged' | 'partial' | 'technical';

function remember<T>(entries: Map<string, T>, key: string, value: T, limit: number) {
  if (entries.size >= limit) entries.delete(entries.keys().next().value!);
  entries.set(key, value);
  return value;
}

// The tilemap is an optimization only. If it is absent, slow or malformed,
// check each image normally. One block covers many neighbouring requests.
function coverageIndex(signal: AbortSignal) {
  const cache = new Map<string, Promise<number[] | null>>();
  const server = BASES.satellite.url.split('/tile/')[0];
  async function read(path: string, top: number, left: number) {
    const response = await fetch(server + '/tilemap/' + path, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(4600)]), credentials: 'omit',
    });
    if (!response.ok) return null;
    const { valid, location, data } = await response.json();
    if (!valid || location?.top !== top || location.left !== left || location.width !== 32 ||
        location.height !== 32 || !Array.isArray(data) || data.length !== 1024) return null;
    return data as number[];
  }
  return async (z: number, x: number, y: number) => {
    const left = x - x % 32, top = y - y % 32;
    const path = [z, top, left, 32, 32].join('/');
    const block = await (cache.get(path) ?? remember(cache, path, read(path, top, left).catch(() => null), 32));
    return block?.[(y - top) * 32 + x - left] !== 0;
  };
}

function canvas(size: number) {
  const image = document.createElement('canvas');
  image.width = image.height = size;
  return image;
}

// Shared by the live map and the print compositor. No unchecked tile is ever
// assigned to a visible image. Dispose the source to cancel its pending work.
export function baseTiles(config: Config, transition = 0) {
  const session = new AbortController();
  const coverage = coverageIndex(session.signal);
  const satellite = config === BASES.satellite;
  const sample = canvas(32).getContext('2d', { willReadFrequently: true })!;
  sample.imageSmoothingEnabled = false;
  const cache = new Map<string, Promise<ImageBitmap | null>>();
  const levels = new Map<string, number>();
  const key = (z: number, x: number, y: number) => [z, x, y].join('/');
  let missing = false, enlarged = false;

  async function request(z: number, x: number, y: number) {
    if (satellite && z > 17) {
      // Fetch the two high-zoom coverage blocks in parallel. On slow links
      // warm the shared z17 fallback while waiting, once per parent.
      if (z === 19) void coverage(18, Math.floor(x / 2), Math.floor(y / 2));
      const factor = 2 ** (z - 17);
      const warm = setTimeout(() => {
        if (!session.signal.aborted) void load(17, Math.floor(x / factor), Math.floor(y / factor));
      }, 700);
      const available = await coverage(z, x, y);
      clearTimeout(warm);
      if (!available) return null;
    }
    const url = config.url.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
    const response = await fetch(url + (satellite ? '?blankTile=false' : ''), {
      signal: AbortSignal.any([session.signal, AbortSignal.timeout(12000)]), credentials: 'omit',
    });
    if (!response.ok || response.headers.get('blank-tile') === 'true') return null;
    const image = await createImageBitmap(await response.blob());
    sample.clearRect(0, 0, 32, 32);
    sample.drawImage(image, 0, 0, 32, 32);
    if (image.width !== 256 || image.height !== 256 || looksUnavailable(sample.getImageData(0, 0, 32, 32).data)) {
      image.close();
      return null;
    }
    return image;
  }

  function load(z: number, x: number, y: number): Promise<ImageBitmap | null> {
    const id = key(z, x, y);
    // Siblings share a single in-flight parent image. Do not close an evicted
    // bitmap here, the map renderer can still be using it at its native zoom.
    return cache.get(id) ?? remember(cache, id, request(z, x, y).catch(() => null), 96);
  }

  const source = new ImageTile({
    maxZoom: 19, transition, attributions: config.attribution,
    loader: async (z, x, y, options) => {
      const signal = AbortSignal.any([session.signal, options.signal]);
      const deadline = AbortSignal.timeout(20000);
      const result = await findImage(z, x, y,
        (a, b, c) => deadline.aborted ? Promise.resolve(null) : load(a, b, c), signal);
      remember(levels, key(z, x, y), result?.crop.z ?? -1, 2048);
      if (!result) {
        missing = true;
        // Transparent pixels reveal the built-in grid under the parcel overlay.
        return canvas(256);
      }
      const { image, crop } = result;
      if (crop.z === z) return image;
      enlarged = true;
      const out = canvas(256);
      const context = out.getContext('2d')!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, crop.sx, crop.sy, crop.size, crop.size, 0, 0, 256, 256);
      return out;
    },
  });

  // Account for the current viewport only. A missing tile from a previous
  // pan or zoom must not leave a permanent warning above a valid image.
  function quality(view: View, size: number[]): BaseQuality {
    const grid = source.getTileGrid()!;
    const z = grid.getZForResolution(view.getResolution()!);
    const range = grid.getTileRangeForExtentAndZ(view.calculateExtent(size), z);
    let valid = 0, gaps = 0, scaled = view.getZoom()! > 19;
    for (let x = range.minX; x <= range.maxX; x++) {
      for (let y = range.minY; y <= range.maxY; y++) {
        const level = levels.get(key(z, x, y));
        if (level === undefined) continue;
        if (level < 0) gaps++;
        else {
          valid++;
          if (level < z) scaled = true;
        }
      }
    }
    return gaps ? (valid ? 'partial' : 'technical') : scaled ? 'enlarged' : 'native';
  }
  function dispose() {
    session.abort();
    cache.clear();
    source.dispose();
  }
  return { source, quality, dispose, hasGaps: () => missing, wasEnlarged: () => enlarged };
}
