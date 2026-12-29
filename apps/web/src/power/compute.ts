// IDECAM redes-electricas, método 2026-10-30.1. Los cálculos son geodésicos
// en WGS 84. No alteran los vértices ni las medidas en coordenadas de la ficha.
import { searchBox } from './fetchPower';
import { area } from '@turf/area';
import { bbox } from '@turf/bbox';
import { bboxClip } from '@turf/bbox-clip';
import { booleanIntersects } from '@turf/boolean-intersects';
import { buffer } from '@turf/buffer';
import { featureCollection, lineString } from '@turf/helpers';
import { intersect } from '@turf/intersect';
import { pointToLineDistance } from '@turf/point-to-line-distance';
import { union } from '@turf/union';
import type { BBox, Feature, FeatureCollection, LineString, MultiLineString, MultiPolygon, Polygon } from 'geojson';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';

export type Parcel = Feature<Polygon | MultiPolygon>;
export type Networks = {
  sources: { id: string; complete: boolean; features: Feature[] }[];
  complete: boolean;
  queriedAt: string;
};
export type Medium = 'unknown' | 'bundled' | 'compact' | 'open';
export interface PowerRow {
  source: string;
  sourceId: string;
  name: string;
  operator: string;
  voltageRaw: string;
  voltage: number | null;
  profile: string;
  minHalfWidth: number | null;
  maxHalfWidth: number | null;
  areaMin: number;
  areaMax: number;
  distanceMeters: number;
  intersects: boolean;
  review: boolean;
}
type Line = LineString | MultiLineString;
export interface PowerResult {
  method: string;
  medium: Medium;
  status: 'REFERENCE_INTERSECTION' | 'NO_REFERENCE_INTERSECTION' | 'INDETERMINATE';
  referenceOnly: true;
  documentedCorridors: 0;
  complete: boolean;
  failedSources: string[];
  queriedAt: string;
  bbox: BBox;
  unknownNear: number;
  affected: number;
  parcelArea: number;
  areaMin: number;
  areaMax: number;
  overlapMin: Parcel | null;
  overlapMax: Parcel | null;
  view: { rows: PowerRow[]; lines: FeatureCollection<Line, PowerRow> };
}

const margin = 200;
const meters = { units: 'meters' } as const;
const widths = {
  unknown: [2.25, 4, 'Tipo constructivo sin identificar'],
  open: [4, 4, 'Desnuda / protegida'],
  bundled: [2.25, 2.25, 'Preensamblada'],
  compact: [2.6, 2.65, 'Compacta · discrepancia normativa'],
} as const;
function profile(raw: string, medium: Medium) {
  const match = /^(\d+(?:\.\d+)?)\s*(?:kv)?$/i.exec(raw.trim().replace(',', '.'));
  const n = Number(match?.[1]);
  const voltage = Number.isFinite(n) && n > 0 ? n : null;
  if (voltage === 13.2 || voltage === 33) {
    const [min, max, label] = widths[medium];
    return { voltage, min, max, label };
  }
  if (voltage === 66 || voltage === 132) {
    const half = voltage === 66 ? 11 : 14;
    return { voltage, min: half, max: half, label: `Referencia típica ${voltage} kV` };
  }
  return { voltage, min: null, max: null, label: 'Ancho a verificar' };
}

function boundaries({ geometry: g }: Parcel) {
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) throw Error('PARCEL_INVALID');
  const parts = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let count = 0;
  if (!parts.length || parts.some(p => !p.length)) throw Error('PARCEL_INVALID');
  const edges = parts.flatMap(p => p.map(ring => {
    const end = ring.at(-1)!;
    if (ring.length < 4 || ring[0][0] !== end[0] || ring[0][1] !== end[1]) throw Error('PARCEL_INVALID');
    for (const p of ring)
      if (++count > 100000 || p.length < 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90)
        throw Error('PARCEL_INVALID');
    return lineString(ring);
  }));
  const geometry = new GeoJSONReader(new GeometryFactory()).read(g);
  if (!new IsValidOp(geometry).isValid()) throw Error('PARCEL_INVALID');
  return edges;
}

function distance(parcel: Parcel, line: Line, edges: Feature<LineString>[]) {
  if (booleanIntersects(parcel, line)) return 0;
  let nearest = Infinity;
  const segments = line.type === 'LineString' ? [line] : line.coordinates.map(c => lineString(c).geometry);
  for (const segment of segments) {
    for (const edge of edges) {
      for (const pt of edge.geometry.coordinates)
        nearest = Math.min(nearest, pointToLineDistance(pt, segment, meters));
      for (const pt of segment.coordinates)
        nearest = Math.min(nearest, pointToLineDistance(pt, edge, meters));
    }
  }
  if (!Number.isFinite(nearest)) throw Error('DISTANCE_INVALID');
  return nearest;
}

function clip(line: Line, box: BBox) {
  const g = bboxClip(line, box).geometry;
  if (g.type !== 'LineString' && g.type !== 'MultiLineString') throw Error('NETWORK_INVALID');
  return g;
}

function combined(parts: Parcel[]) {
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0];
  const result = union(featureCollection(parts));
  if (!result) throw Error('UNION_INVALID');
  return result;
}

export function compute(parcel: Parcel, networks: Networks, medium: Medium = 'unknown'): PowerResult {
  const edges = boundaries(parcel);
  const box = searchBox(parcel);
  const minParts: Parcel[] = [], maxParts: Parcel[] = [];
  const hits: Feature<Line, PowerRow>[] = [];
  const failed = new Set<string>();
  let unknownNear = 0;
  for (const source of networks.sources) {
    if (!source.complete) failed.add(source.id);
    for (const feature of source.features) {
      try {
        const g = feature.geometry;
        if (g.type !== 'LineString' && g.type !== 'MultiLineString') throw Error('NETWORK_INVALID');
        const line = clip(g, box);
        if (!line.coordinates.length) continue;
        const props = feature.properties ?? {};
        const voltageRaw = String(props.voltageRaw ?? '');
        const { voltage, min, max, label } = profile(voltageRaw, medium);
        if (min === null || max === null) {
          if (distance(parcel, line, edges) <= margin) unknownNear++;
          continue;
        }
        const outer = buffer(line, max, { ...meters, steps: 12 });
        if (!outer) throw Error('BUFFER_INVALID');
        if (!booleanIntersects(parcel, outer)) continue;
        const inner = min === max ? outer : buffer(line, min, { ...meters, steps: 12 });
        if (!inner) throw Error('BUFFER_INVALID');
        const hi = intersect(featureCollection([parcel, outer]));
        const lo = inner === outer ? hi : intersect(featureCollection([parcel, inner]));
        const row: PowerRow = {
          source: source.id, sourceId: String(props.sourceId ?? ''), operator: String(props.operator ?? ''),
          name: String(props.name ?? ''), voltageRaw, voltage, profile: label,
          minHalfWidth: min, maxHalfWidth: max, distanceMeters: distance(parcel, line, edges),
          areaMin: lo ? area(lo) : 0, areaMax: hi ? area(hi) : 0, intersects: true, review: false,
        };
        if (lo) minParts.push(lo);
        if (hi) maxParts.push(hi);
        hits.push({ type: 'Feature', geometry: line, properties: row });
      } catch {
        failed.add(source.id);
      }
    }
  }
  // Unión geométrica para no duplicar superficies. La vista y las descargas
  // reciben exclusivamente los tramos que intersectan según la franja elegida.
  const overlapMin = combined(minParts), overlapMax = combined(maxParts);
  const complete = networks.sources.length > 0 && networks.complete === true && !failed.size;
  const rows = hits.map(f => f.properties).sort((a, b) => a.distanceMeters - b.distanceMeters);
  const lines: Feature<Line, PowerRow>[] = [];
  if (hits.length) {
    const extent = buffer(parcel, Math.max(12, ...rows.map(r => r.maxHalfWidth ?? 0)), meters);
    if (!extent) throw Error('BUFFER_INVALID');
    const bounds = bbox(extent);
    for (const hit of hits) {
      const geometry = clip(hit.geometry, bounds);
      if (geometry.coordinates.length) lines.push({ ...hit, geometry });
    }
  }
  return {
    status: rows.length ? 'REFERENCE_INTERSECTION' : !complete || unknownNear ? 'INDETERMINATE' : 'NO_REFERENCE_INTERSECTION',
    method: '2026-10-30.1', medium, referenceOnly: true, documentedCorridors: 0,
    complete, failedSources: [...failed], unknownNear, affected: rows.length,
    parcelArea: area(parcel), areaMin: overlapMin ? area(overlapMin) : 0, areaMax: overlapMax ? area(overlapMax) : 0,
    overlapMin, overlapMax, queriedAt: networks.queriedAt, bbox: box,
    view: { rows, lines: featureCollection(lines) },
  };
}
