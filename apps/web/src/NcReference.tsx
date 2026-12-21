import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import Overlay from 'ol/Overlay';
import type OlMap from 'ol/Map';
import { fromLonLat } from 'ol/proj';
import { ncPosition } from './ncPosition';
import type { search } from './wfs';

type Page = Awaited<ReturnType<typeof search>>;
export type Reference = { digits: string; point: [number, number]; message: string };

export function incomplete(page: Page) {
  if (page.failed.length === page.sources) return 'Consulta incompleta. No se pudo acceder al parcelario provincial. Volvé a intentar.';
  return 'Consulta incompleta. Faltó verificar ' + page.failed.join(', ') + '. Volvé a intentar.';
}

export function referenceFor(raw: string, page: Page): Reference | undefined {
  if (page.failed.length || page.items.length || page.matrix || page.partial) return;
  const point = ncPosition(raw);
  if (!point) return;
  const message = page.missing
    ? 'La NC figura sin geometría en el WFS.'
    : 'Sin coincidencias en los ' + page.sources + ' WFS parcelarios.';
  return { digits: raw.replace(/\D/g, ''), point, message };
}

// A DOM overlay has no feature, attributes or exportable geometry.
export function NcReference({ map, value, close }: { map: OlMap; value: Reference; close: () => void }) {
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
        <small>{value.message}</small>
      </div>
    </div>,
    element,
  );
}
