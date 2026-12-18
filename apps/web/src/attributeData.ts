import { isTaxIdField } from './publicData';
import type Feature from 'ol/Feature';
import { AREA_FIELD } from './parcelPublic';

export interface AttributeRow { feature: Feature; name: string }
const collator = new Intl.Collator('es-AR', { numeric: true, sensitivity: 'base' });

const priority = ['NOMENCLATU', 'PADRON', 'PADRON_REN', AREA_FIELD, 'NRO_PLANO', 'DEPARTAMEN', 'DISTRITO', 'CALLE', 'NRO_PUERTA'];
export function columns(rows: AttributeRow[]) {
  const keys = new Set<string>();
  for (const { feature } of rows) {
    for (const key of feature.getKeys()) {
      if (key !== feature.getGeometryName() && !isTaxIdField(key)) keys.add(key);
    }
  }
  const rank = (key: string) => {
    const index = priority.indexOf(key.toUpperCase());
    return index < 0 ? priority.length : index;
  };
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

/** Values come from GeoJSON. Never coerce empty strings, nulls or codes to zero. */
export function numeric(value: unknown): number | null {
  if (typeof value === 'string' && /^[-+]?(?:\d+[.,]?\d*|[.,]\d+)$/.test(value.trim())) {
    value = Number(value.replace(',', '.'));
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Compare identifiers as text: 21-digit nomenclaturas exceed Number.MAX_SAFE_INTEGER. */
export function compareValues(x: unknown, y: unknown) {
  const n = numeric(x), m = numeric(y);
  if (n !== null && m !== null && Math.abs(n) <= Number.MAX_SAFE_INTEGER && Math.abs(m) <= Number.MAX_SAFE_INTEGER) {
    return n - m;
  }
  return collator.compare(String(x), String(y));
}

export function aggregate(rows: AttributeRow[], field: string, measure: string) {
  const groups = new Map<string | null, { label: string | null; count: number; valid: number; sum: number }>();
  for (const { feature } of rows) {
    const label = String(feature.get(field) ?? '').trim() || null;
    const group = groups.get(label) ?? { label, count: 0, valid: 0, sum: 0 };
    group.count++;
    const value = measure ? numeric(feature.get(measure)) : null;
    if (value !== null) {
      group.valid++;
      group.sum += value;
    }
    groups.set(label, group);
  }
  return [...groups.values()].map(({ label, count, valid, sum }) => ({
    label, count, valid, sum: valid ? sum : null, avg: valid ? sum / valid : null,
  })).sort((a, b) => b.count - a.count || collator.compare(a.label ?? '', b.label ?? ''));
}

export function csv(lines: unknown[][]) {
  const cell = (value: unknown) => {
    const text = String(value ?? '');
    // Quote every field and neutralize spreadsheet formulas, including padded ones.
    const guard = typeof value === 'string' && /^(?:[\r\n\t]|\s*[=+@\-])/u.test(text) ? "'" : '';
    return '"' + guard + text.replaceAll('"', '""') + '"';
  };
  return '\uFEFF' + lines.map(line => line.map(cell).join(';')).join('\r\n');
}
