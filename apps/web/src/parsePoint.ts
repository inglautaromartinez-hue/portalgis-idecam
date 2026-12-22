import { toGeographic, type Crs } from './coordinates';

const decimalPair = /^([+-]?\d+(?:\.\d+)?)°?\s*,\s*([+-]?\d+(?:\.\d+)?)°?$/;
const value = String.raw`([+-]?(?:\d{1,3}(?:\.\d{3})+,\d+|\d+(?:[.,]\d+)?))°?`;
const separatedPair = new RegExp('^' + value + '(?:\\s*;\\s*|\\s+)' + value + '$');

function number(text: string) {
  return Number(text.includes(',') ? text.replaceAll('.', '').replace(',', '.') : text);
}

function geographic(lat: number, lon: number): [number, number] | undefined {
  if (Math.abs(lat) <= 85 && Math.abs(lon) <= 180) return [lon, lat];
}

// A Maps URL always contains geographic coordinates. Prefer an explicit pin
// over the (often displaced) viewport centre and require complete numbers.
function mapsPoint(text: string) {
  const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)(?=$|[!/?&#])/i.exec(text);
  const center = /(?:@|[?&](?:q|ll|query|center)=)\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*\+?(-?\d+(?:\.\d+)?)(?=$|[,!/?&#])/i.exec(text);
  const match = pin || center;
  if (match) return geographic(Number(match[1]), Number(match[2]));
}

/** Return longitude, latitude for OpenLayers. Projected input uses East, North. */
export function parsePoint(raw: string, crs: Crs): [number, number] | undefined {
  const text = raw.trim().replaceAll('−', '-').replace(/%2c/gi, ',').replace(/%20/g, ' ');
  const pair = decimalPair.exec(text) || separatedPair.exec(text);
  if (!pair) return mapsPoint(text);
  const first = number(pair[1]), second = number(pair[2]);
  // Keep pasted latitude/longitude working with a projected display. Never
  // reinterpret a malformed geographic position as metres near the origin.
  if (crs === '4326' || text.includes('°') || Math.abs(first) <= 180 || Math.abs(second) <= 180)
    return geographic(first, second);
  const result = toGeographic(crs, first, second);
  // The same envelope as shared map links prevents swapped northings from
  // centring an Argentine grid in the Atlantic.
  if (result && result[0] >= -74 && result[0] <= -52 && result[1] >= -56 && result[1] <= -21) return result;
}
