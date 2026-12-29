import type { FeatureCollection, LineString, MultiLineString } from 'geojson';
import type { Networks, Parcel } from './compute';
import { NETWORKS, WFS_URL } from './config';

type Box = [number, number, number, number];
type Source = (typeof NETWORKS)[number];
type Page = FeatureCollection<LineString | MultiLineString> & {
  numberMatched: number;
  numberReturned: number;
  totalFeatures?: number;
  next?: string;
  links?: { rel: string }[];
  crs?: { properties: { name: string } } | null;
};
const acceptedCRS = new Set(['EPSG:4326', 'urn:ogc:def:crs:EPSG::4326', 'CRS:84', 'urn:ogc:def:crs:OGC:1.3:CRS84']);
const maxBytes = 2_500_000;
const maxFeatures = 400;

// Use the exact geometry, never a viewport, positional NC or cached bbox.
// This is also the clip extent used by the analysis worker.
export function searchBox(parcel: Parcel): Box {
  const geometry = parcel?.geometry;
  const invalid = new Error('La geometría de la parcela no permite consultar las redes.');
  if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) throw invalid;
  const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  if (!parts.length || parts.some(p => !p.length)) throw invalid;
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity, count = 0;
  for (const part of parts) {
    for (const ring of part) {
      if (ring.length < 4 || ring[0][0] !== ring.at(-1)![0] || ring[0][1] !== ring.at(-1)![1]) throw invalid;
      for (const [x, y] of ring) {
        if (++count > 100_000 || !Number.isFinite(x) || !Number.isFinite(y)) throw invalid;
        west = Math.min(west, x);
        east = Math.max(east, x);
        south = Math.min(south, y);
        north = Math.max(north, y);
      }
    }
  }
  if (west >= east || south >= north || west < -71.5 || east > -66 || south < -37.6 || north > -31.5) throw invalid;
  const dy = 200 / 110000;
  const dx = 200 / (110000 * Math.cos((south + north) / 2 * Math.PI / 180));
  const width = east - west + 2 * dx, height = north - south + 2 * dy;
  if (width > 1 || height > 1 || width * height > 0.15)
    throw new Error('La parcela excede el área máxima de consulta de redes.');
  return [west - dx, south - dy, east + dx, north + dy];
}

// Bound decompressed bytes even for gzip or missing Content-Length.
async function readPage(response: Response): Promise<Page> {
  if (!response.ok || !response.body || Number(response.headers.get('Content-Length')) > maxBytes) {
    await response.body?.cancel();
    throw new Error('WFS de redes no disponible.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error('Respuesta WFS demasiado grande.');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return JSON.parse(text + decoder.decode());
}

function parseSource(data: Page, source: Source, box: Box) {
  const features = data?.features;
  if (data?.type !== 'FeatureCollection' || !Array.isArray(features) || features.length > maxFeatures ||
      data.numberMatched !== features.length || data.numberReturned !== features.length ||
      (data.totalFeatures !== undefined && data.totalFeatures !== features.length) ||
      data.next || data.links?.some(link => link.rel === 'next') ||
      (features.length && !acceptedCRS.has(data.crs?.properties?.name ?? '')))
    throw new Error('Respuesta de redes incompleta.');
  let vertices = 0;
  const invalid = new Error('Tramo de red inválido.');
  return features.map(f => {
    const g = f?.geometry;
    if (f?.type !== 'Feature' || !g || (g.type !== 'LineString' && g.type !== 'MultiLineString')) throw invalid;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
    if (!Array.isArray(lines) || !lines.length) throw invalid;
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (const line of lines) {
      if (!Array.isArray(line) || line.length < 2) throw invalid;
      for (const point of line) {
        if (++vertices > 50_000 || !Array.isArray(point) || point.length < 2 || !point.every(Number.isFinite)) throw invalid;
        const [x, y] = point;
        if (Math.abs(x) > 180 || Math.abs(y) > 90) throw invalid;
        west = Math.min(west, x);
        east = Math.max(east, x);
        south = Math.min(south, y);
        north = Math.max(north, y);
      }
    }
    // Swapped axes can still be valid decimal degrees, but miss the query.
    if (west > box[2] || east < box[0] || south > box[3] || north < box[1]) throw invalid;
    const p = f.properties ?? {};
    return {
      type: 'Feature' as const,
      geometry: { type: g.type, coordinates: g.coordinates } as LineString | MultiLineString,
      properties: {
        source: source.id,
        sourceId: String(f.id ?? p.id_origen ?? '').slice(0, 180),
        voltageRaw: String(p[source.voltage] ?? '').slice(0, 64),
        operator: String(p[source.owner] ?? source.label).slice(0, 180),
        name: String(p.NOMBRE ?? '').slice(0, 180),
        construction: 'UNKNOWN',
      },
    };
  });
}

export async function fetchPower(parcel: Parcel, signal: AbortSignal): Promise<Networks> {
  signal.throwIfAborted();
  const box = searchBox(parcel);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  // Always query all four sources regardless of which overlays are visible.
  // Missing data must never silently mean zero intersections.
  const sources = await Promise.all(NETWORKS.map(async source => {
    const query = new URLSearchParams({
      service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: source.layer,
      outputFormat: 'application/json', srsName: 'EPSG:4326', count: String(maxFeatures),
      bbox: box.join(',') + ',EPSG:4326', propertyName: source.fields,
    });
    try {
      const response = await fetch(WFS_URL + '?' + query, {
        signal: deadline, credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/json' },
      });
      const page = await readPage(response);
      deadline.throwIfAborted();
      return { id: source.id, complete: true, features: parseSource(page, source, box) };
    } catch {
      signal.throwIfAborted();
      return { id: source.id, complete: false, features: [] };
    }
  }));
  signal.throwIfAborted();
  return { sources, complete: sources.every(s => s.complete), queriedAt: new Date().toISOString() };
}
