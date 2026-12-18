import { isTaxIdField } from './publicData';
import type Feature from 'ol/Feature';
import { AREA_FIELD } from './parcelPublic';

export type AttributeFilter = { field: string; op: 'equals' | 'contains'; value: string };

function normalize(value: unknown) {
  return String(value).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Identical filtering on the map, in the table and in exports. Keep leading zeroes. */
export function matches(feature: Feature, filter?: AttributeFilter): boolean {
  if (!filter?.field || !filter.value.trim()) return true;
  const expected = normalize(filter.value);
  const exact = filter.op === 'equals';
  function test(key: string) {
    if (isTaxIdField(key)) return false;
    const raw = feature.get(key);
    if (raw == null || key === feature.getGeometryName()) return false;
    if (key === AREA_FIELD && typeof raw === 'number') {
      const query = expected.includes(',') ? expected.replaceAll('.', '').replace(',', '.') : expected;
      return exact ? raw === Number(query) : raw.toFixed(2).includes(query);
    }
    const actual = normalize(raw);
    return exact ? actual === expected : actual.includes(expected);
  }
  return filter.field === '*' ? feature.getKeys().some(test) : test(filter.field);
}
