import type Feature from 'ol/Feature.js';
import { cleanProperties, publicGeoJSON } from './publicData';
import GeoJSON from 'ol/format/GeoJSON.js';
import type Geometry from 'ol/geom/Geometry.js';
import type SimpleGeometry from 'ol/geom/SimpleGeometry.js';
import { toLonLat } from 'ol/proj.js';
import { getArea, getDistance, getLength } from 'ol/sphere.js';

const format = new GeoJSON();
const projections = { featureProjection: 'EPSG:3857', dataProjection: 'EPSG:4326' };
const decimal = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const length = (m: number) => m < 1000 ? decimal.format(m) + ' m' : decimal.format(m / 1000) + ' km';
const area = (m: number) => m < 10000 ? decimal.format(m) + ' m²' : decimal.format(m / 10000) + ' ha';

export function summary(geometry: Geometry, drawing = false) {
  const type = geometry.getType();
  const polygon = type.endsWith('Polygon');
  const point = type.endsWith('Point');
  const coords = (geometry as SimpleGeometry).getCoordinates()!;
  const paths: number[][][] = type === 'MultiPolygon' ? coords.flat()
    : type === 'Point' ? [[coords]] : type === 'Polygon' || type === 'MultiLineString' ? coords : [coords];
  const path = paths[paths.length - 1];
  // Draw adds a moving pointer and, after the first move, a closing vertex to polygons.
  const closed = polygon && (!drawing || path.length > 2);
  const count = paths.reduce((sum, line) => sum + line.length - Number(closed), 0) - Number(drawing && !point);
  const i = path.length - 1 - Number(closed);
  const [lon, lat] = toLonLat(path[i]);
  const coord = lat.toFixed(6) + ', ' + lon.toFixed(6);
  const distance = !point ? length(getLength(geometry)) : '';
  const same = i > 0 && path[i][0] === path[i-1][0] && path[i][1] === path[i-1][1];
  const j = drawing && same ? i-1 : i;
  const segment = !point && j > 0 ? length(getDistance(toLonLat(path[j-1]), toLonLat(path[j]))) : '';
  return {
    count, coord, segment,
    perimeter: polygon ? distance : '',
    primary: point ? coord : polygon ? area(getArea(geometry)) : distance,
    label: point ? 'Latitud, longitud' : polygon ? 'Superficie' : 'Distancia',
  };
}

export function serialize(features: Feature[]) {
  return publicGeoJSON(features);
}

export function download(source: Feature[], measure: boolean) {
  const blob = new Blob([serialize(source)], { type: 'application/geo+json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = (measure ? 'mediciones' : 'digitalizacion') + '_portalgis_idecam.geojson';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

// Read local files only. Reject incomplete or malformed collections before changing the source.
export function readLocal(text: string, existing: Feature[]): Feature[] {
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error('El archivo no contiene JSON válido.'); }
  const invalid = () => new Error('Revisá las geometrías del archivo GeoJSON.');
  const expected = () => new Error('Usá GeoJSON con longitud y latitud en WGS 84.');
  if (!data?.type) throw invalid();
  if (data.crs && !/(4326|CRS84)$/i.test(data.crs.properties?.name)) throw expected();
  const items = data.type === 'FeatureCollection' ? data.features : [data];
  if (!Array.isArray(items) || !items.length) throw invalid();
  if (items.length > 1000) throw new Error('Importá hasta 1.000 objetos por vez.');
  const ids = new Set(existing.map(f => f.getId()).filter(id => id !== undefined).map(String));
  let points = 0;
  let dimensions = 0;
  function validate(type: string, coordinates: unknown): void {
    if (!Array.isArray(coordinates) || !coordinates.length) throw invalid();
    if (type === 'Point') {
      if (coordinates.length < 2 || coordinates.length > 4 || !coordinates.every(Number.isFinite)) throw invalid();
      if (dimensions && dimensions !== coordinates.length) throw invalid();
      dimensions = coordinates.length;
      if (Math.abs(coordinates[0]) > 180 || Math.abs(coordinates[1]) > 85.05113) throw expected();
      if (++points > 75000) throw new Error('Importá hasta 75.000 vértices por vez.');
    } else if (type === 'LineString' || type === 'MultiPoint') {
      if (type === 'LineString' && coordinates.length < 2) throw invalid();
      for (const c of coordinates) validate('Point', c);
    } else if (type === 'MultiLineString' || type === 'Polygon') {
      for (const line of coordinates) {
        validate('LineString', line);
        if (type === 'Polygon' && (line.length < 4 || line[0][0] !== line.at(-1)[0] || line[0][1] !== line.at(-1)[1])) {
          throw new Error('El archivo tiene un polígono sin cerrar.');
        }
      }
    } else if (type === 'MultiPolygon') {
      for (const polygon of coordinates) validate('Polygon', polygon);
    } else throw invalid();
  }
  for (const item of items) {
    dimensions = 0;
    const geometry = item?.type === 'Feature' ? item.geometry : item;
    validate(geometry?.type, geometry?.coordinates);
    const props = item.properties;
    cleanProperties(props);
    if (props != null && (typeof props !== 'object' || Array.isArray(props) ||
      ['geometry', '__proto__', 'constructor', 'prototype'].some(key => Object.hasOwn(props, key)))) {
      throw new Error('El archivo contiene nombres de atributos reservados.');
    }
    if (item.id !== undefined) {
      if (typeof item.id !== 'string' && typeof item.id !== 'number') throw invalid();
      if (Object.hasOwn(Object.prototype, String(item.id))) throw invalid();
      if (ids.has(String(item.id))) throw new Error('Ya existe un objeto con el mismo identificador.');
      ids.add(String(item.id));
    }
  }
  const features = format.readFeatures(data, projections);
  if (!features.every(f => f.getGeometry()?.getExtent().every(Number.isFinite))) throw invalid();
  return features;
}
