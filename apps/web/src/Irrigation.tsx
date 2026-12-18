import { useState } from 'react';
import { createEmpty, extend } from 'ol/extent';
import type Feature from 'ol/Feature';
import { Eye, EyeOff, Focus, Table2, X } from 'lucide-react';
import { IRRIGATION_RIGHT_CATEGORIES as categories, irrigationRightFromFeature } from './irrigationRightsStyle';
import { number } from './portalConfig';
export function Irrigation({
  features,
  close,
  hidden,
  hide,
  table,
  zoom,
  leave,
  loading,
  partial,
}: {
  features: Feature[];
  close: () => void;
  hidden: string[];
  hide: (k: string[]) => void;
  table: () => void;
  zoom: (ext: number[]) => void;
  leave: () => void;
  loading: boolean;
  partial: boolean;
}) {
  const [active, setActive] = useState('');
  const keys = categories.map((c) => c.key);
  const rows = categories.map((c) => ({
    ...c,
    subset: features.filter((f) => (irrigationRightFromFeature(f) ?? 'NULL') === c.key),
  }));
  const isolate = (key: string) => hide(keys.filter((k) => k !== key));
  return (
    <section className="drawer">
      <header className="drawer-head">
        <h2>Derechos de riego</h2>
        <button className="icon" onClick={close}>
          <X />
        </button>
      </header>
      <div className="drawer-inner water">
        <p className="note">
          Datos de intervenciones CAM en esta vista. La cobertura de derechos es parcial. También podés consultar
          las capas históricas de Maipú y San Martín en el catálogo.
        </p>
        <div className="heading">
          <h3>
            {loading ? 'Consultando…' : number(features.length) + ' registros' + (partial ? ' · parcial' : '')}
          </h3>
          <button className="link" onClick={() => hide([])}>
            Mostrar todos
          </button>
        </div>
        {rows.map((c) => (
          <div key={c.key}>
            <div className="water-row">
              <button
                className="icon"
                aria-label={'Alternar ' + c.label}
                onClick={() =>
                  hide(hidden.includes(c.key) ? hidden.filter((s) => s !== c.key) : [...hidden, c.key])
                }
              >
                {hidden.includes(c.key) ? <EyeOff /> : <Eye />}
              </button>
              <button
                className="water-item"
                aria-expanded={active === c.key}
                onClick={() => setActive(active === c.key ? '' : c.key)}
              >
                <span className={'pattern ' + c.pattern} style={{ color: c.stroke }} />
                {c.label}
                <b>{number(c.subset.length)}</b>
              </button>
            </div>
            {active === c.key && (
              <div className="actions">
                <button className="link" onClick={() => isolate(c.key)}>
                  Ver solo esta
                </button>
                <button
                  className="icon"
                  title="Acercar"
                  disabled={!c.subset.length}
                  onClick={() => {
                    isolate(c.key);
                    const extent = createEmpty();
                    c.subset.forEach((f) => extend(extent, f.getGeometry()!.getExtent()));
                    zoom(extent);
                  }}
                >
                  <Focus />
                </button>
                <button
                  className="icon"
                  title="Ver tabla"
                  onClick={() => {
                    isolate(c.key);
                    table();
                  }}
                >
                  <Table2 />
                </button>
              </div>
            )}
          </div>
        ))}
        <button className="secondary" onClick={table}>
          <Table2 />
          Abrir tabla
        </button>
        <button className="link" onClick={leave}>
          Salir del mapa temático
        </button>
      </div>
    </section>
  );
}
