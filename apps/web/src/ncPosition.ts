import { containsCoordinate } from 'ol/extent.js';
import { faja2 } from './coordinates';
import { MENDOZA } from './portalConfig';
import { FALLBACK } from './wfs';

/** Reference point only. A positional matrix encodes department + east + north
 * in metres. A unit suffix does not change the point or establish a boundary. */
export function ncPosition(raw: string): [number, number] | undefined {
  const value = raw.trim();
  if (value.length > 48 || !/^\d+(?:[.\s/-]+\d+)*$/.test(value)) return;
  const match = /^(\d{2})(2\d{6})([56]\d{6})(?:\d{5})?$/.exec(value.replace(/\D/g, ''));
  if (!match) return;
  const [, code, east, north] = match;
  const bounds = FALLBACK.find((layer) => layer.parcel === code)?.bbox;
  if (!bounds) return;
  const [lon, lat] = faja2.inverse([Number(east), Number(north)]);
  const point: [number, number] = [lon, lat];
  if (containsCoordinate(MENDOZA, point) && containsCoordinate(bounds, point)) return point;
}
