import type Feature from 'ol/Feature.js';
import GeoJSON from 'ol/format/GeoJSON.js';

// Match CUIT_TITUL, C.U.I.T. del titular, titular_cuit and common aliases,
// without stripping unrelated words such as "circuito".
export function isTaxIdField(key: string) {
  return /(?:^|[^a-z]|titular|tit|nro|num|numero|propietario)c[\W_]*u[\W_]*i[\W_]*[tl]/i.test(key);
}

// Only touch plain GeoJSON properties, never an OpenLayers geometry or its id.
export function cleanProperties(value: unknown) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (isTaxIdField(key)) delete (value as Record<string, unknown>)[key];
    else if (child && typeof child === 'object') cleanProperties(child);
  }
}

const format = new GeoJSON();
export function publicGeoJSON(features: Feature[]) {
  const data = format.writeFeaturesObject(features, { featureProjection: 'EPSG:3857', dataProjection: 'EPSG:4326' });
  return JSON.stringify(data, (key, value) => isTaxIdField(key) ? undefined : value);
}
