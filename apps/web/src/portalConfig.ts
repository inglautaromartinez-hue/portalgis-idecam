import type Feature from 'ol/Feature';
import type { LayerDef } from './wfs';
import type { AttributeFilter } from './matches';

export const PARCELS = 'parcelas';
export const RIGHTS = 'geonode:parcelas_intervenciones';
export const WATER = 'geonode:red_riego_actual_4326';
export const DISTRICTS = 'geonode:distritos_mendoza_epsg4326';
export const DEPARTMENTS = 'geonode:DEPARTAMENTOS_4326';
export const START = [-68.84725, -32.88982];
export const START_ZOOM = 17.3;
export const MENDOZA = [-70.63, -37.58, -66.43, -31.97];
export const MIN_PARCEL_ZOOM = 13;
export const BASES = {
  satellite: {
    name: 'Satélite',
    attribution: 'Esri · World Imagery',
    url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  },
  streets: {
    name: 'Calles',
    attribution: '© OpenStreetMap contributors',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  },
  light: { name: 'Técnico', attribution: 'Fondo técnico', url: '' },
  hybrid: {
    name: 'Híbrido',
    attribution: '© Google Maps',
    url: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
  },
} as const;
export type Base = keyof typeof BASES;
export type Row = { feature: Feature; name: string };
export type Hit = Row & { layer: LayerDef };
export type Panel = 'measure' | 'draw' | 'report' | 'info' | 'help' | 'water' | 'table' | 'share' | null;
export type Display = {
  wms?: boolean;
  color?: string;
  opacity?: number;
  filter?: AttributeFilter;
  label?: string;
};
export type Displays = Record<string, Display>;
export const keyOf = (layer: LayerDef) => (layer.parcel ? PARCELS : layer.id);
export const colors: Record<string, string> = {
  'Límites y territorio': '#feaa52',
  Servicios: '#cd82ec',
  Irrigación: '#3fa9ff',
  Infraestructura: '#ff7759',
  'Intervenciones CAM': '#ffbd50',
  IDECAM: '#3f92ff',
  IGN: '#c4bd52',
  Históricas: '#b08c77',
};
export const layerColor = (layer: LayerDef, base: Base) =>
  layer.parcel
    ? base === 'light' || base === 'streets'
      ? '#007e76'
      : '#80f8eb'
    : (layer.color ?? colors[layer.group] ?? '#EC858D');
export const norm = (v: unknown) =>
  String(v ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
export const number = (n: number, digits = 0) => n.toLocaleString('es-AR', { maximumFractionDigits: digits });
export const value = (f: Feature, ...fields: string[]) => {
  for (const field of fields) {
    const v = f.get(field);
    if (v != null && String(v).trim()) return String(v).trim();
  }
  return '';
};
export const nc = (f: Feature) =>
  value(f, 'NOMENCLATU', 'Nomenclatu', 'nomenclatu', 'NOMENCLATURA', 'NOMENCLA', 'NOMENCLAT');
export const padron = (f: Feature) => value(f, 'PADRON', 'Padron_ren', 'padron_ren', 'PADRON_REN');
export const place = (f: Feature) =>
  [value(f, 'CALLE', 'Calle'), value(f, 'NRO_PUERTA', 'Puerta_nro').replace(/^0+/, '')].filter(Boolean).join(' ');
export const title = (f: Feature) =>
  nc(f) ||
  value(f, 'NOMBRE', 'nombre', 'Nombre', 'nam', 'DISTRITO', 'DEPARTAMEN', 'objeto', 'ZONA') ||
  String(f.getId() ?? 'Objeto sin nombre');
export function download(data: string, filename: string) {
  const url = URL.createObjectURL(new Blob([data], { type: 'application/geo+json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
export function readLink(hash: string) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const [lon, lat, z] = String(p.get('map') ?? '')
    .split(',')
    .map(Number);
  const valid = lon >= -74 && lon <= -52 && lat >= -56 && lat <= -21 && z >= 4 && z <= 22;
  const base = p.get('base') as Base;
  const selected = p.get('nc') ?? '';
  return {
    center: valid ? [lon, lat] : START,
    zoom: valid ? z : START_ZOOM,
    base: Object.hasOwn(BASES, base) ? base : ('satellite' as Base),
    selected: /^\d{16}(\d{5})?$/.test(selected) ? selected : '',
    ids: p.has('layers') ? [...new Set(p.getAll('layers').filter(Boolean))].slice(0, 40) : [PARCELS],
    label: ['PADRON', 'NOMENCLATU', 'NRO_PLANO'].find((l) => l === p.get('label')) || '',
    departments:
      p
        .get('deps')
        ?.split(',')
        .filter((x) => /^\d\d$/.test(x)) ?? [],
  };
}
