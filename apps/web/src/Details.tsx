import { lazy, Suspense, useState } from 'react';
import type OlMap from 'ol/Map';
const ParcelTools = lazy(() => import('./ParcelTools'));
import { ChevronLeft, ChevronRight, Copy, Download, Focus, MapPin, Printer, Share2, X } from 'lucide-react';
import { isTaxIdField, publicGeoJSON } from './publicData';
import { getArea, getLength } from 'ol/sphere';
import { getCenter } from 'ol/extent';
import { toLonLat } from 'ol/proj';
import { download, nc, number, padron, place, title, value, type Hit } from './portalConfig';

import { AREA_FIELD, isParcelFeature, metricsFor } from './parcelPublic';

const fixed = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function Details({
  map,
  notify,
  items,
  index,
  pick,
  zoom,
  close,
  copy,
  share,
  report,
  boundary,
  networkStudy,
  power,
}: {
  map: OlMap;
  notify: (message: string) => void;
  items: Hit[];
  index: number;
  pick: (i: number) => void;
  zoom: () => void;
  close: () => void;
  copy: (v: string) => void;
  share: () => void;
  report: () => void;
  boundary: boolean;
  networkStudy?: React.ReactNode;
  power?: boolean;
}) {
  const [filter, setFilter] = useState('');
  const { feature: f, name, layer } = items[index];
  const geom = f.getGeometry()!;
  const extent = geom.getExtent();
  const [x, y] = toLonLat(getCenter(extent));
  const polygon = geom.getType().endsWith('Polygon');
  const parcel = isParcelFeature(f);
  const measures = parcel ? metricsFor(f) : undefined;
  const area = parcel ? measures?.area : getArea(geom);
  const length = parcel ? measures?.perimeter : getLength(geom);
  const address = [place(f), value(f, 'DISTRITO', 'Distrito')].filter(Boolean).join(' · ');
  const full = Object.entries(f.getProperties()).filter(
    ([k, v]) => k !== f.getGeometryName() && !isTaxIdField(k) && k !== AREA_FIELD && v != null && String(v).trim() !== '',
  );
  const rows = [
    ['Padrón de Rentas', padron(f)],
    ['Plano', value(f, 'NRO_PLANO', 'PLANO').replace(/-+$/, '')],
    ['Tipo de plano', value(f, 'TIPO_PLANO')],
    ['Zona', value(f, 'ZONA')],
    ['Barrio', value(f, 'BARRIO')],
    ['Manzana', value(f, 'MANZANA')],
    ['Lote', value(f, 'LOTE')],
    ['Derecho de riego', value(f, 'Tipo_der_r', 'Concesion')],
  ].filter(([, v]) => v);
  function field(k: string, v: string) {
    return (
      <div key={k}>
        <dt>{k}</dt>
        <dd>
          {v}
          {k.includes('Padrón') && (
            <button onClick={() => copy(v)} aria-label="Copiar padrón">
              <Copy size={13} />
            </button>
          )}
        </dd>
      </div>
    );
  }
  const pager = items.length > 1 && (
    <div className="pager">
      <button
        className="icon"
        aria-label="Anterior"
        onClick={() => pick((index + items.length - 1) % items.length)}
      >
        <ChevronLeft />
      </button>
      {index + 1} de {items.length}{!power && ' objetos'}
      <button className="icon" aria-label="Siguiente" onClick={() => pick((index + 1) % items.length)}>
        <ChevronRight />
      </button>
    </div>
  );
  return (
    <section className="drawer details">
      <header className="drawer-head">
        <h2>{layer.parcel ? 'Ficha parcelaria' : 'Identificación'}</h2>
        {power && pager}
        <button className="icon" aria-label="Cerrar ficha" onClick={close}>
          <X />
        </button>
      </header>
      <div className="drawer-inner">
        {!power && pager}
        {boundary && (
          <p className="warning">
            Selección cerca de un límite o con superposición. Verificá la geometría resaltada.
          </p>
        )}
        <div className="kicker">
          <MapPin size={15} />
          {name}
        </div>
        <div className="nc">
          <strong>{title(f)}</strong>
          <button className="icon" aria-label="Copiar identificación" onClick={() => copy(title(f))}>
            <Copy />
          </button>
        </div>
        {address && <p className="address">{address}</p>}
        {polygon && (
          <div className="figures">
            <div>
              <small>{parcel ? 'Superficie cartográfica' : 'Área gráfica'}</small>
              <b>{area == null ? 'Sin cálculo' : fixed.format(area) + ' m²'}</b>
              {area != null && area >= 10000 && <small>{number(area / 10000, 4)} ha</small>}
            </div>
            <div>
              <small>Perímetro</small>
              <b>{length == null ? 'Sin cálculo' : fixed.format(length) + ' m'}</b>
            </div>
          </div>
        )}
        {networkStudy}
        <div className="actions">
          <button className="secondary" onClick={zoom}>
            <Focus />
            Centrar
          </button>
          <button
            className="secondary"
            onClick={() =>
              download(
                publicGeoJSON([f]),
                (nc(f) || 'seleccion') + '.geojson',
              )
            }
          >
            <Download />
            GeoJSON
          </button>
          <button className="icon" title="Compartir ubicación" aria-label="Compartir ubicación" onClick={share}>
            <Share2 />
          </button>
        </div>
        {polygon && layer.parcel && (
          <Suspense fallback={<small>Preparando herramientas…</small>}>
            <ParcelTools
              key={String(f.getId() ?? nc(f))}
              map={map}
              feature={f}
              name={nc(f) || 'parcela'}
              notify={notify}
            />
          </Suspense>
        )}
        <dl>{rows.map(([k, v]) => field(k, v))}</dl>
        <details open={!layer.parcel}>
          <summary>Todos los atributos ({full.length})</summary>
          <input placeholder="Filtrar atributos" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <dl>
            {full
              .filter(([k]) => k.toLowerCase().includes(filter.toLowerCase()))
              .map(([k, v]) => field(k, String(v)))}
          </dl>
        </details>
        <a
          className="external"
          rel="noopener noreferrer"
          target="_blank"
          href={'https://www.google.com/maps?q=' + y + ',' + x}
        >
          <MapPin />
          Abrir el centro en Google Maps
        </a>
        <p className="note">
          {parcel && 'Superficie y perímetro calculados sobre el polígono en POSGAR 2007 / Argentina 2 (EPSG:5344). '}
          Las medidas gráficas son aproximadas. Verificá la mensura y los antecedentes catastrales.
        </p>
      </div>
      <footer>
        <button className="primary" onClick={report}>
          <Printer />
          Preparar informe
        </button>
      </footer>
    </section>
  );
}
