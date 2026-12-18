import { lazy, Suspense, useState } from 'react';
import type OlMap from 'ol/Map';
const ParcelTools = lazy(() => import('./ParcelTools'));
import { ChevronLeft, ChevronRight, Copy, Download, Focus, MapPin, Printer, Share2, X } from 'lucide-react';
import GeoJSON from 'ol/format/GeoJSON';
import { getArea, getLength } from 'ol/sphere';
import { getCenter } from 'ol/extent';
import { toLonLat } from 'ol/proj';
import { download, nc, number, padron, place, title, value, type Hit } from './portalConfig';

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
}) {
  const [filter, setFilter] = useState('');
  const { feature: f, name, layer } = items[index];
  const geom = f.getGeometry()!;
  const extent = geom.getExtent();
  const [x, y] = toLonLat(getCenter(extent));
  const polygon = geom.getType().endsWith('Polygon');
  const area = getArea(geom);
  const address = [place(f), value(f, 'DISTRITO', 'Distrito')].filter(Boolean).join(' · ');
  const full = Object.entries(f.getProperties()).filter(
    ([k, v]) => k !== f.getGeometryName() && v != null && String(v).trim() !== '',
  );
  const rawArea = value(f, 'SUPERFICIE');
  const registered = rawArea && Number.isFinite(Number(rawArea)) ? number(Number(rawArea), 2) + ' m²' : rawArea;
  const rows = [
    ['Padrón de Rentas', padron(f)],
    ['Plano', value(f, 'NRO_PLANO', 'PLANO').replace(/-+$/, '')],
    ['Tipo de plano', value(f, 'TIPO_PLANO')],
    ['Superficie del WFS', registered],
    ['Zona', value(f, 'ZONA')],
    ['Uso', value(f, 'DESCRIPCIO', 'Uso_inmueb')],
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
  return (
    <section className="drawer details">
      <header className="drawer-head">
        <h2>{layer.parcel ? 'Ficha parcelaria' : 'Identificación'}</h2>
        <button className="icon" aria-label="Cerrar ficha" onClick={close}>
          <X />
        </button>
      </header>
      <div className="drawer-inner">
        {items.length > 1 && (
          <div className="pager">
            <button
              className="icon"
              aria-label="Anterior"
              onClick={() => pick((index + items.length - 1) % items.length)}
            >
              <ChevronLeft />
            </button>
            {index + 1} de {items.length} objetos
            <button className="icon" aria-label="Siguiente" onClick={() => pick((index + 1) % items.length)}>
              <ChevronRight />
            </button>
          </div>
        )}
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
              <small>Área gráfica</small>
              <b>{area > 10000 ? number(area / 10000, 3) + ' ha' : number(area, 1) + ' m²'}</b>
            </div>
            <div>
              <small>Perímetro</small>
              <b>{number(getLength(geom), 1)} m</b>
            </div>
          </div>
        )}
        <div className="actions">
          <button className="secondary" onClick={zoom}>
            <Focus />
            Centrar
          </button>
          <button
            className="secondary"
            onClick={() =>
              download(
                new GeoJSON().writeFeatures([f], { featureProjection: 'EPSG:3857', dataProjection: 'EPSG:4326' }),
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
