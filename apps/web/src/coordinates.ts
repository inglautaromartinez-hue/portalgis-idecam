import proj4 from 'proj4';

// Use the same operation as the vertex table and DXF for all POSGAR 2007 zones.
// PROJ uses the inverse of EPSG:9264 in this direction. Coordinates passed
// between functions are always east/north or longitude/latitude, in that order.
function gaussKruger(zone: 1 | 2 | 3, datum = '+ellps=WGS84 +towgs84=-0.41,0.46,-0.35') {
  return proj4('EPSG:4326', [
    '+proj=tmerc +lat_0=-90 +k=1 +y_0=0', '+lon_0=' + (-75 + 3 * zone),
    '+x_0=' + (zone * 1000000 + 500000), datum, '+units=m +no_defs +type=crs',
  ].join(' '));
}

export const faja2 = gaussKruger(2);
export const systems = {
  '5344': { name: 'POSGAR 2007 · Faja 2', projection: faja2, zone: 2 },
  '5343': { name: 'POSGAR 2007 · Faja 1', projection: gaussKruger(1), zone: 1 },
  '5345': { name: 'POSGAR 2007 · Faja 3', projection: gaussKruger(3), zone: 3 },
  '22172': { name: 'POSGAR 98 · Faja 2', projection: gaussKruger(2, '+ellps=GRS80 +towgs84=0,0,0'), zone: 2 },
  '22182': { name: 'POSGAR 94 · Faja 2', projection: gaussKruger(2, '+ellps=WGS84 +towgs84=0,0,0'), zone: 2 },
  '22192': { name: 'Campo Inchauspe · Faja 2', projection: gaussKruger(2, '+ellps=intl +towgs84=-148,136,90'), zone: 2 },
  '32719': { name: 'WGS 84 · UTM 19S', projection: proj4('EPSG:4326', '+proj=utm +zone=19 +south +datum=WGS84 +units=m'), zone: 0 },
  '3857': { name: 'Web Mercator', projection: proj4('EPSG:4326', 'EPSG:3857'), zone: 0 },
  '4326': { name: 'WGS 84 · Grados decimales', projection: null, zone: 0 },
} as const;
export type Crs = keyof typeof systems;
export const defaultCrs = '5344' satisfies Crs;
export const preferenceKey = 'portalgis-display-crs';
export function isCrs(value: string | null): value is Crs {
  return value !== null && Object.hasOwn(systems, value);
}
export function chooseCrs(link: string | null, saved: string | null): Crs {
  return isCrs(link) ? link : isCrs(saved) ? saved : defaultCrs;
}

type Pair = [number, number];

export function toGeographic(crs: Crs, east: number, north: number): Pair | undefined {
  if (!Number.isFinite(east) || !Number.isFinite(north)) return;
  const projection = systems[crs].projection;
  try {
    const point: Pair = [east, north];
    const [lon, lat] = projection ? projection.inverse(point) : point;
    if (!Number.isFinite(lon + lat) || Math.abs(lon) > 180 || Math.abs(lat) > 85.051129) return;
    // Reject wraparound and invalid projected pairs, including a unit mix-up.
    if (projection) {
      const [e, n] = projection.forward([lon, lat]);
      if (!Number.isFinite(e + n) || Math.hypot(east - e, north - n) > 0.1) return;
    }
    return [lon, lat];
  } catch {
    return;
  }
}

const metres = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function readCoordinates(crs: Crs, lon: number, lat: number) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
  const { projection, zone } = systems[crs];
  if (!projection) {
    const a = lat.toFixed(6), b = lon.toFixed(6);
    return { first: a + '°', second: b + '°', copy: a + ', ' + b, warning: '' };
  }
  try {
    const [e, n] = projection.forward([lon, lat]);
    if (!Number.isFinite(e + n)) return;
    const outside = zone ? Math.abs(lon - (-75 + 3 * zone)) > 1.5
      : crs === '32719' && (lon < -72 || lon > -66 || lat < -80 || lat > 0);
    const warning = outside ? 'Punto fuera de la zona recomendada para este sistema.'
      : crs === '22192' ? 'Transformación aproximada a Campo Inchauspe.' : '';
    return { first: metres.format(e), second: metres.format(n), copy: e.toFixed(2) + ', ' + n.toFixed(2), warning };
  } catch {
    return;
  }
}
