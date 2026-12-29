import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Copy, Crosshair, TriangleAlert } from 'lucide-react';
import type OlMap from 'ol/Map';
import { unByKey } from 'ol/Observable';
import { toLonLat } from 'ol/proj';
import { isCrs, readCoordinates, systems, type Crs } from './coordinates';
import './coordinateBar.css';

const groups: { name: string; codes: Crs[] }[] = [
  { name: 'Gauss-Krüger · Argentina', codes: ['5344', '5343', '5345', '22172', '22182', '22192'] },
  { name: 'Otros sistemas proyectados', codes: ['32719', '3857'] },
  { name: 'Geográficas', codes: ['4326'] },
];

interface Props {
  map?: OlMap;
  crs: Crs;
  onChange: (crs: Crs) => void;
  copy: (text: string) => void;
}

export function CoordinateBar({ map, crs, onChange, copy }: Props) {
  const [point, setPoint] = useState<number[]>();
  const latest = useRef('');
  const value = point && readCoordinates(crs, point[0], point[1]);
  const geographic = crs === '4326';
  const name = systems[crs].name;
  const order = geographic ? 'Latitud, longitud en grados decimales' : 'Este, Norte en metros';

  // Keep high-frequency cursor events local to the footer. Selecting a new
  // CRS reprojects the same position, without resetting the map or its data.
  useLayoutEffect(() => {
    if (!map) return;
    let frame = 0;
    const center = () => {
      cancelAnimationFrame(frame);
      const c = map.getView().getCenter();
      if (c) setPoint(toLonLat(c));
    };
    center();
    const move = map.on('pointermove', e => {
      if (e.dragging || ('pointerType' in e.originalEvent && e.originalEvent.pointerType === 'touch')) return;
      const coordinate = e.coordinate;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setPoint(toLonLat(coordinate)));
    });
    const end = map.on('moveend', center);
    return () => {
      cancelAnimationFrame(frame);
      unByKey([move, end]);
    };
  }, [map]);

  useLayoutEffect(() => { latest.current = value?.copy ?? ''; }, [value?.copy]);
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== 'c' || e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey ||
          (e.target instanceof Element && !e.target.closest('.coord-bar') &&
            e.target.closest('input,textarea,select,button,dialog,[contenteditable]')) ||
          !map?.getViewport().matches(':hover') || !latest.current) return;
      e.preventDefault();
      copy(latest.current);
    }
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [map, copy]);

  return (
    <div className="coord-bar">
      <button type="button" className="coord-readout" aria-label="Copiar coordenadas" aria-keyshortcuts="C"
        disabled={!value} title={order + ' · Copiar con clic o tecla C'}
        onClick={() => value && copy(value.copy)}>
        <Crosshair className="coord-aim" />
        {value ? <>
          <span><b>{geographic ? 'Lat' : 'E'}</b> {value.first}</span>
          <span><b>{geographic ? 'Lon' : 'N'}</b> {value.second}</span>
          {!geographic && <b>m</b>}
          <Copy className="coord-copy" />
        </> : 'Sin coordenadas'}
      </button>
      <div className="coord-picker">
        {value?.warning && <span title={value.warning} className="coord-warning" role="img" aria-label={value.warning}>
          <TriangleAlert />
        </span>}
        <label title={name + ' · EPSG:' + crs + ' · ' + order}>
          <span className="coord-name">{name}</span>
          <span className="coord-code">EPSG:{crs}</span>
          <ChevronDown size={14} />
          <select value={crs} aria-label="Sistema de referencia de coordenadas" onChange={event => {
            const code = event.target.value;
            if (isCrs(code)) onChange(code);
          }}>
            {groups.map(group => <optgroup key={group.name} label={group.name}>
              {group.codes.map(code => <option key={code} value={code}>
                {systems[code].name} · EPSG:{code}
              </option>)}
            </optgroup>)}
          </select>
        </label>
      </div>
    </div>
  );
}
