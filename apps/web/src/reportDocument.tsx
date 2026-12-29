import type { Study } from './power/usePowerStudy';
import { scenarios, nameOfNetwork } from './power/config';
import { areaLabel, asNumber, caution, warning, studyTitle, width as bandWidth } from './power/exports';
import { memo } from 'react';
import type Feature from 'ol/Feature';
import type Map from 'ol/Map';
import type SimpleGeometry from 'ol/geom/SimpleGeometry';
import Polygon from 'ol/geom/Polygon';
import MultiPolygon from 'ol/geom/MultiPolygon';
import { toLonLat } from 'ol/proj';
import { getArea, getLength } from 'ol/sphere';
import { systems, type Crs } from './coordinates';
import { corners, frameRows, parcelRows, projectedVertex, reportCrs, reportSymbols, formatSide, type PlanarCrs } from './reportCoordinates';
import { maxOffsetMm, type VertexMode } from './reportSides';
import { areaTest } from './reportArea';
import { reportFields, reportFieldLabel, reportParcelMetrics } from './reportFieldProfiles';
import { isParcelFeature, metricsFor } from './parcelPublic';
import type { ReportBase, ReportMap } from './reportMap';
import css from './reportPrint.css?inline';

export interface ReportProps {
  study?: Study;
  map: Map;
  crs: Crs;
  layers: { id: string; name: string; features: Feature[]; partial: boolean; color: string; paperColor: string }[];
  selected: { name: string; feature: Feature }[];
  drawings: Feature[];
  measures: Feature[];
  onClose: () => void;
}

export const sections = {
  legend: 'Leyenda', layers: 'Capas activas', measures: 'Mediciones y dibujos',
  coordinates: 'Coordenadas y cotas', north: 'Norte', scale: 'Escala gráfica',
  date: 'Fecha y hora', source: 'Fuentes',
};

export interface Settings {
  paper: 'A4' | 'A3';
  landscape: boolean;
  vertices: VertexMode;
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

const fixedMetres = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const parcelCrs = 'POSGAR 2007 / Argentina 2 (EPSG:5344)';

function GeometrySummary({ feature }: { feature: Feature }) {
  const geometry = feature.getGeometry();
  if (!geometry?.getType().endsWith('Polygon')) return null;
  if (isParcelFeature(feature)) {
    const metrics = metricsFor(feature);
    if (!metrics) return <p className="geometry">{reportParcelMetrics(metrics)}</p>;
    return <div className="geometry">
      <div className="parcel-measures">
        <span>Superficie cartográfica <b>{fixedMetres.format(metrics.area)} m²</b></span>
        <span>Perímetro <b>{fixedMetres.format(metrics.perimeter)} m</b></span>
      </div>
      <small>{parcelCrs}</small>
    </div>;
  }
  return <p className="geometry">
    Área gráfica {number(getArea(geometry))} m² · Perímetro {number(getLength(geometry))} m
  </p>;
}

function ParcelTable({ parcel }: { parcel: ReturnType<typeof parcelRows> }) {
  return <table className="parcel-coordinates">
    <caption>Vértices y cotas de la parcela</caption>
    <thead><tr><th>Desde</th><th>Este (m)</th><th>Norte (m)</th><th>Hasta</th><th>Cota (m)</th></tr></thead>
    <tbody>{parcel.rows.map(({ label, value, to, length }) => <tr key={label}>
      <td>{label}</td><td>{value?.first ?? '—'}</td><td>{value?.second ?? '—'}</td>
      <td>{to}</td><td>{formatSide(length)}</td>
    </tr>)}</tbody>
  </table>;
}

function Reference({ capture, parcel, crs }: {
  capture: ReportMap; parcel?: ReturnType<typeof parcelRows>; crs: PlanarCrs;
}) {
  const frame = frameRows(capture.area, crs);
  const rows = [...frame, ...(parcel?.rows ?? [])];
  const warning = rows.find(row => row.value?.warning)?.value?.warning;
  const compact = parcel && parcel.rows.length > 0 && parcel.total <= 6;
  return <section className="reference">
    <h2>Coordenadas planas <span>{systems[crs].name} · EPSG:{crs}</span></h2>
    <div className={compact ? 'coordinate-pair' : ''}>
      <table className="frame-coordinates">
        <caption>Esquinas del encuadre</caption>
        <thead><tr><th>Vértice</th><th>Este (m)</th><th>Norte (m)</th></tr></thead>
        <tbody>{frame.map(({ label, value }) => <tr key={label}>
          <td>{label}</td><td>{value?.first ?? '—'}</td><td>{value?.second ?? '—'}</td>
        </tr>)}</tbody>
      </table>
      {parcel && (parcel.rows.length
        ? <ParcelTable parcel={parcel} />
        : <p>La geometría de la parcela no permite obtener sus vértices.</p>)}
    </div>
    {parcel?.total ? <p>Coordenadas del vértice inicial de cada lado. Cotas cartográficas en POSGAR 2007, faja 2 (EPSG:5344).
      {parcel.total < parcel.originalTotal && <> Se muestran {parcel.total} lados a partir de {parcel.originalTotal} vértices originales
        (desvío máximo admitido de {maxOffsetMm} mm). Superficie y perímetro según la geometría completa.</>}
      {!parcel.simple && ' P indica la parte y A el anillo. Cada anillo cierra en su propio V1.'}</p> : null}
    {rows.some(row => !row.value) && <p className="warning">Los guiones indican coordenadas que no se pudieron transformar.</p>}
    {warning && <p className="warning">{warning}</p>}
    <p>WGS 84 (EPSG:4326) · Centro (lon, lat) {capture.location.map(c => c.toFixed(6)).join(', ')} · Zoom {number(capture.zoom)}
      <wbr/> · Envolvente (oeste, sur, este, norte) {capture.bounds.map(c => c.toFixed(6)).join(', ')}</p>
  </section>;
}

function Measurements({ list, title, coords, crs }: { list: Feature[]; title: string; coords: boolean; crs: PlanarCrs }) {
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
        <thead><tr><th>Vértice</th><th>Longitud</th><th>Latitud</th><th>Este (m)</th><th>Norte (m)</th></tr></thead>
        <tbody>{vertices.map(({xy, part, index}, k) => {
          const [lon,lat] = toLonLat(xy);
          const value = projectedVertex(crs, xy);
          return <tr key={k}><td>{part}{index}</td><td>{lon.toFixed(6)}</td><td>{lat.toFixed(6)}</td>
            <td>{value?.first ?? '—'}</td><td>{value?.second ?? '—'}</td></tr>;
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
  const power = props.study?.result;
  const { size, image, widthMeters } = capture;
  const crs = reportCrs(props.crs);
  const feature = selected.find(item => isParcelFeature(item.feature))?.feature;
  const parcel = include.coordinates && feature ? parcelRows(feature.getGeometry(), crs, s.vertices) : undefined;
  const edges = s.paper === 'A4' ? [210, 297] : [297, 420];
  const [width, height] = s.landscape ? edges.reverse() : edges;
  const split = image && selected.length === 1 && s.fields === 'recommended' && s.landscape;
  // Leave room for the A–D markers straddling the edges of the printed frame.
  const available = (width - 24) * (split ? .67 : 1) - (include.coordinates ? 6 : 0);
  const extraRows = Math.min(2, Math.max(0, (parcel?.total ?? 0) - 4));
  const reserve = include.coordinates ? 126 + 5 * extraRows : 78;
  const mapWidth = Math.min(available, (height - reserve) * size[0] / size[1]);
  const marks = parcel && image ? reportSymbols(parcel, capture.area, mapWidth) : undefined;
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
        <div className="chart" style={{ width: mapWidth + 'mm', '--map-mm': 'calc(100cqw / ' + mapWidth + ')' } as React.CSSProperties}>
          <img src={image} alt="Mapa del área de consulta" />
          {include.coordinates && corners.map(([id, label]) =>
            <span key={id} className={'corner corner-' + id} title={label}>{id}</span>)}
          {marks && <svg className="dimension-lines" viewBox={'0 0 ' + mapWidth + ' ' + marks.height}
            preserveAspectRatio="none" aria-hidden="true">
            {marks.dimensions.map(({ mid, x, y, label }) => <g key={label}>
              <line x1={mid.x} y1={mid.y} x2={x} y2={y} stroke="white" strokeWidth=".75"/>
              <line x1={mid.x} y1={mid.y} x2={x} y2={y} stroke="#083533" strokeWidth=".32"/>
              <circle cx={mid.x} cy={mid.y} r=".5" stroke="white" strokeWidth=".2" fill="#083533" />
            </g>)}
          </svg>}
          {marks?.dimensions.map(({ label, x, y, text }) =>
            <span className="dimension-label" key={label} title={label}
              style={{ left: (100 * x / mapWidth) + '%', top: (100 * y / marks.height) + '%' }}>{text}</span>)}
          {marks?.vertices.map(({ label, left, top, dx, dy }) =>
            <span className="vertex-mark" key={label} style={{ left: left + '%', top: top + '%' }}>
              <b style={{ left: 'calc(' + dx + ' * var(--map-mm))', top: 'calc(' + dy + ' * var(--map-mm))' }}>{label}</b>
            </span>)}
          {include.north && <span className="north" style={{transform: 'rotate(' + angle + 'deg)'}}>N
            <svg viewBox="0 0 20 22" width="20" height="22"><path d="M10 1 2 20l8-4 8 4Z" fill="white" stroke="currentColor"/><path d="M10 1 2 20l8-4Z" fill="currentColor"/></svg>
          </span>}
          {include.scale && <span className="scale" style={{width: (100 * length / widthMeters) + '%'}}>
            {length >= 1000 ? number(length / 1000) + ' km' : number(length, 3) + ' m'}
          </span>}
        </div>
        <figcaption>{capture.credit}{include.scale && ' · Escala aprox. 1:' + number(widthMeters * 1000 / mapWidth, 0) + ' al 100 %'}</figcaption>
      </figure>}
      {capture.warning && <p className="warning">{capture.warning}</p>}
      {partial.length > 0 && <p className="warning">Cobertura parcial en {partial.map(l => l.name).join(', ')}. Puede haber elementos sin representar.</p>}
      {image && include.legend && layers.length > 0 && <section className="key">
        {feature && <span><i className="selection-key" />Parcela seleccionada</span>}
        {!!power?.affected && <span><i style={{borderColor:'#be3909', background:'#ffc182'}} />Franja de referencia</span>}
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
      {include.coordinates && <Reference capture={capture} parcel={parcel} crs={crs} />}
      {props.study && <section>
        <h2>Redes eléctricas · Franjas de referencia</h2>
        {power ? <>
          <p><strong>{studyTitle(power)}{power.affected > 0 && ' · ' + areaLabel(power)}</strong>
            {' · Media tensión · ' + scenarios[power.medium]}</p>
          {warning(power) && <p className="warning">{warning(power)}</p>}
          {power.view.rows.length > 0 && <table>
            <thead><tr><th>Red</th><th>Tensión</th><th>Por lado</th><th>Ancho total</th></tr></thead>
            <tbody>{power.view.rows.map((r,i) => <tr key={i}>
              <td>{nameOfNetwork(r.source)}</td><td>{asNumber(r.voltage!)} kV</td>
              <td>{bandWidth(r)}</td><td>{bandWidth(r,2)}</td>
            </tr>)}</tbody>
          </table>}
          <p>Se consideran las cuatro redes, incluso las ocultas. Las franjas se recortan a la parcela y se calcula la superficie geodésica sin duplicar superposiciones. {image && !!power.affected && 'El cruce estimado se indica en naranja.'}</p>
        </> : <p className="warning">{props.study.error || 'Consulta pendiente'}</p>}
        <p>{caution}</p>
      </section>}
      {include.layers && layers.length > 0 && <>
        <h2>Capas activas</h2>
        <table><thead><tr><th>Capa</th><th>Elementos cargados</th><th>Cobertura</th></tr></thead>
          <tbody>{layers.map(l => <tr key={l.id}><td>{l.name}</td><td>{l.features.length}</td><td>{l.partial ? 'Parcial' : 'Vista actual'}</td></tr>)}</tbody>
        </table>
      </>}
      {include.measures && measures.length + drawings.length > 0 && <>
        <h2>Mediciones y dibujos</h2>
        <p>Valores geodésicos aproximados.{include.coordinates && ' Longitud y latitud en WGS 84. Este y Norte en ' + systems[crs].name + ' (EPSG:' + crs + ').'}</p>
        <Measurements title="Medición" list={measures} coords={include.coordinates} crs={crs} />
        <Measurements title="Dibujo" list={drawings} coords={include.coordinates} crs={crs} />
      </>}
      {s.fields !== 'none' && s.area !== 'none' && <Intersections {...data} />}
      <footer>{include.source && <span>Fuentes · IDECAM{feature?.get('FUENTE') === 'IDE Mendoza' && ' · Parcela de IDE Mendoza'}{layers.some(l => l.id.startsWith('ign:')) && ' · IGN'}</span>}
        <span className="disclaimer">Documento de consulta · Los valores planimétricos consignados están sujetos a la precisión de la cartografía de origen.</span></footer>
    </main>
  </>;
});
