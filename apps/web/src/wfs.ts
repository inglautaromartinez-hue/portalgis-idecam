import { NETWORKS, networkByLayer, WFS_URL } from './power/config';
import type Feature from 'ol/Feature.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import { cleanProperties } from './publicData';
import { parcelFields, prepareParcel, slimFields } from './parcelPublic';

export interface LayerDef {
  id: string;
  name: string;
  group: string;
  url: string;
  typeName: string;
  bbox?: number[];
  parcel?: string;
  fields?: string[];
  geometry?: string;
  color?: string;
  minZoom?: number;
  /** Fixed subset of a common WFS layer, e.g. a type of mensura. */
  predicate?: string;
}

const CAM = WFS_URL;
const IGN = 'https://wms.ign.gob.ar/geoserver/ows';
const crs = 'EPSG:4326';
const geojson = new GeoJSON({ dataProjection: crs, featureProjection: 'EPSG:3857' });
// Identifiers checked against GeoNode and a live feature from each department.
// The source CRS varies. These initial envelopes are outward-rounded WGS84
// GetCapabilities bounds. A successful discovery replaces them with live ones.
// In particular, the two older LGS layers for Luján are NOT the current source.
const departments: [string, string, string, number[]][] = [
  ['01', 'Capital', 'CAPITAL', [-68.962, -32.944, -68.668, -32.861]],
  ['03', 'Las Heras', 'LAS_HERAS', [-70.072, -33.052, -68.508, -31.962]],
  ['04', 'Guaymallén', 'GUAYMALLEN', [-68.841, -32.994, -68.636, -32.829]],
  ['05', 'Godoy Cruz', 'GODOY_CRUZ', [-69.011, -32.961, -68.789, -32.897]],
  ['06', 'Luján de Cuyo', 'lujan2', [-70.072, -33.38, -68.629, -32.62]],
  ['07', 'Maipú', 'MAIPU', [-68.863, -33.144, -68.454, -32.838]],
  ['08', 'San Martín', 'SAN_MARTIN', [-68.884, -33.197, -67.947, -32.717]],
  ['09', 'Junín', 'JUNIN', [-69.266, -34.647, -68.255, -32.96]],
  ['10', 'Rivadavia', 'RIVADAVIA', [-69.003, -33.735, -68.279, -32.72]],
  ['11', 'Santa Rosa', 'SANTA_ROSA', [-68.836, -34.593, -67.501, -32.786]],
  ['12', 'La Paz', 'LA_PAZ', [-67.926, -34.304, -66.708, -32.969]],
  ['13', 'Lavalle', 'LAVALLE', [-68.967, -33.391, -67.158, -32.072]],
  ['14', 'Tupungato', 'TUPUNGATO', [-69.772, -33.548, -68.811, -33.048]],
  ['15', 'Tunuyán', 'TUNUYAN', [-69.89, -33.859, -68.852, -33.358]],
  ['16', 'San Carlos', 'SAN_CARLOS', [-69.912, -34.7, -68.276, -32.929]],
  ['17', 'San Rafael', 'SAN_RAFAEL', [-70.091, -36.013, -66.708, -32.607]],
  ['18', 'General Alvear', 'GENERAL_ALVEAR', [-67.742, -36.017, -66.453, -34.486]],
  ['19', 'Malargüe', 'MALARGUE', [-70.629, -37.565, -68.234, -32.876]],
];

function define(typeName: string, name: string, group: string, color: string, minZoom = 0): LayerDef {
  return {
    id: typeName, name, typeName, group, color, minZoom,
    url: typeName.startsWith('ign:') ? IGN : CAM,
  };
}

const curated: [string, string, string, string, number?][] = [
  ['DEPARTAMENTOS_4326', 'Departamentos de Mendoza', 'Límites y territorio', '#e27a35'],
  ['distritos_mendoza_epsg4326', 'Distritos departamentales', 'Límites y territorio', '#7161ae'],
  ['zonificacion_territorial', 'Zonificación territorial', 'Límites y territorio', '#8b7037'],
  ['Zonificacion_unida_Mendoza_epsg4326', 'Zonificación Gran Mendoza', 'Límites y territorio', '#c07730'],
  ['nueva_zona_seguridad_y_fronteras_22172', 'Zona de seguridad de fronteras', 'Límites y territorio', '#bc5263'],
  ['Poligono_Piedemonte', 'Área de piedemonte', 'Límites y territorio', '#ac662e'],
  ['curvas_nivel', 'Curvas de nivel', 'Límites y territorio', '#ab6930', 13],
  ['area_servida_agua', 'Agua potable', 'Servicios', '#1678c9'],
  ['area_servida_cloacas', 'Cloacas', 'Servicios', '#8659b6'],
  ['area_serv_gas', 'Gas natural', 'Servicios', '#df8b20'],
  ['area_serv_elect', 'Tendido eléctrico', 'Servicios', '#c14c5b'],
  ['parcelario_irrigado_epsg4326', 'Parcelas irrigadas', 'Irrigación', '#178772', 12],
  ['red_riego_actual_4326', 'Red de riego', 'Irrigación', '#129bdb', 10],
  ['Hidrograf_a', 'Hidrografía', 'Irrigación', '#2865ca', 9],

  ['red_electrica', 'Red eléctrica', 'Infraestructura', '#c8552c', 11],
  ['Red_Distribuci_n_Gas_ENARGAS0', 'Distribución de gas · ENARGAS', 'Infraestructura', '#c88117', 11],
  ['Red_EDEMSA_media_tension0', 'Media tensión · EDEMSA', 'Infraestructura', '#d65430', 11],
  ['Red_EDESTE0', 'Red EDESTE', 'Infraestructura', '#be3f61', 11],
  ['Red_electrica_cooperativas0', 'Red eléctrica de cooperativas', 'Infraestructura', '#bb5937', 11],
  ['red_vial_provincia', 'Red vial provincial', 'Infraestructura', '#93694a', 9],
  ['parcelas_intervenciones', 'Intervenciones por parcela', 'Intervenciones CAM', '#8055c8', 11],
  ['MENSURA_TITULO_SUPLETORIO', 'Títulos supletorios · puntos', 'Intervenciones CAM', '#9a46aa'],
  ['Parcelas_maipu_4326', 'Maipú · derechos de riego', 'Históricas', '#1989b4', 12],
  ['Parcelas_san_martin_4326', 'San Martín · derechos de riego', 'Históricas', '#168d98', 12],
];

// GeoServer now consolidates the old mensura layers in parcelas_intervenciones.
// Keep them individually selectable and apply each filter on the server.
const subsets = [
  ['simple', 'Mensura', 'MENSURA'],
  ['vesep', 'VeSEP', 'MENSURA (VeSEP)'],
  ['actualizada', 'Mensura actualizada', 'MENSURA ACTUALIZADA'],
  ['ph', 'Propiedad horizontal', 'MENSURA EN PROPIEDAD HORIZONTAL'],
  ['ph-especial', 'Propiedad horizontal especial', 'MENSURA EN PROP. HORIZ. ESPECIAL'],
  ['fraccionamiento', 'Fraccionamiento', 'MENSURA Y FRACCIONAMIENTO'],
  ['unificacion', 'Unificación', 'MENSURA Y UNIFICACION'],
  ['unificacion-fraccionamiento', 'Unificación y fraccionamiento', 'MENSURA, UNIFICACION Y FRACCIONAMIENTO'],
  ['loteo', 'Loteo', 'MENSURA Y LOTEO'],
  ['expropiacion', 'Expropiación', 'MENSURA PARA EXPROPIACION'],
  ['supletorio', 'Título supletorio', 'MENSURA P/TITULO SUPLETORIO'],
  ['electroducto', 'Servidumbre de electroducto', 'MENSURA P/SERV. ELECTRODUCTO'],
  ['ductos', 'Servidumbre de ductos', 'MENSURA P/SERVIDUMBRE DE DUCTOS'],
  ['pme', 'Parte de mayor extensión', 'MENSURA PARTE MAYOR EXTENS%'],
  ['ley', 'Ley 24.374', 'MENSURA LEY NAC. 24374/94'],
];

export const FALLBACK: LayerDef[] = [
  ...departments.map(([parcel, name, suffix, bbox]) => ({
    ...define('geonode:' + (parcel === '06' ? suffix : 'a__LGS_GRP_oct_' + suffix), name, 'Parcelas', '#08a39c', 13),
    parcel, bbox, fields: slimFields, geometry: 'MultiPolygon',
  })),
  ...NETWORKS.map(n => define(n.layer, n.id === 'alta' ? 'Líneas de alta tensión' : 'Media tensión · ' + n.label,
    'Infraestructura', n.color, n.id === 'alta' ? 10 : 16)),
  ...curated.map(([id, name, group, color, zoom]) => define('geonode:' + id, name, group, color, zoom)),
  ...subsets.map(([key, name, value]) => ({
    ...define('geonode:parcelas_intervenciones', name, 'Intervenciones CAM', '#9550bd', 9),
    id: 'geonode:parcelas_intervenciones#mensura-' + key,
    predicate: "objeto " + (value.endsWith('%') ? 'LIKE' : '=') + " '" + value + "'",
  })),
  ...[50000, 100000, 500000].map(scale =>
    define('ign:cartas_' + scale, 'Cartas 1:' + scale.toLocaleString('es-AR'), 'IGN', '#7453a4')),
];
const priority = new Map(FALLBACK.map((layer, position) => [layer.id, position]));

function validBox(values: number[]): boolean {
  return values.length === 4 && values.every(Number.isFinite)
    && values[0] < values[2] && values[1] < values[3]
    && values[0] >= -180 && values[1] >= -90 && values[2] <= 180 && values[3] <= 90;
}

async function request(url: string, params: Record<string, string>, signal: AbortSignal, timeout = 25000) {
  signal.throwIfAborted();
  const response = await fetch(url + '?' + new URLSearchParams(params), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error('El servidor WFS respondió con el código ' + response.status + '.');
  return response;
}

/** Department envelopes overlap widely. Ask GeoServer to intersect its actual
 * 4326 polygons with the padded view, returning only department codes. An
 * unavailable or incomplete index must never suppress parcel requests. */
export async function departmentsInView(bbox: number[], signal: AbortSignal): Promise<string[]> {
  if (signal.aborted || !validBox(bbox)) return [];
  const [west, south, east, north] = bbox;
  const ring = [[west, south], [east, south], [east, north], [west, north], [west, south]];
  const wkt = 'POLYGON((' + ring.map(pair => pair.join(' ')).join(',') + '))';
  try {
    const response = await request(CAM, {
      service: 'WFS', version: '1.0.0', request: 'GetFeature', typeName: 'geonode:DEPARTAMENTOS_4326',
      outputFormat: 'application/json', srsName: crs, propertyName: 'CODIGO_DEP', maxFeatures: '24',
      CQL_FILTER: 'INTERSECTS(the_geom,' + wkt + ')',
    }, signal, 8000);
    const data = await response.json();
    if (signal.aborted || data?.type !== 'FeatureCollection' || !Array.isArray(data.features)
        || Number(data.numberMatched ?? data.totalFeatures) > data.features.length) return [];
    const codes = new Set<string>();
    for (const feature of data.features) {
      const code = String(feature?.properties?.CODIGO_DEP ?? '').trim().padStart(2, '0');
      if (!departments.some(([id]) => id === code)) return [];
      codes.add(code);
    }
    return [...codes];
  } catch {
    return [];
  }
}

async function discover(url: string, signal: AbortSignal) {
  const response = await request(url, { service: 'WFS', version: '1.1.0', request: 'GetCapabilities' }, signal);
  const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
  const result: LayerDef[] = [];
  for (const node of xml.getElementsByTagNameNS('*', 'FeatureType')) {
    const read = (key: string) => node.getElementsByTagNameNS('*', key)[0]?.textContent?.trim() || '';
    const id = read('Name');
    if (!id.startsWith(url === IGN ? 'ign:' : 'geonode:')) continue;
    const bounds = [read('LowerCorner'), read('UpperCorner')].join(' ').trim().split(/\s+/).map(Number);
    const presets = FALLBACK.filter(layer => layer.typeName === id);
    if (!presets.length) {
      const historical = /^geonode:(?:lujan\d?|a__LGS_GRP_oct_LUJAN_DE_CUYO\d+)$/i.test(id);
      const label = historical ? 'Luján · ' + id.split(':')[1] : (read('Title') || id.split(':')[1]).replaceAll('_', ' ');
      const group = url === IGN ? 'IGN' : historical ? 'Históricas' : 'IDECAM';
      presets.push(define(id, label, group, url === IGN ? '#795db6' : '#287ca3', historical ? 15 : 0));
    }
    for (const layer of presets) result.push(validBox(bounds) ? { ...layer, bbox: bounds } : layer);
  }
  if (!result.length) throw new Error('El catálogo WFS no contiene capas utilizables.');
  // Keep active layers in their startup order so catalog discovery neither
  // changes paint order nor cancels the first frame of parcel requests.
  const rank = (layer: LayerDef) => priority.get(layer.id) ?? FALLBACK.length;
  return result.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'es'));
}

/** Announce each service independently. IGN latency must never stall IDECAM. */
export async function catalog(signal: AbortSignal, onUpdate?: (layers: LayerDef[]) => void, onPartial?:()=>void): Promise<LayerDef[]> {
  const sources = [CAM, IGN];
  const available = new Map<string, LayerDef[]>();
  const combined = () => sources.flatMap(url => available.get(url) ?? FALLBACK.filter(layer => layer.url === url));
  await Promise.all(sources.map(async url => {
    const layers = await discover(url, signal).catch(() => null);
    if (!layers || signal.aborted) return;
    available.set(url, layers);
    onUpdate?.(combined());
  }));
  signal.throwIfAborted();
  if (!available.size) throw new Error('No se pudo actualizar el catálogo. Se mantienen las capas de referencia.');
  if(available.size < sources.length) onPartial?.();
  return combined();
}

async function readPage(url: string, params: Record<string, string>, signal: AbortSignal, name: string, timeout?: number) {
  const response = await request(url, params, signal, timeout);
  const data = await response.json().catch(err => {
    if (err instanceof SyntaxError) throw new Error('El WFS de «' + name + '» no devolvió GeoJSON.');
    throw err;
  });
  signal.throwIfAborted();
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features))
    throw new Error('Respuesta WFS no válida para «' + name + '».');
  const received = data.features.length as number;
  const count = Number(data.numberMatched ?? data.totalFeatures ?? NaN);
  const total = Number.isFinite(count) && count >= 0 ? count : undefined;
  for (const item of data.features) cleanProperties(item?.properties);
  return { data, received, total };
}

type QueryOptions = { limit?: number; offset?: number; cql?: string; slim?: boolean };

/** WFS 1.0.0 uses longitude,latitude for EPSG:4326. Always explicitly specify
 * the CRS on BBOX: most parcel sources store projected coordinates (22172).
 * Never combine CQL_FILTER and the separate bbox parameter on GeoServer. */
export async function query(layer: LayerDef, bbox: number[] | null, signal: AbortSignal, options: QueryOptions = {}) {
  const { limit = 1200, offset = 0, cql, slim } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000 || !Number.isSafeInteger(offset) || offset < 0)
    throw new Error('Tamaño de página WFS inválido.');
  const params: Record<string, string> = {
    service: 'WFS', version: '1.0.0', request: 'GetFeature', typeName: layer.typeName,
    outputFormat: 'application/json', srsName: crs, maxFeatures: String(limit),
  };
  if (offset) params.startIndex = String(offset);
  if (layer.parcel) params.sortBy = 'fid_1 A';
  const properties = parcelFields(layer, slim);
  const network = networkByLayer(layer.typeName);
  if (network) params.propertyName = network.fields;
  else if (properties) params.propertyName = properties.join(',');
  const predicates = [layer.predicate, cql].filter(Boolean);
  if (bbox) {
    if (!validBox(bbox)) throw new Error('El encuadre WFS no es válido.');
    if (predicates.length) predicates.push("BBOX(the_geom," + bbox.join(',') + ",'EPSG:4326')");
    else params.bbox = [...bbox, crs].join(',');
  }
  if (predicates.length) params.CQL_FILTER = predicates.map(p => '(' + p + ')').join(' AND ');
  const { data, received, total } = await readPage(layer.url, params, signal, layer.name);
  const partial = total !== undefined ? offset + received < total : received >= limit;
  const features = geojson.readFeatures(data).filter(f => f.getGeometry()) as Feature[];
  for (const feature of features) prepareParcel(feature, !!properties);
  return { features, partial, received, total, missing: received - features.length };
}

export type SearchMode = 'nc' | 'padron' | 'plano';

function searchFilter(mode: SearchMode, raw: string, department?: string) {
  const value = raw.trim();
  if (!/^[0-9.\s/-]+$/.test(value) || value.length > 48 || (department && !/^\d{2}$/.test(department)))
    throw new Error('Usá números y separadores, por ejemplo guiones o espacios.');
  const digits = value.replace(/\D/g, '');
  if (mode === 'nc') {
    if (!/^\d{16}(\d{5})?$/.test(digits)) throw new Error('La nomenclatura debe tener 16 o 21 dígitos.');
    return { code: digits.slice(0, 2), filter: digits };
  }
  // Only digit groups are interpolated, never user text or field identifiers.
  const parts = value.match(/\d+/g) || [];
  const explicit = parts[0]?.length === 2 && parts.length > 1;
  if (mode === 'padron') {
    const local = !!department && !explicit && digits.length <= 7;
    const prefix = local ? department : digits.slice(0, 2);
    const number = local ? digits : digits.slice(2);
    if (!/^\d{1,10}$/.test(number) || (!local && !explicit && digits.length < 8))
      throw new Error('Ingresá el padrón completo con su código, por ejemplo 01-123456.');
    // A rural tax prefix can be the NC department code plus 50, e.g. 68 → 18.
    const code = Number(prefix) > 50 ? String(Number(prefix) - 50).padStart(2, '0') : prefix;
    if (!local && number.length >= 6) return { code, filter: "PADRON = '" + prefix + '-' + number + "'" };
    const prefixes = local ? [prefix, String(Number(prefix) + 50)] : [prefix];
    const candidates = new Set(prefixes.flatMap(p => [
      p + '-' + number, p + '-' + number.padStart(6, '0'), p + '-' + number.padStart(7, '0'),
    ]));
    return { code, filter: "PADRON IN ('" + [...candidates].join("','") + "')" };
  }
  const local = !!department && !explicit && digits.length <= 5;
  const code = local ? department : digits.slice(0, 2);
  const number = explicit ? parts[1] : local ? digits : digits.slice(2);
  const suffix = explicit ? parts[2] : undefined;
  if (!/^\d{1,7}$/.test(number) || parts.length > 3 || (suffix && suffix.length > 3))
    throw new Error('Ingresá el plano con su código, por ejemplo 07-48090 o 06-45160-3.');
  const base = code + '-' + number;
  const filter = suffix ? "NRO_PLANO = '" + base + '-' + suffix + "'"
    : "NRO_PLANO = '" + base + "' OR NRO_PLANO LIKE '" + base + "-%'";
  return { code, filter };
}


type Match = { layer: LayerDef; feature: Feature };
type Progress = (checked: number, total: number) => void;
const pageSize = 100;

// GeoServer accepts a query per typeName. Repeat the same spatially unrestricted
// predicate and explicit public field list for EACH layer. Keep batches small
// enough for proxies and retry a failed group by individual department.
async function ncBatch(layers: LayerDef[], digits: string, signal: AbortSignal, exact = false) {
  const predicate = exact ? "NOMENCLATU = '" + digits + "'" : "NOMENCLATU LIKE '" + digits.slice(0, 16) + "%'";
  const fields = layers.map(l => parcelFields(l)!.join(','));
  const params = {
    service: 'WFS', version: '1.0.0', request: 'GetFeature', outputFormat: 'application/json',
    srsName: crs, maxFeatures: String(pageSize), typeName: layers.map(l => l.typeName).join(','),
    propertyName: layers.length === 1 ? fields[0] : fields.map(f => '(' + f + ')').join(''),
    CQL_FILTER: layers.map(() => '(' + predicate + ')').join(';'),
  };
  const { data, total, received } = await readPage(layers[0].url, params, signal, layers[0].name, 10500);
  const partial = total === undefined ? received >= pageSize : received < total;
  if ((!received && partial) || (total !== undefined && received > total) ||
      (data.numberReturned != null && Number(data.numberReturned) !== received))
    throw new Error('Recuento WFS inconsistente.');
  const matches = (geojson.readFeatures(data) as Feature[]).map(feature => {
    const id = String(feature.getId() ?? '');
    const layer = layers.length === 1 ? layers[0] : layers.find(l => id.startsWith(l.typeName.split(':').pop() + '.'));
    const value = String(feature.get('NOMENCLATU') ?? '').trim();
    if (!layer || !value.startsWith(digits.slice(0, 16)) || (exact && value !== digits))
      throw new Error('Respuesta ajena a la consulta.');
    prepareParcel(feature, true);
    return { layer, feature };
  });
  return { matches, partial, total: total ?? received };
}

async function province(layers: LayerDef[], digits: string, signal: AbortSignal, progress?: Progress) {
  // The map catalog can be partial. Visibility, department switches and the
  // current frame must never reduce the set of official parcel sources.
  const sources = FALLBACK.filter(l => l.parcel).map(l => layers.find(x => x.parcel === l.parcel) ?? l);
  const priority = digits.slice(0, 2);
  sources.sort((a, b) => Number(b.parcel === priority) - Number(a.parcel === priority));
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(26000)]);
  const groups: LayerDef[][] = [];
  for (const layer of sources) {
    const group = groups.find(g => g[0].url === layer.url && g.length < 3);
    if (group) group.push(layer);
    else groups.push([layer]);
  }
  const failed: string[] = [];
  const pages: Awaited<ReturnType<typeof ncBatch>>[] = [];
  const isExact = ({ feature }: Match) => String(feature.get('NOMENCLATU')).trim() === digits;
  let checked = 0;
  progress?.(checked, sources.length);
  async function visit(group: LayerDef[]): Promise<void> {
    signal.throwIfAborted();
    try {
      let page = await ncBatch(group, digits, deadline);
      // A matrix with many units may cut off the requested unit. In that
      // case the bounded prefix page alone cannot establish its absence.
      if (digits.length === 21 && page.partial) {
        const exact = await ncBatch(group, digits, deadline, true);
        if (exact.matches.length) page = exact;
      }
      pages.push(page);
    } catch {
      signal.throwIfAborted();
      if (group.length > 1 && !deadline.aborted) {
        for (const layer of group) await visit([layer]);
        return;
      }
      failed.push(...group.map(l => l.name));
    }
    checked += group.length;
    progress?.(checked, sources.length);
  }
  await Promise.all(Array.from({ length: Math.min(6, groups.length) }, async () => {
    while (groups.length) await visit(groups.shift()!);
  }));
  signal.throwIfAborted();
  const all = pages.flatMap(p => p.matches);
  const exact = digits.length === 21 ? all.filter(isExact) : [];
  // Never offer a different unit when an exact hit has no geometry, or
  // when a department could still contain the exact record.
  const matrix = digits.length === 21 && !exact.length && !!all.length && !failed.length;
  const selected = digits.length === 16 || matrix ? all : exact;
  selected.sort((a, b) => sources.indexOf(a.layer) - sources.indexOf(b.layer));
  const located = selected.filter(m => m.feature.getGeometry());
  const partial = located.length > pageSize || pages.some(p => p.partial && (!exact.length || p.matches.some(isExact)));
  const total = failed.length ? undefined : exact.length || pages.reduce((n, p) => n + p.total, 0);
  return { items: located.slice(0, pageSize), partial, missing: selected.length - located.length,
    matrix, total, failed, sources: sources.length };
}

export async function search(
  layers: LayerDef[], mode: SearchMode, value: string, signal: AbortSignal, department?: string, progress?: Progress,
) {
  const { code, filter } = searchFilter(mode, value, department);
  if (mode === 'nc') return province(layers, filter, signal, progress);
  if (department && department !== code)
    throw new Error('El código ingresado corresponde a otro departamento.');
  const layer = layers.find(item => item.parcel === code);
  if (!layer) throw new Error('Revisá los dos primeros dígitos. No hay parcelario para ese código.');
  const page = await query(layer, null, signal, { limit: pageSize, cql: filter });
  const items = page.features.map(feature => ({ layer, feature }));
  return { items, partial: page.partial, missing: page.missing, matrix: false, total: page.total,
    failed: [] as string[], sources: 1 };
}
