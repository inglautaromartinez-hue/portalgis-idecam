import { toLonLat } from 'ol/proj.js';
import type Geometry from 'ol/geom/Geometry.js';
import type Polygon from 'ol/geom/Polygon.js';
import { defaultCrs, readCoordinates, type Crs } from './coordinates';
import { sideLength } from './parcelCad';
import { reportRings, type VertexMode } from './reportSides';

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

export function parcelRows(geometry: Geometry | undefined, crs: PlanarCrs, mode: VertexMode = 'sides') {
  try {
    const { rings, originalTotal } = reportRings(geometry, mode);
    // Both the table and the map use this same sequence of original points.
    const rows = rings.flatMap(({ part, index, vertices }) => {
      const group = rings.length > 1 ? 'P' + part + ' · A' + (index + 1) + ' · ' : '';
      return vertices.map((start, i) => {
        const j = (i + 1) % vertices.length;
        const end = vertices[j];
        return {
          label: group + 'V' + (i + 1), to: 'V' + (j + 1),
          value: projectedVertex(crs, start.map),
          length: sideLength(start, end),
          fromPoint: start.map, toPoint: end.map,
        };
      });
    });
    return { rows, originalTotal, total: rows.length, simple: rings.length === 1 };
  } catch {
    return { rows: [], originalTotal: 0, total: 0, simple: false };
  }
}

type Parcel = ReturnType<typeof parcelRows>;
type Point = { x: number; y: number };
type Box = Point & { rx: number; ry: number };
type Dimension = Point & { label: string; mid: Point; text: string };
type Mark = Point & { label: string; left: number; top: number; dx: number; dy: number };

export const formatSide = (value: number) => value.toFixed(2).replace('.', ',');

// Lay out the report in millimetres. Use the actual frame axes (including
// rotation), never the geographic bounding box or the map's pixel distances.
export function reportSymbols(parcel: Parcel, area: Polygon, width: number) {
  const [a, b, , d] = area.getCoordinates()[0];
  const factor = width / Math.hypot(b[0] - a[0], b[1] - a[1]);
  const height = factor * Math.hypot(d[0] - a[0], d[1] - a[1]);
  function axis(p: number[], end: number[]) {
    const x = end[0] - a[0], y = end[1] - a[1];
    return ((p[0] - a[0]) * x + (p[1] - a[1]) * y) * factor / Math.hypot(x, y);
  }
  const paper = (p: number[]) => ({ x: axis(p, b), y: axis(p, d) });
  const vertices: Mark[] = [];
  const dimensions: Dimension[] = [];
  const result = { vertices, dimensions, height };
  if (!parcel.total || !Number.isFinite(height + width) || width <= 0 || height <= 0) return result;

  const occupied: Box[] = [
    { x: width * .97 - 4, y: height * .03 + 6, rx: 6, ry: 9 },
    { x: width * .13, y: height * .97 - 3, rx: width * .11, ry: 5 },
  ];
  function reserve(box: Box) {
    const { x, y, rx, ry } = box;
    if (x - rx < 1 || x + rx > width - 1 || y - ry < 1 || y + ry > height - 1 ||
        occupied.some(o => Math.abs(o.x - x) < o.rx + rx && Math.abs(o.y - y) < o.ry + ry)) return false;
    occupied.push(box);
    return true;
  }
  const visible = (p: Point) => p.x > 1 && p.x < width - 1 && p.y > 1 && p.y < height - 1;
  const points = parcel.rows.map(r => paper(r.fromPoint));
  const labelVertices = parcel.simple && parcel.total <= 20 && points.every(visible);
  if (labelVertices) {
    for (const p of points) occupied.push({ ...p, rx: 1, ry: 1 });
  }

  // Use a leader for every cota, even a short chamfer. Try the other side
  // where necessary. A crowded or clipped side remains in the full table.
  let winding = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i], q = paper(parcel.rows[i].toPoint);
    winding += p.x * q.y - p.y * q.x;
  }
  const orientation = Math.sign(winding) || 1;
  for (let i = 0; i < points.length && dimensions.length < 100; i++) {
    const row = parcel.rows[i], p = points[i], q = paper(row.toPoint);
    if (!visible(p) || !visible(q)) continue;
    const size = Math.hypot(q.x - p.x, q.y - p.y);
    if (size < (parcel.total <= 6 ? .8 : 2)) continue;
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const nx = orientation * (q.y - p.y) / size;
    const ny = orientation * (p.x - q.x) / size;
    const text = formatSide(row.length) + ' m';
    const rx = 1.4 + text.length * .94;
    const offset = 4.8 + Math.abs(nx) * (rx - 2);
    for (const distance of [offset, offset + 4, -offset]) {
      // On a narrow phone frame there may be room for the label but not
      // the full leader. Shorten it without covering the measured side.
      const x = Math.max(rx + 1, Math.min(width - rx - 1, mid.x + nx * distance));
      const y = Math.max(3.8, Math.min(height - 3.8, mid.y + ny * distance));
      const gap = Math.sign(distance) * (nx * (x - mid.x) + ny * (y - mid.y));
      if (gap < Math.abs(nx) * (rx - 1) + Math.abs(ny) * 2.35) continue;
      if (!reserve({ x, y, rx, ry: 2.8 })) continue;
      dimensions.push({ x, y, mid, text, label: row.label + ' – ' + row.to });
      break;
    }
  }
  if (labelVertices) {
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const p = points[i], prev = points[(i + n - 1) % n], next = points[(i + 1) % n];
      const angle = Math.atan2(orientation * (prev.x - next.x), orientation * (next.y - prev.y));
      for (const turn of [0, .65, -.65, 1.2, -1.2, 1.65, -1.65, 2.25, -2.25, Math.PI]) {
        const dx = 4.3 * Math.cos(angle + turn), dy = 3.7 * Math.sin(angle + turn);
        const x = p.x + dx, y = p.y + dy;
        if (!reserve({ x, y, rx: n > 9 ? 3.6 : 2.7, ry: 1.6 })) continue;
        vertices.push({ x, y, label: parcel.rows[i].label, left: p.x / width * 100, top: p.y / height * 100, dx, dy });
        break;
      }
    }
  }
  return result;
}
