import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import Overlay from 'ol/Overlay.js';
import type OlMap from 'ol/Map.js';
import { fromLonLat } from 'ol/proj.js';
import { ncPosition } from './ncPosition';
import { nc, type Hit } from './portalConfig';
import type { search } from './wfs';

type Page = Awaited<ReturnType<typeof search>>;
export type Reference = {
  digits: string;
  point: [number, number];
  message: string;
  alternatives: Hit[];
};

export function incomplete(page: Page) {
  if (page.failed.length === page.sources) return 'Consulta incompleta. No se pudo acceder al parcelario provincial. Volvé a intentar.';
  return 'Consulta incompleta. Faltó verificar ' + page.failed.join(', ') + '. Volvé a intentar.';
}

export function referenceFor(raw: string, page: Page): Reference | undefined {
  // A different unit may share the matrix. It is never the requested parcel.
  // For a truncated list of siblings, province() also queries the exact NC.
  if (page.failed.length || (!page.matrix && (page.partial || page.items.length))) return;
  const point = ncPosition(raw);
  if (!point) return;
  const message = page.matrix
    ? 'El WFS solo encontró otras unidades de la matriz.'
    : page.missing
      ? 'La NC figura en el WFS sin geometría.'
      : 'No se encontró la NC en los ' + page.sources + ' WFS parcelarios.';
  const alternatives = page.matrix ? page.items.map(item => ({ ...item, name: item.layer.name })) : [];
  return { digits: raw.replace(/\D/g, ''), point, message, alternatives };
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
        <strong>Ubicación aproximada</strong>
        <div>NC {value.digits}</div>
        <small>{value.message} El punto calculado desde la NC no delimita la parcela.</small>
      </div>
      {value.alternatives.length > 0 && (
        <select aria-label="Otras unidades de la matriz" value="" onChange={event => {
          const hit = value.alternatives[event.target.selectedIndex - 1];
          if (hit) choose(hit);
        }}>
          <option value="" disabled>Otras unidades de la matriz</option>
          {value.alternatives.map((hit, i) => (
            <option key={i} value={i}>{nc(hit.feature)} · {hit.name}</option>
          ))}
        </select>
      )}
    </div>,
    element,
  );
}
