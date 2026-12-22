import { toLonLat } from 'ol/proj.js';
import type Geometry from 'ol/geom/Geometry.js';
import type Polygon from 'ol/geom/Polygon.js';
import { defaultCrs, readCoordinates, type Crs } from './coordinates';
import { parcelRings } from './parcelCad';

export type PlanarCrs = Exclude<Crs, '4326'>;
export function reportCrs(crs: Crs): PlanarCrs {
  return crs === '4326' ? defaultCrs : crs;
}

export const corners = [
  ['A', 'Superior izquierda'], ['B', 'Superior derecha'],
  ['C', 'Inferior derecha'], ['D', 'Inferior izquierda'],
] as const;

export function projectedVertex(crs: PlanarCrs, xy: number[]) {
  const [lon, lat] = toLonLat(xy);
  return readCoordinates(crs, lon, lat);
}

// The screen ring starts at the upper left and follows the image clockwise.
// Geographic bounds are an axis-aligned envelope, invalid for rotated maps.
export function frameRows(area: Polygon, crs: PlanarCrs) {
  const ring = area.getCoordinates()[0];
  return corners.map(([id, label], i) => ({
    label: id + ' · ' + label,
    value: projectedVertex(crs, ring[i]),
  }));
}

export function parcelRows(geometry: Geometry | undefined, crs: PlanarCrs) {
  try {
    // Match the ordering of the CAD and CSV exports, including interior rings.
    const rings = parcelRings(geometry);
    const rows: ReturnType<typeof frameRows> = [];
    let total = 0;
    for (const { part, index, vertices } of rings) {
      total += vertices.length;
      for (let i = 0; i < vertices.length && rows.length < 200; i++) {
        const group = rings.length > 1 ? 'P' + part + ' · A' + (index + 1) + ' · ' : '';
        rows.push({ label: group + 'V' + (i + 1), value: projectedVertex(crs, vertices[i].map) });
      }
    }
    const simple = rings.length === 1 && total <= 6;
    return { rows, total, points: simple ? rings[0].vertices.map(v => v.map) : [] };
  } catch {
    return { rows: [], total: 0, points: [] };
  }
}

// Locate the same vertices on the printed rectangle. A and B define its
// horizontal direction, D its vertical direction, even if the map rotates.
export function vertexLabels(parcel: ReturnType<typeof parcelRows>, area: Polygon, width: number) {
  const { points, rows } = parcel;
  if (!points.length) return [];
  const [a, b, , d] = area.getCoordinates()[0];
  const fraction = (p: number[], end: number[]) => {
    const x = end[0] - a[0], y = end[1] - a[1];
    return ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y);
  };
  const height = width * Math.hypot(d[0] - a[0], d[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]);
  const mm = points.map(p => [width * fraction(p, b), height * fraction(p, d)]);
  const mean = (axis: number) => mm.reduce((sum, point) => sum + point[axis], 0) / mm.length;
  const cx = mean(0), cy = mean(1);
  const labels = mm.map(([x, y], i) => {
    const angle = Math.atan2(y - cy, x - cx);
    const dx = 4.4 * Math.cos(angle), dy = 4 * Math.sin(angle);
    return { label: rows[i].label, left: x / width * 100, top: y / height * 100, dx, dy, x: x + dx, y: y + dy };
  });
  // Omit the set when it would overlap, clip or suggest a different vertex.
  if (labels.some(({x, y}, i) => x < 4 || x > width - 4 || y < 3 || y > height - 3 ||
    (x > width * .97 - 13 && y < height * .03 + 16) ||
    (x < width * .23 + 4 && y > height * .97 - 10) ||
    labels.some((p, j) => i !== j && Math.abs(x - p.x) < 6 && Math.abs(y - p.y) < 4) ||
    mm.some(([vx, vy], j) => i !== j && Math.hypot(mm[i][0] - vx, mm[i][1] - vy) < 2))) return [];
  return labels;
}
