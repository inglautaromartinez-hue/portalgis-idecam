import proj4 from 'proj4';
import { toLonLat } from 'ol/proj.js';
import type Geometry from 'ol/geom/Geometry.js';
import type Polygon from 'ol/geom/Polygon.js';
import type MultiPolygon from 'ol/geom/MultiPolygon.js';

// POSGAR 2007 / Argentina 2. CAD X = Este, Y = Norte, in metres.
// Match PROJ operation "Inverse of POSGAR 2007 to WGS 84 (2)" for Mendoza.
const faja2 = proj4(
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
      const unique = points.filter((p, i) => !i || !same(p, points[i - 1]));
      if (unique.length && same(unique[0], unique[unique.length - 1])) unique.pop();
      if (unique.length < 3) throw new Error('El anillo tiene menos de tres vértices.');
      const vertices = unique.map((map) => {
        const [east, north] = faja2.forward(toLonLat(map));
        if (!Number.isFinite(east + north)) throw new Error('Coordenadas inválidas en la parcela.');
        return { map, east, north };
      });
      return { part: part + 1, index, vertices };
    }),
  );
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
