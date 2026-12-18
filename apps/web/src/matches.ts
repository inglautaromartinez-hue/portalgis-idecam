import type Feature from 'ol/Feature';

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
    const raw = feature.get(key);
    if (raw == null || key === feature.getGeometryName()) return false;
    const actual = normalize(raw);
    return exact ? actual === expected : actual.includes(expected);
  }
  return filter.field === '*' ? feature.getKeys().some(test) : test(filter.field);
}
