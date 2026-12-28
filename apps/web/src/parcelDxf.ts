import type { Ring } from './parcelCad';
import templates from './dxfTemplates.json';

type Point = [number, number];
const decimal = (x: number) => x.toFixed(4);
const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];

// A short WFS segment may collapse at the precision of the vertex CSV.
// Do not export a duplicate closing vertex or a zero-length CAD segment.
function pointsOf({ vertices }: Ring) {
  const points: Point[] = [];
  for (const { east, north } of vertices) {
    if (!Number.isFinite(east) || !Number.isFinite(north) || Math.max(Math.abs(east), Math.abs(north)) >= 1e9)
      throw new Error('Coordenadas fuera de rango para exportar a DXF.');
    const point: Point = [Number(decimal(east)), Number(decimal(north))];
    if (!points.length || !same(point, points[points.length - 1])) points.push(point);
  }
  if (points.length && same(points[0], points[points.length - 1])) points.pop();
  let twiceArea = 0;
  for (let i = 2; i < points.length; i++) {
    const [x, y] = points[0], [a, b] = points[i - 1], [c, d] = points[i];
    twiceArea += (a - x) * (d - y) - (b - y) * (c - x);
  }
  if (points.length < 3 || !twiceArea) throw new Error('Contorno sin superficie para exportar a DXF.');
  return points;
}

// The complete model/paper space records, dictionaries and style references
// are generated together by scripts/dxf_templates.py, without a runtime API.
export function parcelDxf(rings: Ring[], version: keyof typeof templates = 'R2000'): string {
  if (!rings.length) throw new Error('La parcela no tiene contornos.');
  const template = templates[version];
  const layers = new Map<string, string>();
  const entities: string[] = [];
  let next = 0x100; // all handles in the templates are below this value
  const handle = () => (next++).toString(16).toUpperCase();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const ring of rings) {
    const { part, index } = ring;
    if (!Number.isSafeInteger(part) || part < 1 || !Number.isSafeInteger(index) || index < 0)
      throw new Error('Identificador de contorno inválido.');
    const name = 'PARTE_' + part + (index ? '_INTERIOR_' + index : '_EXTERIOR');
    if (!layers.has(name))
      layers.set(name, template.layer.replace('{handle}', handle()).replace('{name}', name));
    const points = pointsOf(ring);
    for (const [x, y] of points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    if (version === 'R12') {
      // R12 has no LWPOLYLINE, owner pointers, subclass markers or INSUNITS.
      const record = (type: string) => `0\n${type}\n5\n${handle()}\n8\n${name}\n`;
      entities.push(record('POLYLINE'), '66\n1\n10\n0.0\n20\n0.0\n30\n0.0\n70\n1\n');
      // A zero vertex flag is implicit. Writing it resets the polyline's
      // closed bit in the FreeCAD 1.0 legacy importer.
      for (const [x, y] of points)
        entities.push(record('VERTEX'), `10\n${decimal(x)}\n20\n${decimal(y)}\n30\n0.0\n`);
      entities.push(record('SEQEND'));
    } else {
      entities.push(
        `0\nLWPOLYLINE\n5\n${handle()}\n330\n${template.model}\n100\nAcDbEntity\n8\n${name}\n`,
        `100\nAcDbPolyline\n90\n${points.length}\n70\n1\n`,
      );
      for (const [x, y] of points) entities.push(`10\n${decimal(x)}\n20\n${decimal(y)}\n`);
    }
  }
  // Zoom to the actual survey grid coordinates. Never translate the geometry.
  const span = Math.max(maxX - minX, maxY - minY, 0.01);
  const pad = span * 0.15;
  const fields: Record<string, string> = {
    minX: decimal(minX), minY: decimal(minY), maxX: decimal(maxX), maxY: decimal(maxY),
    lowX: decimal(minX - pad), lowY: decimal(minY - pad),
    highX: decimal(maxX + pad), highY: decimal(maxY + pad),
    centerX: decimal((minX + maxX) / 2), centerY: decimal((minY + maxY) / 2),
    height: decimal(span + 2 * pad),
    count: String(2 + layers.size), // layer 0 and Defpoints already exist
    layers: Array.from(layers.values()).join(''),
    entities: entities.join(''),
    next: next.toString(16).toUpperCase(),
  };
  return template.records.join('').replace(/\{(\w+)\}/g, (_, key) => {
    if (!Object.hasOwn(fields, key)) throw new Error('Plantilla DXF incompleta.');
    return fields[key];
  }).replaceAll('\n', '\r\n');
}
