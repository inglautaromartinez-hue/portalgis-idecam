import proj4 from 'proj4';
import { toLonLat } from 'ol/proj.js';
import { linearRingContainsXY } from 'ol/geom/flat/contains.js';
import { getIntersectionPoint } from 'ol/geom/flat/segments.js';
import type Geometry from 'ol/geom/Geometry.js';
import type Polygon from 'ol/geom/Polygon.js';
import type MultiPolygon from 'ol/geom/MultiPolygon.js';

// POSGAR 2007 / Argentina 2. CAD X = Este, Y = Norte, in metres.
// Match PROJ operation "Inverse of POSGAR 2007 to WGS 84 (2)" for Mendoza.
export const faja2 = proj4(
  'EPSG:4326',
  '+proj=tmerc +lat_0=-90 +lon_0=-69 +k=1 +x_0=2500000 +y_0=0 +ellps=WGS84 +towgs84=-0.41,0.46,-0.35 +units=m +no_defs +type=crs',
);
export interface Ring {
  part: number;
  index: number;
  vertices: { map: number[]; east: number; north: number }[];
}

export function parcelRings(geometry: Geometry | undefined): Ring[] {
  if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.getType()))
    throw new Error('Seleccioná un polígono.');
  const polygons =
    geometry.getType() === 'Polygon'
      ? [(geometry as Polygon).getCoordinates()]
      : (geometry as MultiPolygon).getCoordinates();
  if (!polygons.length || polygons.some((p) => !p.length)) throw new Error('La parcela no tiene geometría.');
  const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];
  return polygons.flatMap((polygon, part) =>
    polygon.map((points, index) => {
      if (!points.length || !same(points[0], points[points.length - 1]))
        throw new Error('El anillo de la parcela no está cerrado.');
      const unique = points.filter((p, i) => !i || !same(p, points[i - 1]));
      if (unique.length && same(unique[0], unique[unique.length - 1])) unique.pop();
      if (unique.length < 3) throw new Error('El anillo tiene menos de tres vértices.');
      const vertices = unique.map((map) => {
        if (!Number.isFinite(map[0]) || !Number.isFinite(map[1]))
          throw new Error('Coordenadas inválidas en la parcela.');
        const [east, north] = faja2.forward(toLonLat(map));
        if (!Number.isFinite(east + north)) throw new Error('Coordenadas inválidas en la parcela.');
        return { map, east, north };
      });
      return { part: part + 1, index, vertices };
    }),
  );
}

type Metrics = { area: number; perimeter: number };
const measurements = new WeakMap<Geometry, { revision: number; result: Metrics }>();

// Catch crossed sides and detached holes in ordinary lots. Bound this optional
// check so complex rural outlines stay linear in their number of vertices.
function invalidOutline(rings: Ring[]) {
  if (rings.reduce((n, r) => n + r.vertices.length, 0) > 32) return false;
  let exterior: number[] = [];
  let edges: number[][][] = [];
  for (const { index, vertices } of rings) {
    if (!index) {
      edges = [];
      exterior = vertices.flatMap(v => [v.map[0], v.map[1]]);
    } else {
      const [x, y] = vertices[0].map;
      if (!linearRingContainsXY(exterior, 0, exterior.length, 2, x, y)) return true;
    }
    let a = vertices[vertices.length - 1].map;
    for (const { map: b } of vertices) {
      const edge = [a, b];
      for (const previous of edges) {
        if (previous[1] === a || previous[0] === b) continue;
        if (getIntersectionPoint(previous, edge)) return true;
      }
      edges.push(edge);
      a = b;
    }
  }
  return false;
}

/** Area in m² and full boundary length in m, in the same grid as the CAD export.
 * The WFS ring order determines holes, independently of vertex winding. */
export function parcelMetrics(geometry: Geometry | undefined): Metrics | undefined {
  if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.getType())) return;
  const revision = geometry.getRevision();
  const cached = measurements.get(geometry);
  if (cached?.revision === revision) return cached.result;

  let rings: Ring[];
  try {
    rings = parcelRings(geometry);
  } catch {
    return;
  }
  if (invalidOutline(rings)) return;
  let area = 0, partArea = 0, perimeter = 0;
  for (const { index, vertices } of rings) {
    // Translate to a local origin before summing cross products to retain
    // sub-metre precision despite the grid's seven-digit coordinates.
    const origin = vertices[0];
    let twiceArea = 0;
    let a = vertices[vertices.length - 1];
    for (const b of vertices) {
      twiceArea += (a.east - origin.east) * (b.north - origin.north)
                 - (b.east - origin.east) * (a.north - origin.north);
      perimeter += Math.hypot(b.east - a.east, b.north - a.north);
      a = b;
    }
    const ringArea = Math.abs(twiceArea) / 2;
    if (!ringArea) return;
    if (index === 0) {
      area += partArea;
      partArea = ringArea;
    } else {
      partArea -= ringArea;
      if (partArea <= 0) return;
    }
  }
  area += partArea;
  if (!(area > 0) || !Number.isFinite(area + perimeter)) return;
  const result = { area, perimeter };
  measurements.set(geometry, { revision, result });
  return result;
}

export function vertexCsv(rings: Ring[]) {
  const rows = ['parte,anillo,tipo,vertice,X_Este_m,Y_Norte_m,EPSG'];
  for (const { part, index, vertices } of rings) {
    vertices.forEach(({ east, north }, i) =>
      rows.push(
        [part, index + 1, index ? 'interior' : 'exterior', i + 1, east.toFixed(4), north.toFixed(4), 5344].join(
          ',',
        ),
      ),
    );
  }
  return rows.join('\r\n') + '\r\n';
}

export function parcelDxf(rings: Ring[]) {
  const tags: (string | number)[] = [
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$ACADVER',
    1,
    'AC1015',
    9,
    '$INSUNITS',
    70,
    6,
    9,
    '$MEASUREMENT',
    70,
    1,
    999,
    'POSGAR 2007 / Argentina 2 - EPSG:5344 - X East / Y North - metres',
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'ENTITIES',
  ];
  rings.forEach(({ part, index, vertices }, n) => {
    const layer = 'PARTE_' + part + (index ? '_INTERIOR_' + index : '_EXTERIOR');
    tags.push(
      0,
      'LWPOLYLINE',
      5,
      (256 + n).toString(16).toUpperCase(),
      100,
      'AcDbEntity',
      8,
      layer,
      100,
      'AcDbPolyline',
      90,
      vertices.length,
      70,
      1,
    );
    for (const { east, north } of vertices) tags.push(10, east.toFixed(4), 20, north.toFixed(4));
  });
  tags.push(0, 'ENDSEC', 0, 'EOF');
  return tags.join('\r\n') + '\r\n';
}
