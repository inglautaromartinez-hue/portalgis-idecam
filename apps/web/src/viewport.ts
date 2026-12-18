import type Feature from 'ol/Feature';
import { containsExtent, intersects } from 'ol/extent.js';
import { transformExtent } from 'ol/proj.js';
import { departmentsInView, query, type LayerDef } from './wfs';
import { MIN_PARCEL_ZOOM } from './portalConfig';

export type Batch = { features: Feature[]; partial: boolean; error?: string; loading?: boolean; zoom?: number };
export type Frame = { extent: number[]; zoom: number };
export type Results = Record<string, Batch>;
type CacheEntry = { extent: number[]; batch: Batch; expires: number; cost: number };
const empty = (): Batch => ({ features: [], partial: false });
const maxCost = 180000;

// Bound the cache by vertices, not just the number of requests. Geometry complexity varies widely.
export class ViewCache {
  private entries = new Map<string, CacheEntry>();
  private cost = 0;
  private route?: { extent: number[]; codes: string[]; expires: number };
  async resolve(extent: number[], signal: AbortSignal, lookup: typeof departmentsInView) {
    if (this.route && this.route.expires > Date.now() && containsExtent(this.route.extent, extent))
      return this.route.codes;
    const area = expand(extent, 0.25);
    const codes = await lookup(transformExtent(area, 'EPSG:3857', 'EPSG:4326'), signal);
    if (!signal.aborted && codes.length) this.route = { extent: area, codes, expires: Date.now() + 120000 };
    return codes;
  }
  find(layer: LayerDef, extent: number[]) {
    for (const [key, item] of this.entries) {
      if (item.expires < Date.now()) {
        this.remove(key, item);
        continue;
      }
      if (key.startsWith(layer.id + '|') && containsExtent(item.extent, extent)) {
        this.remove(key, item);
        this.entries.set(key, item);
        this.cost += item.cost;
        return item.batch;
      }
    }
  }
  put(layer: LayerDef, extent: number[], batch: Batch) {
    if (batch.error || batch.partial || batch.loading) return;
    const cost = batch.features.reduce((n, f) => {
      const geom = f.getGeometry();
      return (
        n +
        16 +
        (geom && 'getFlatCoordinates' in geom
          ? ((geom as import('ol/geom/SimpleGeometry').default).getFlatCoordinates()?.length ?? 0)
          : 10)
      );
    }, 0);
    if (cost > maxCost) return;
    const key = layer.id + '|' + extent.join(',');
    const old = this.entries.get(key);
    if (old) this.remove(key, old);
    this.entries.set(key, { extent, batch, cost, expires: Date.now() + 120000 });
    this.cost += cost;
    for (const [k, e] of this.entries) {
      if (this.entries.size <= 70 && this.cost <= maxCost) break;
      this.remove(k, e);
    }
  }
  clear() {
    this.route = undefined;
    this.entries.clear();
    this.cost = 0;
  }
  private remove(k: string, e: CacheEntry) {
    this.entries.delete(k);
    this.cost -= e.cost;
  }
}

export function visible(batch: Batch, extent: number[]): Batch {
  return { ...batch, features: batch.features.filter((f) => f.getGeometry()?.intersectsExtent(extent)) };
}
export function expand([x, y, X, Y]: number[], ratio: number) {
  const dx = (X - x) * ratio,
    dy = (Y - y) * ratio;
  return [x - dx, y - dy, X + dx, Y + dy];
}

// Keep the last rendered data in place while panning. A superseded view can never publish a response.
export async function loadFrame(
  layers: LayerDef[],
  frame: Frame,
  cache: ViewCache,
  previous: Results,
  signal: AbortSignal,
  publish: (r: Results) => void,
  fetchPage = query,
  lookup = departmentsInView,
) {
  const next: Results = {};
  const tasks: LayerDef[] = [];
  const { extent, zoom } = frame;
  const geographic = transformExtent(extent, 'EPSG:3857', 'EPSG:4326');
  const padded = expand(extent, zoom >= 17 ? 0.12 : 0.04);
  const bbox = transformExtent(padded, 'EPSG:3857', 'EPSG:4326');
  for (const layer of layers) {
    const minZoom = layer.parcel ? MIN_PARCEL_ZOOM : (layer.minZoom ?? 5);
    if (layer.bbox && !intersects(layer.bbox, geographic)) {
      next[layer.id] = empty();
      continue;
    }
    if (zoom < minZoom) {
      next[layer.id] = { ...empty(), zoom: minZoom };
      continue;
    }
    const stored = cache.find(layer, extent);
    if (stored) {
      next[layer.id] = visible(stored, extent);
      continue;
    }
    next[layer.id] = {
      ...visible(previous[layer.id] ?? empty(), extent),
      zoom: undefined,
      loading: true,
      error: undefined,
    };
    tasks.push(layer);
  }
  if (signal.aborted) return;
  publish({ ...next });
  // Prioritize smaller departmental boxes; cap concurrency including continuation requests.
  const size = (l: LayerDef) => (l.bbox ? (l.bbox[2] - l.bbox[0]) * (l.bbox[3] - l.bbox[1]) : Infinity);
  tasks.sort((a, b) => Number(!!b.parcel) - Number(!!a.parcel) || size(a) - size(b));
  const routing = tasks.filter((l) => l.parcel).length > 1 ? cache.resolve(padded, signal, lookup) : null;
  // Start the most likely layer immediately while GeoServer checks administrative boundaries.
  const priority = layers.some((l) => l.parcel && next[l.id]?.features.length)
    ? undefined
    : tasks.find((l) => l.parcel);
  tasks.sort((a, b) => Number(!!a.parcel && a !== priority) - Number(!!b.parcel && b !== priority));
  async function worker() {
    while (!signal.aborted && tasks.length) {
      const layer = tasks.shift()!;
      const id = layer.id;
      if (routing && layer.parcel && layer !== priority) {
        const codes = await routing;
        if (signal.aborted) return;
        if (codes.length && !codes.includes(layer.parcel)) {
          next[id] = empty();
          publish({ ...next });
          continue;
        }
      }
      const all: Feature[] = [];
      const seen = new Set<string | number>();
      try {
        const limit = layer.parcel ? 1600 : 900;
        const pages = layer.parcel && zoom >= 16 ? 3 : 1;
        let offset = 0;
        let omitted = false;
        for (let i = 0; i < pages; i++) {
          const page = await fetchPage(layer, bbox, signal, { limit, offset, slim: !!layer.parcel && zoom < 16 });
          if (signal.aborted) return;
          const before = all.length;
          for (const f of page.features) {
            const fid = f.getId();
            if (fid != null && seen.has(fid)) continue;
            if (fid != null) seen.add(fid);
            all.push(f);
          }
          omitted ||= !!page.missing;
          offset += page.received;
          const more = page.partial && i + 1 < pages && !!page.received && all.length > before;
          const batch = { features: all.slice(), partial: page.partial || omitted, loading: more };
          next[id] = visible(batch, extent);
          if (!more && !(layer.parcel && zoom < 16)) cache.put(layer, padded, batch);
          publish({ ...next });
          if (!more) break;
        }
      } catch (err) {
        if (signal.aborted) return;
        next[id] = visible(
          { features: all, partial: true, error: err instanceof Error ? err.message : 'Error WFS' },
          extent,
        );
        publish({ ...next });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, worker));
}
