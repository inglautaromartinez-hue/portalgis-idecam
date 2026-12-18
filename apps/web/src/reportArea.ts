import type Geometry from 'ol/geom/Geometry.js';
import GeometryCollection from 'ol/geom/GeometryCollection.js';
import LineString from 'ol/geom/LineString.js';
import MultiLineString from 'ol/geom/MultiLineString.js';
import MultiPoint from 'ol/geom/MultiPoint.js';
import MultiPolygon from 'ol/geom/MultiPolygon.js';
import Point from 'ol/geom/Point.js';
import Polygon from 'ol/geom/Polygon.js';
import { intersects } from 'ol/extent.js';
import RBush from 'ol/structs/RBush.js';

function side(a: number[], b: number[], c: number[]) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

// Los extremos compartidos y los tramos colineales en contacto también cuentan.
function touch(a: number[], b: number[], c: number[], d: number[]) {
  for (let i = 0; i < 2; i++) {
    if (Math.max(a[i], b[i]) < Math.min(c[i], d[i]) || Math.max(c[i], d[i]) < Math.min(a[i], b[i])) return false;
  }
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

/** Intersección en el plano del visor para los tipos de geometría GeoJSON. */
export function areaTest(area: Polygon) {
  const bounds = area.getExtent();
  const rings = area.getCoordinates();
  const origin = area.getFirstCoordinate();
  // Para polígonos importados complejos, indexar los bordes una sola vez por informe.
  const edges = rings.flatMap(ring => ring.slice(1).map((b, i) => ({ a: ring[i], b })));
  const index = edges.length > 64 ? new RBush<typeof edges[number]>() : null;
  const box = (a: number[], b: number[]) =>
    [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  if (index) index.load(edges.map(({ a, b }) => box(a, b)), edges);

  function inside(point: number[]) {
    if (!index) return area.intersectsCoordinate(point);
    const [x, y] = point;
    if (x < bounds[0] || y < bounds[1] || x > bounds[2] || y > bounds[3]) return false;
    let enclosed = false;
    for (const { a, b } of index.getInExtent([x, y, bounds[2], y])) {
      if ((a[1] > y) !== (b[1] > y) && (side(a, b, point) > 0) === (b[1] > a[1])) enclosed = !enclosed;
    }
    return enclosed;
  }

  function crosses(line: number[][]) {
    if (!line.length) return false;
    if (inside(line[0])) return true;
    // Una línea que empieza fuera debe cruzar algún anillo para entrar.
    for (let i = 0; i < line.length; i++) {
      const a = line[i], b = line[i + 1] ?? a;
      if (a[0] < bounds[0] && b[0] < bounds[0] || a[1] < bounds[1] && b[1] < bounds[1] ||
          a[0] > bounds[2] && b[0] > bounds[2] || a[1] > bounds[3] && b[1] > bounds[3]) continue;
      const candidates = index ? index.getInExtent(box(a, b)) : edges;
      for (const edge of candidates) if (touch(a, b, edge.a, edge.b)) return true;
    }
    return false;
  }

  function matches(geometry?: Geometry): boolean {
    if (!geometry || !intersects(bounds, geometry.getExtent())) return false;
    if (geometry instanceof GeometryCollection) return geometry.getGeometriesArray().some(matches);
    if (geometry instanceof Point) return crosses([geometry.getCoordinates()]);
    if (geometry instanceof MultiPoint) return geometry.getCoordinates().some(point => crosses([point]));
    if (geometry instanceof LineString) return crosses(geometry.getCoordinates());
    if (geometry instanceof MultiLineString) return geometry.getCoordinates().some(crosses);
    if (geometry instanceof MultiPolygon || geometry instanceof Polygon) {
      if (geometry.intersectsCoordinate(origin)) return true;
      return geometry instanceof MultiPolygon
        ? geometry.getCoordinates().some(polygon => polygon.some(crosses))
        : geometry.getCoordinates().some(crosses);
    }
    return false;
  }
  return matches;
}
