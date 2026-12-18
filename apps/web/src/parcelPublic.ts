import type Feature from 'ol/Feature.js';
import { parcelMetrics } from './parcelCad';
import type { LayerDef } from './wfs';

export const AREA_FIELD = 'SUP_CART_M2';
export const AREA_LABEL = 'Superficie cartográfica (m²)';
export const slimFields = [
  'NOMENCLATU', 'PADRON', 'NRO_PLANO', 'TIPO_PLANO',
  'CALLE', 'NRO_PUERTA', 'DEPARTAMEN', 'DISTRITO', 'ZONA',
];

// GeoServer property names are case-sensitive. These lists follow the published
// DescribeFeatureType schemas, including the older irrigation and Luján sources.
const basic = ['the_geom', 'fid_1', 'fid'];
const main = [...basic, ...slimFields, 'PISO', 'NRO_DPTO', 'BARRIO', 'LOTE', 'MANZANA',
  'PRC_PADRON', 'NOMENCLA_1', 'TRANSF_FOL', 'TRANSF_TOM', 'TRANSF_F_1', 'TRANSF_ASI', 'TRANSF_MAT'];
const rights = [...basic, 'Nomenclatu', 'Padron_ren', 'Departamen', 'Tipo_der_r', 'CC_PP_rieg', 'Uso_riego'];
const related: Record<string, string[]> = {
  parcelas_intervenciones: [...rights, 'delegacion', 'fecha', 'objeto', 'anio', 'Latitud', 'Longitud'],
  parcelario_irrigado_epsg4326: [...basic, 'nomenclatu', 'ZONA'],
  secano: [...basic, 'gid', 'nomenclatu', 'modificaci', 'modifica_1', 'codigo_dep', 'nro_plano', 'observacio', 'nro_mensur'],
  vuturb: [...basic, 'nomenc'],
};
const historical = [...rights, 'Padron_mun', 'Zona', 'Plano_nro', 'Calle', 'Puerta_nro', 'Piso_numer',
  'Dpto_numer', 'Barrio_nom', 'Lote_numer', 'MANZANA', 'NOMENCLA_1', 'Folio_nro', 'Tomo_nro',
  'Folio_real', 'Asiento', 'Matricula_'];

export function parcelFields(layer: LayerDef, slim = false): string[] | undefined {
  const id = layer.typeName.toLowerCase().replace(/^geonode:/, '');
  if (layer.parcel || /^a__lgs_grp_oct_|^lujan\d?$/.test(id)) {
    if (slim) return ['the_geom', ...slimFields];
    // Only published on the 17 regular sources and the first historical Luján layer.
    return /^lujan\d?$|lujan_de_cuyo1$/.test(id) ? main : [...main, 'CUIT_TITUL'];
  }
  if (/^parcelas_(maipu|san_martin)_4326$/.test(id)) return historical;
  return Object.hasOwn(related, id) ? related[id] : undefined;
}

export function isHiddenParcelField(key: string): boolean {
  const k = key.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^(VUT|AVALU|SUPERFIC|SUPEMPAD|SUPTIT|SUPPARC|SUPMENS|CODIGOUSO|CODUSO|USOINMUE|DESCRIPCIO|DESCRUSO)/.test(k)
    || /^(USO|SUP|SHAPEAREA|VALORUNITARIOTIERRA)\d*$/.test(k);
}

export function isParcelFeature(feature: Feature) {
  return feature.get(AREA_FIELD) !== undefined;
}

export function metricsFor(feature: Feature) {
  return parcelMetrics(feature.getGeometry());
}

// Run before any feature reaches the view cache, search, table, report or exports.
// Also handle new layers with a cadastral schema and servers ignoring propertyName.
export function prepareParcel(feature: Feature, parcelSource: boolean) {
  const keys = feature.getKeys();
  if (!parcelSource && !keys.some(k => /^(nomenclat|vut|avaluo|uso_inmueb|codigo_uso)/i.test(k))) return;
  for (const key of keys) {
    if (isHiddenParcelField(key) || key.toUpperCase() === AREA_FIELD) feature.unset(key, true);
  }
  const metrics = metricsFor(feature);
  feature.set(AREA_FIELD, metrics ? Number(metrics.area.toFixed(2)) : null, true);
}
