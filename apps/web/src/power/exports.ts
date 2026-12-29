import { nameOfNetwork, scenarios } from './config';
import type { PowerResult, PowerRow, Parcel } from './compute';

export const caution = 'Franjas orientativas. No acreditan una servidumbre ni su ausencia.';
export const asNumber = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 });
export const range = (a: number, b: number) => asNumber(a) === asNumber(b) ? asNumber(a) : asNumber(a) + '–' + asNumber(b);
export const width = (r: PowerRow, factor = 1) => range(factor * r.minHalfWidth!, factor * r.maxHalfWidth!) + ' m';
export const studyTitle = (r: PowerResult) => r.affected ?
  (r.complete && !r.unknownNear ? 'Superficie de cruce estimada' : 'Cruce estimado parcial') :
  r.status === 'INDETERMINATE' ? 'Resultado indeterminado' : 'Sin cruce de referencia';
export const areaLabel = (r: PowerResult) => r.affected && !r.areaMax ? 'Contacto en el límite' : range(r.areaMin, r.areaMax) + ' m²';
export const warning = (r: PowerResult) => [
  !r.complete && 'Consulta incompleta. Faltan datos de ' + (r.failedSources.map(nameOfNetwork).join(', ') || 'la red') + '.',
  r.unknownNear > 0 && 'Hay tramos sin ancho verificable en el entorno.',
  r.medium === 'compact' && 'El escenario compacto contempla la diferencia entre 5,20 y 5,30 m.',
].filter(Boolean).join(' ');

export function studyExport(kind: 'csv' | 'geojson', digits: string, parcel: Parcel, result: PowerResult) {
  const info = {
    nc: digits, estado: result.status, completo: result.complete, escenario: scenarios[result.medium],
    metodo: result.method, fecha: result.queriedAt, advertencia: [warning(result), caution].filter(Boolean).join(' '),
    union_min_m2: result.affected ? result.areaMin : null, union_max_m2: result.affected ? result.areaMax : null,
  };
  const fields = (r: PowerRow) => ({
    fuente: nameOfNetwork(r.source), tramo: r.sourceId, operador: r.operator, tension_kv: r.voltage,
    lado_min_m: r.minHalfWidth, lado_max_m: r.maxHalfWidth,
    ancho_min_m: r.minHalfWidth! * 2, ancho_max_m: r.maxHalfWidth! * 2,
    tramo_min_m2: r.areaMin, tramo_max_m2: r.areaMax,
  });
  if (kind === 'geojson') {
    const features = [{ ...parcel, properties: { ...info, tipo: 'parcela' } }];
    if (result.overlapMin) features.push({ ...result.overlapMin, properties: { ...info, tipo: 'cruce_minimo' } });
    if (result.overlapMax) features.push({ ...result.overlapMax, properties: { ...info, tipo: 'cruce_maximo' } });
    const lines = result.view.lines.features.map(line => ({
      ...line, properties: { ...info, tipo: 'tramo', ...fields(line.properties) },
    }));
    return JSON.stringify({ type: 'FeatureCollection', features: [...features, ...lines] });
  }
  const clean = (v: unknown) => {
    const text = String(v ?? '');
    return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
  };
  const rows = result.view.rows.map(r => ({ ...info, ...fields(r) }));
  const content = rows.length ? rows : [info];
  return '\ufeff' + [Object.keys(content[0]), ...content.map(r => Object.values(r))]
    .map(row => row.map(clean).join(',')).join('\r\n') + '\r\n';
}
