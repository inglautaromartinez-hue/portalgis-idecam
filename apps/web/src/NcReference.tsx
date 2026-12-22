import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import Overlay from 'ol/Overlay.js';
import type OlMap from 'ol/Map.js';
import { fromLonLat } from 'ol/proj.js';
import { ncPosition } from './ncPosition';
import { nc, type Hit } from './portalConfig';
import type { search } from './wfs';

type Page = Awaited<ReturnType<typeof search>> & { ideFailed?: boolean };
export type Reference = {
  digits: string;
  point: [number, number];
  message: string;
  failed: string[];
  alternatives: Hit[];
};

export function incomplete(page: Page) {
  if (page.failed.length === page.sources) return 'Consulta incompleta. No se pudo acceder al parcelario provincial. Volvé a intentar.';
  return 'Consulta incompleta. Faltó verificar ' + page.failed.join(', ') + '. Volvé a intentar.';
}

export function referenceFor(raw: string, page: Page): Reference | undefined {
  // The position comes from the NC itself, even if every WFS is unavailable.
  if (!page.failed.length && !page.matrix && (page.partial || page.items.length)) return;
  const point = ncPosition(raw);
  if (!point) return;
  const digits = raw.replace(/\D/g, '');
  const { failed } = page;
  // province() keeps only exact matches for a 21-digit NC during an outage.
  const alternatives = page.items.map(item => ({ ...item, name: item.layer.name }));
  if (failed.length) {
    const message = failed.length === page.sources
      ? 'No se pudo consultar ningún WFS parcelario.'
      : failed.length === 1
        ? 'Faltó verificar ' + failed[0] + '.'
        : 'Faltó verificar ' + failed.length + ' de ' + page.sources + ' departamentos.';
    return { digits, point, message, failed, alternatives };
  }
  const message = page.matrix
    ? 'El WFS solo encontró otras unidades de la matriz.'
    : page.missing
      ? 'La NC figura en el WFS sin geometría.'
      : 'No se encontró la NC en los ' + page.sources + ' WFS parcelarios.';
  return { digits, point, failed, alternatives,
    message: page.ideFailed ? message + ' No se pudo verificar el respaldo de IDE Mendoza.' : message };
}

export function focusReference(map: OlMap, value: Reference) {
  const view = map.getView();
  view.cancelAnimations();
  view.animate({ center: fromLonLat(value.point), zoom: 18, duration: 370 });
}

// A DOM overlay has no feature, attributes or exportable geometry.
export function NcReference({ map, value, close, choose }: {
  map: OlMap; value: Reference; close: () => void; choose: (hit: Hit) => void;
}) {
  const [element] = useState(() => document.createElement('div'));
  const pending = value.failed.length > 0;
  const optionsLabel = pending ? 'Coincidencias del WFS' : 'Otras unidades de la matriz';
  useEffect(() => {
    const pin = new Overlay({
      element,
      positioning: 'bottom-center',
      position: fromLonLat(value.point),
      stopEvent: true,
      offset: [0, -28],
    });
    map.addOverlay(pin);
    return () => { map.removeOverlay(pin); };
  }, [element, map, value]);
  return createPortal(
    <div className="nc-reference">
      <button aria-label="Cerrar ubicación aproximada" onClick={close}><X size={16} /></button>
      <div role="status">
        <strong>{pending ? 'Consulta incompleta' : 'Ubicación aproximada'}</strong>
        <div>NC {value.digits}</div>
        {pending ? (
          <small title={value.failed.join(', ')}>Ubicación aproximada según la NC. {value.message}</small>
        ) : (
          <small>{value.message} El punto calculado desde la NC no delimita la parcela.</small>
        )}
      </div>
      {value.alternatives.length > 0 && (
        <select aria-label={optionsLabel} value="" onChange={event => {
          const hit = value.alternatives[event.target.selectedIndex - 1];
          if (hit) choose(hit);
        }}>
          <option value="" disabled>{optionsLabel}</option>
          {value.alternatives.map((hit, i) => (
            <option key={i} value={i}>{nc(hit.feature)} · {hit.name}</option>
          ))}
        </select>
      )}
    </div>,
    element,
  );
}
