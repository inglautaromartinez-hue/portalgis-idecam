import type Geometry from 'ol/geom/Geometry.js';
import { parcelRings, sideLength, type Ring } from './parcelCad';

export type VertexMode = 'sides' | 'original';
type Vertices = Ring['vertices'];

// Presentation tolerances in the same metric grid as the CAD export (EPSG:5344).
// Do not edit the polygon or feed these rows to area, perimeter or file exports.
export const maxOffsetMm = 15;
const slopeLimit = Math.tan(Math.PI / 180);

function aligned(ax: number, ay: number, bx: number, by: number) {
  const dot = ax * bx + ay * by;
  return dot > 0 && Math.abs(ax * by - ay * bx) < slopeLimit * dot;
}

// Check the WHOLE run against the chord through its two original corners.
// Repeatedly removing locally straight points can otherwise erase a curve.
function straight(points: Vertices, from: number, to: number) {
  const a = points[from], b = points[to % points.length];
  const dx = b.east - a.east, dy = b.north - a.north;
  const distance = sideLength(a, b);
  if (!distance) return false;
  let prev = a;
  for (let i = from + 1; i <= to; i++) {
    const p = points[i % points.length];
    // A positive dot product also guarantees forward progress along the chord.
    if (!aligned(dx, dy, p.east - prev.east, p.north - prev.north)) return false;
    const offset = Math.abs((p.east - a.east) * dy - (p.north - a.north) * dx) / distance;
    if (offset * 1000 > maxOffsetMm) return false;
    prev = p;
  }
  return true;
}

function corners(points: Vertices) {
  const n = points.length;
  if (n <= 3) return points;
  const turns: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[(i + n - 1) % n], p = points[i], b = points[(i + 1) % n];
    if (!aligned(p.east - a.east, p.north - a.north, b.east - p.east, b.north - p.north)) turns.push(i);
  }
  if (turns.length < 3 || turns.length === n) return points;
  const keep = new Array<boolean>(n).fill(true);
  // Include the span across the closing edge when V1 lies between corners.
  for (let i = 0; i < turns.length; i++) {
    const from = turns[i], to = turns[i + 1] ?? turns[0] + n;
    if (to - from > 1 && straight(points, from, to)) {
      for (let j = from + 1; j < to; j++) keep[j % n] = false;
    }
  }
  return points.filter((_, i) => keep[i]);
}

export function reportRings(geometry: Geometry | undefined, mode: VertexMode = 'sides') {
  const source = parcelRings(geometry);
  const rings = mode === 'original' ? source :
    source.map(ring => ({ ...ring, vertices: corners(ring.vertices) }));
  const size = (parts: Ring[]) => parts.reduce((sum, ring) => sum + ring.vertices.length, 0);
  return { rings, originalTotal: size(source), total: size(rings) };
}
