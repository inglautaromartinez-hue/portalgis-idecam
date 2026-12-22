import Feature from 'ol/Feature.js';
import MultiPolygon from 'ol/geom/MultiPolygon.js';
import Polygon from 'ol/geom/Polygon.js';
import { AREA_FIELD, prepareParcel } from './parcelPublic';
import { FALLBACK, search } from './wfs';

// Public, CORS-enabled parcel layers only. Never derive a service name or
// field from the text entered by a user or from a shared URL.
const services: Record<string, { slug: string; field: 'nc' | 'nomenclatu'; address?: boolean }> = {
  '01': { slug: 'Parcelas_Capital_', field: 'nomenclatu', address: true },
  '03': { slug: 'parcelas_las_heras_v4', field: 'nc', address: true },
  '04': { slug: 'parcelas_indicadores_guaymallen_v4', field: 'nc', address: true },
  '05': { slug: 'parcelas_indicadores_gc_v4', field: 'nc', address: true },
  '06': { slug: 'parcelas_lujan_v4', field: 'nomenclatu' },
  '07': { slug: 'parcelas_indicadores_maipu_v4', field: 'nc', address: true },
  '08': { slug: 'parcelario_san_martin_v2', field: 'nc', address: true },
  '09': { slug: 'DBGIS_DBO_JUNIN', field: 'nomenclatu', address: true },
  '10': { slug: 'Parcelas_Rivadavia', field: 'nomenclatu', address: true },
  '11': { slug: 'Parcelas_Santa_Rosa', field: 'nomenclatu', address: true },
  '12': { slug: 'Parcelas_La_Paz', field: 'nomenclatu', address: true },
  '13': { slug: 'parcelas_lavalle_v2_3', field: 'nc', address: true },
  '14': { slug: 'Parcelas_Tupungato', field: 'nomenclatu', address: true },
  '15': { slug: 'Parcelas_tunuyán_v1', field: 'nc', address: true },
  '16': { slug: 'parcalas_con_indicadores_san_carlos_v1', field: 'nc', address: true },
  '17': { slug: 'parcelas_sr_v3_2', field: 'nc', address: true },
  '18': { slug: 'Parcelas_General_Alvear', field: 'nomenclatu', address: true },
  '19': { slug: 'Parcelario_Malargue_V4', field: 'nc', address: true },
};

function geometryFor(data: { type?: string; coordinates?: unknown } | null, bounds: number[]) {
  if (!data || (data.type !== 'Polygon' && data.type !== 'MultiPolygon')) return;
  const polygons = data.type === 'Polygon' ? [data.coordinates] : data.coordinates;
  if (!Array.isArray(polygons) || !polygons.length) return;
  const [west, south, east, north] = bounds;
  // Check every vertex in WGS 84 before projection, with a small tolerance
  // for differences between the two catalogues' published department extents.
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || !polygon.length) return;
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4) return;
      for (const xy of ring) {
        if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(Number.isFinite)) return;
        const [x, y] = xy;
        if (x < west - .01 || x > east + .01 || y < south - .01 || y > north + .01) return;
      }
      const end = ring[ring.length - 1];
      if (end[0] !== ring[0][0] || end[1] !== ring[0][1]) return;
    }
  }
  const geometry = data.type === 'Polygon' ? new Polygon(polygons[0]) : new MultiPolygon(polygons);
  return geometry.transform('EPSG:4326', 'EPSG:3857');
}

function addressPart(value: unknown) {
  if (typeof value !== 'string' && !Number.isFinite(value)) return '';
  const text = String(value).trim();
  return text.length > 120 || /^0+$/.test(text) ? '' : text;
}

type SearchPage = Awaited<ReturnType<typeof search>> & { ideFailed?: boolean };

export async function searchParcel(
  ...args: [...Parameters<typeof search>, onIde?: () => void]
): Promise<SearchPage> {
  const [layers, mode, value, signal, departmentFilter, progress, onIde] = args;
  const original = await search(layers, mode, value, signal, departmentFilter, progress);
  signal.throwIfAborted();
  const digits = value.replace(/\D/g, '');
  if (mode !== 'nc' || digits.length !== 21 || original.sources !== 18 || original.failed.length ||
      original.partial || (!original.matrix && original.items.length)) return original;

  const code = digits.slice(0, 2);
  const source = services[code];
  const department = FALLBACK.find(l => l.parcel === code);
  if (!source || !department?.bbox) return original;
  const { slug, field, address } = source;
  const url = 'https://ide.mendoza.gov.ar/server/rest/services/Hosted/' +
    encodeURIComponent(slug) + '/FeatureServer/0/query';
  const params = new URLSearchParams({
    where: field + " = '" + digits + "'",
    outFields: address ? field + ',calle,altura' : field,
    outSR: '4326', returnGeometry: 'true', f: 'geojson', resultRecordCount: '2',
  });

  onIde?.();
  const unavailable = { ...original, ideFailed: true };
  try {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(14000)]);
    const response = await fetch(url + '?' + params, {
      signal: deadline, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    });
    if (!response.ok) return unavailable;
    const data = await response.json();
    deadline.throwIfAborted();
    if (data?.type !== 'FeatureCollection' || data.error || data.exceededTransferLimit ||
        data.properties?.exceededTransferLimit || !Array.isArray(data.features)) return unavailable;
    if (data.features.length !== 1) return original;
    const [entry] = data.features;
    const props = entry?.properties;
    if (entry?.type !== 'Feature' || props?.[field] !== digits) return original;
    const geometry = geometryFor(entry.geometry, department.bbox);
    if (!geometry) return original;

    // Do not import arbitrary attributes even if the service ignores outFields.
    const feature = new Feature(geometry);
    feature.setId('ide-mendoza.' + digits);
    feature.setProperties({ NOMENCLATU: digits, DEPARTAMEN: department.name, FUENTE: 'IDE Mendoza' });
    if (address) {
      const street = addressPart(props.calle), door = addressPart(props.altura);
      if (street) feature.set('CALLE', street);
      if (door) feature.set('NRO_PUERTA', door);
    }
    prepareParcel(feature, true);
    if (!(feature.get(AREA_FIELD) > 0)) return original;
    const layer = { ...department, name: department.name + ' · IDE Mendoza' };
    return { ...original, items: [{ layer, feature }], total: 1, missing: 0, matrix: false };
  } catch {
    // Cancellation belongs to the caller. Service failures keep the original
    // WFS result, including the positional marker or matrix alternatives.
    signal.throwIfAborted();
    return unavailable;
  }
}
