import { memo } from 'react';
import type Feature from 'ol/Feature';
import type Map from 'ol/Map';
import type SimpleGeometry from 'ol/geom/SimpleGeometry';
import Polygon from 'ol/geom/Polygon';
import MultiPolygon from 'ol/geom/MultiPolygon';
import { toLonLat } from 'ol/proj';
import { getArea, getLength } from 'ol/sphere';
import { areaTest } from './reportArea';
import { reportFields, reportFieldLabel, reportParcelMetrics } from './reportFieldProfiles';
import { isParcelFeature, metricsFor } from './parcelPublic';
import type { ReportBase, ReportMap } from './reportMap';
import css from './reportPrint.css?inline';

export interface ReportProps {
  map: Map;
  layers: { id: string; name: string; features: Feature[]; partial: boolean; color: string; paperColor: string }[];
  selected: { name: string; feature: Feature }[];
  drawings: Feature[];
  measures: Feature[];
  onClose: () => void;
}

export const sections = {
  legend: 'Leyenda', layers: 'Capas activas', measures: 'Mediciones y dibujos',
  coordinates: 'Coordenadas', north: 'Norte', scale: 'Escala gráfica',
  date: 'Fecha y hora', source: 'Fuentes',
};

export interface Settings {
  paper: 'A4' | 'A3';
  landscape: boolean;
  title: string;
  subtitle: string;
  author: string;
  fields: 'recommended' | 'all' | 'none';
  base: ReportBase;
  area: string;
  include: Record<keyof typeof sections, boolean>;
}

export function polygons({ drawings, measures }: ReportProps) {
  return [...drawings, ...measures].flatMap((f, i) => {
    const g = f.getGeometry();
    if (!(g instanceof Polygon || g instanceof MultiPolygon)) return [];
    const name = i < drawings.length ? 'Dibujo ' + (i + 1) : 'Medición ' + (i + 1 - drawings.length);
    return [{ name, g }];
  });
}

function number(n: number, digits = 2) {
  return n.toLocaleString('es-AR', { maximumFractionDigits: digits });
}

function attributes(feature: Feature, name: string, fields: Settings['fields']) {
  const keys = feature.getKeys().filter(k => k !== feature.getGeometryName());
  const chosen = reportFields(name, keys, fields, isParcelFeature(feature));
  return chosen.map(key => {
    const raw = feature.get(key);
    return <span className="field" key={key}><b>{reportFieldLabel(key)}</b> {String(raw ?? '—')}</span>;
  });
}

const parcelCrs = 'POSGAR 2007 / Argentina 2 (EPSG:5344)';

function GeometrySummary({ feature }: { feature: Feature }) {
  const geometry = feature.getGeometry();
  if (!geometry?.getType().endsWith('Polygon')) return null;
  if (isParcelFeature(feature)) return <p className="geometry">
    {reportParcelMetrics(metricsFor(feature))}<br/><small>{parcelCrs}</small>
  </p>;
  return <p className="geometry">
    Área gráfica {number(getArea(geometry))} m² · Perímetro {number(getLength(geometry))} m
  </p>;
}

function Measurements({ list, title, coords }: { list: Feature[]; title: string; coords: boolean }) {
  return <>{list.slice(0, 100).map((feature, i) => {
    const g = feature.getGeometry() as SimpleGeometry;
    if (!g) return null;
    const type = g.getType();
    const polygon = type.endsWith('Polygon');
    const point = type.endsWith('Point');
    const raw = g.getCoordinates()!;
    const lines: number[][][] = type === 'MultiPolygon' ? raw.flat()
      : type === 'Polygon' || type === 'MultiLineString' ? raw : type === 'Point' ? [[raw]] : [raw];
    const total = lines.reduce((n, line) => n + line.length - Number(polygon), 0);
    const vertices: { xy: number[]; part: string; index: number }[] = [];
    if (coords) for (let j = 0; j < lines.length && vertices.length < 200; j++) {
      const line = lines[j];
      for (let k = 0; k < line.length - Number(polygon) && vertices.length < 200; k++) {
        vertices.push({ xy: line[k], part: lines.length > 1 ? (j + 1) + '.' : '', index: k + 1 });
      }
    }
    return <article key={i}>
      <h3>{title} {i + 1} · {polygon ? 'Polígono' : point ? 'Punto' : 'Línea'}</h3>
      <p>{polygon && <>Superficie {number(getArea(g))} m² ({number(getArea(g) / 10000, 4)} ha) · </>}
        {!point && <>{polygon ? 'Perímetro' : 'Longitud'} {number(getLength(g))} m · </>}
        {total} {total === 1 ? 'vértice' : 'vértices'}
        {coords && total > 200 && ' · Se muestran los primeros 200 vértices.'}
      </p>
      {coords && <table>
        <thead><tr><th>Vértice</th><th>Longitud</th><th>Latitud</th><th>X (3857)</th><th>Y (3857)</th></tr></thead>
        <tbody>{vertices.map(({xy, part, index}, k) => {
          const [lon,lat] = toLonLat(xy);
          return <tr key={k}><td>{part}{index}</td><td>{lon.toFixed(6)}</td><td>{lat.toFixed(6)}</td>
            <td>{xy[0].toFixed(2)}</td><td>{xy[1].toFixed(2)}</td></tr>;
        })}</tbody>
      </table>}
    </article>;
  })}
  {list.length > 100 && <p>Se muestran los primeros 100 de {list.length} elementos.</p>}</>;
}

function Intersections({ props, capture, settings }: DocumentProps) {
  const area = polygons(props).find(p => p.name === settings.area);
  const tests = (area?.g instanceof MultiPolygon ? area.g.getPolygons() : [area?.g || capture.area]).map(areaTest);
  const layers = props.layers.map(layer => ({
    ...layer, features: layer.features.filter(f => tests.some(test => test(f.getGeometry()))),
  })).filter(layer => layer.features.length);
  return <>
    <h2>Intersecciones · {area?.name || 'Encuadre del mapa'}</h2>
    <p>Se incluyen los elementos cargados que tocan el límite o se superponen con el área, según los filtros activos.
      {area && ' El resultado puede omitir sectores del polígono fuera de la vista.'}</p>
    {!layers.length && <p>Sin coincidencias en los datos cargados.</p>}
    {layers.map(({ name, id, features }) => <article key={id}>
      <h3>{name} · {features.length} {features.length === 1 ? 'elemento' : 'elementos'}</h3>
      {features.length > 300 && <p>Se muestran los primeros 300 elementos.</p>}
      {features.some(isParcelFeature) && <p>Medidas de la parcela completa en {parcelCrs}.</p>}
      <ol>{features.slice(0, 300).map((f,i) => <li key={i}>
        {attributes(f, name, settings.fields)}
        {isParcelFeature(f) && <p>{reportParcelMetrics(metricsFor(f))}</p>}
      </li>)}</ol>
    </article>)}
  </>;
}

type DocumentProps = { props: ReportProps; capture: ReportMap; settings: Settings; when: string };

export const ReportDocument = memo(function ReportDocument(data: DocumentProps) {
  const { capture, props, settings: s, when } = data;
  const { layers, selected, measures, drawings } = props;
  const { include } = s;
  const { size, image, widthMeters, location, bounds } = capture;
  const edges = s.paper === 'A4' ? [210, 297] : [297, 420];
  const [width, height] = s.landscape ? edges.reverse() : edges;
  const split = image && selected.length === 1 && s.fields === 'recommended' && s.landscape;
  const available = split ? (width - 24) * .67 : width - 24;
  const mapWidth = Math.min(available, (height - (include.coordinates ? 106 : 78)) * size[0] / size[1]);
  const unit = 10 ** Math.floor(Math.log10(widthMeters / 5));
  const length = unit * ([5, 2, 1].find(v => v * unit <= widthMeters / 5) || 1);
  const partial = layers.filter(layer => layer.partial);
  const angle = capture.rotation * 180 / Math.PI;
  return <>
    <style>{css}{`@page { size: ${s.paper} ${s.landscape ? 'landscape' : 'portrait'}; margin: 12mm }
      @media screen { main { max-width: ${width - 24}mm } }`}</style>
    <main>
      <header>
        <div><strong>IDECAM · PORTAL GIS</strong><h1>{s.title || 'Informe cartográfico'}</h1>{s.subtitle && <p>{s.subtitle}</p>}</div>
        <div className="signature">{s.author && <b>{s.author}</b>}{include.date && <p>{when}</p>}</div>
      </header>
      <div className={split ? 'lead' : undefined}>
      <div>
      {image && <figure>
        <div className="chart" style={{ width: mapWidth + 'mm' }}>
          <img src={image} alt="Mapa del área de consulta" />
          {include.north && <span className="north" style={{transform: 'rotate(' + angle + 'deg)'}}>N
            <svg viewBox="0 0 20 22" width="20" height="22"><path d="M10 1 2 20l8-4 8 4Z" fill="white" stroke="currentColor"/><path d="M10 1 2 20l8-4Z" fill="currentColor"/></svg>
          </span>}
          {include.scale && <span className="scale" style={{width: (100 * length / widthMeters) + '%'}}>
            {length >= 1000 ? number(length / 1000) + ' km' : number(length, 3) + ' m'}
          </span>}
        </div>
        <figcaption>{capture.credit}{include.scale && ' · Escala aproximada en el centro 1:' + number(widthMeters * 1000 / mapWidth, 0) + ' al imprimir al 100 %'}</figcaption>
      </figure>}
      {capture.warning && <p className="warning">{capture.warning}</p>}
      {partial.length > 0 && <p className="warning">Cobertura parcial en {partial.map(l => l.name).join(', ')}. Puede haber elementos sin representar.</p>}
      {image && include.legend && layers.length > 0 && <section className="key">
        {layers.map(l => <span key={l.id}><i style={{borderColor: capture.paper ? l.paperColor : l.color}} />{l.name}</span>)}
      </section>}
      </div>
      {s.fields !== 'none' && selected.length > 0 && <section className="selection">
        <h2>Identificación</h2>
        {selected.map(({name,feature},i) => <article key={i}><h3>{name}</h3>
          <GeometrySummary feature={feature}/>
          <div className="attributes">{attributes(feature, name, s.fields)}</div>
        </article>)}
      </section>}
      </div>
      {include.coordinates && <>
        <h2>Referencia espacial</h2>
        <p>Centro (longitud, latitud) · {location.map(c => c.toFixed(6)).join(', ')} · Zoom {number(capture.zoom)}</p>
        <p>Envolvente (oeste, sur, este, norte) · {bounds.map(c => c.toFixed(6)).join(', ')} · WGS 84 (EPSG:4326)</p>
      </>}
      {include.layers && layers.length > 0 && <>
        <h2>Capas activas</h2>
        <table><thead><tr><th>Capa</th><th>Elementos cargados</th><th>Cobertura</th></tr></thead>
          <tbody>{layers.map(l => <tr key={l.id}><td>{l.name}</td><td>{l.features.length}</td><td>{l.partial ? 'Parcial' : 'Vista actual'}</td></tr>)}</tbody>
        </table>
      </>}
      {include.measures && measures.length + drawings.length > 0 && <>
        <h2>Mediciones y dibujos</h2>
        <p>Valores geodésicos aproximados.{include.coordinates && ' Longitud y latitud en WGS 84. X e Y en Web Mercator (EPSG:3857).'}</p>
        <Measurements title="Medición" list={measures} coords={include.coordinates} />
        <Measurements title="Dibujo" list={drawings} coords={include.coordinates} />
      </>}
      {s.fields !== 'none' && s.area !== 'none' && <Intersections {...data} />}
      <footer>{include.source && <span>Fuentes WFS · IDECAM{layers.some(l => l.id.startsWith('ign:')) && ' · IGN'}</span>}
        <span>Documento de consulta · Las mediciones son orientativas.</span></footer>
    </main>
  </>;
});
