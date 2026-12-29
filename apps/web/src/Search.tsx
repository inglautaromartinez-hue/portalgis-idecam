import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Crosshair,
  LocateFixed,
  LoaderCircle,
  MapPin,
  Search as Lens,
  X,
} from 'lucide-react';
import { fromLonLat } from 'ol/proj';
import type OlMap from 'ol/Map';
import { nc, norm, padron, place, title, type Hit } from './portalConfig';
import { searchParcel } from './ideParcel';
import type { LayerDef } from './wfs';
import { incomplete, referenceFor, type Reference } from './NcReference';
import { matches } from './matches';
import { zoomToLayer } from './cartography';
import { systems, type Crs } from './coordinates';
import { parsePoint } from './parsePoint';

const modes = {
  nc: [
    'Nomenclatura',
    'Buscar por nomenclatura catastral',
    'Buscá en toda Mendoza con 16 dígitos para la matriz o 21 para la parcela.',
  ],
  padron: ['Padrón', 'Buscar padrón de Rentas', 'Ingresá el padrón completo o elegí un departamento.'],
  plano: ['Plano', 'Buscar número de plano', 'Por ejemplo, 07-48090 o 06-45160-3.'],
  coords: ['Coordenadas', 'Latitud, longitud', 'Pegá coordenadas decimales o una URL de Google Maps.'],
  visible: [
    'En el mapa',
    'Calle, barrio o atributo visible',
    'La búsqueda incluye las capas visibles en este encuadre.',
  ],
  department: ['Departamento', 'Buscar departamento', 'Elegí un departamento para ir a su extensión.'],
};
type Mode = keyof typeof modes;
interface Props {
  layers: LayerDef[];
  crs: Crs;
  initialNc: string;
  selected?: Hit;
  locateReference: (value: Reference) => void;
  onSearch: () => void;
  hits: Hit[];
  map?: OlMap;
  choose: (h: Hit) => void;
  notify: (s: string) => void;
  onOpen: () => void;
}
export function Search({ layers, hits, map, choose, notify, onOpen, initialNc, selected, locateReference, onSearch, crs }: Props) {
  const [mode, setMode] = useState<Mode>('nc');
  const [department, restrict] = useState('');
  const [q, setQ] = useState(initialNc);
  const [progress, report] = useState('');
  const [open, show] = useState(false);
  const [busy, loading] = useState(false);
  const [message, say] = useState('');
  const [results, display] = useState<Hit[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController>();
  const planar = mode === 'coords' && crs !== '4326';
  const prompt = planar ? 'Este, Norte en metros' : modes[mode][1];
  const help = planar
    ? 'Ingresá Este, Norte en metros (' + systems[crs].name + '). También podés pegar latitud, longitud o un enlace de Google Maps.'
    : modes[mode][2];
  const departments = layers.filter((l) => l.parcel).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const matchesDepartment = departments.filter((d) => norm(d.name + ' ' + d.parcel).includes(norm(q)));
  function reset() {
    request.current?.abort();
    say('');
    report('');
    display([]);
    loading(false);
  }
  function close() {
    request.current?.abort();
    loading(false);
    show(false);
    input.current?.blur();
  }
  // A pick can come from the map, table, link, result list or the arrows in
  // Details. Commit its actual NC before painting, without rewriting a draft.
  useLayoutEffect(() => {
    if (!selected) return;
    close();
    if (mode === 'nc') {
      reset();
      setQ(nc(selected.feature));
    }
  }, [selected, mode]);
  useEffect(() => {
    if (mode === 'coords') say('');
  }, [crs, mode]);
  function edit(value: string) {
    onSearch();
    reset();
    setQ(value);
  }
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!form.current?.contains(e.target as Node)) close();
    }
    function keyboard(e: KeyboardEvent) {
      if (e.key === '/' && !(e.target as HTMLElement).closest('input,select,textarea,button,[contenteditable]')) {
        e.preventDefault();
        input.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keyboard);
    return () => {
      request.current?.abort();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', keyboard);
    };
  }, []);
  function go(l: LayerDef) {
    if (map) {
      onSearch();
      zoomToLayer(map, l);
      close();
      setQ(l.name);
    }
  }
  async function run() {
    reset();
    show(true);
    const c = new AbortController();
    request.current = c;
    if (!q.trim() || !map) return;
    onSearch();
    if (mode === 'department') {
      if (matchesDepartment.length === 1) go(matchesDepartment[0]);
      return;
    }
    if (mode === 'coords') {
      const point = parsePoint(q, crs);
      if (!point) return say(planar
        ? 'Revisá el par Este, Norte y el sistema elegido en la barra inferior.'
        : 'Ingresá latitud, longitud en grados o elegí un sistema en metros en la barra inferior.');
      map.getView().animate({ center: fromLonLat(point), zoom: 18, duration: 450 });
      close();
      notify('Ubicación centrada en el mapa');
      return;
    }
    const target = mode === 'visible' && /^[0-9.\s/-]+$/.test(q) && [16, 21].includes(q.replace(/\D/g, '').length)
      ? 'nc' : mode;
    if (target !== mode) setMode(target);
    if (target === 'visible') {
      const rows = hits.filter((h) => matches(h.feature, { field: '*', op: 'contains', value: q }));
      display(rows.slice(0, 100));
      say(
        rows.length > 100
          ? 'Se muestran las primeras 100 coincidencias.'
          : rows.length
            ? ''
            : 'Sin coincidencias en la vista.',
      );
      return;
    }
    loading(true);
    try {
      const page = await searchParcel(layers, target, q, c.signal, target === 'nc' ? undefined : department || undefined,
        (n, total) => report('Buscando en toda Mendoza · ' + n + '/' + total + ' departamentos'),
        () => report('Verificando la nomenclatura en IDE Mendoza…'));
      if (c.signal.aborted) return;
      const rows = page.items.map((item) => ({ ...item, name: item.layer.name }));
      if (rows.length === 1 && !page.matrix && !page.partial && !page.missing && !page.failed.length) {
        close();
        choose(rows[0]);
        return;
      }
      const ref = target === 'nc' ? referenceFor(q, page) : undefined;
      if (ref) {
        close();
        locateReference(ref);
        return;
      }
      display(rows);
      say(
        [
          page.failed.length ? incomplete(page) : '',
          page.ideFailed ? 'No se pudo comprobar la NC en IDE Mendoza.' : '',
          page.matrix ? 'Sin coincidencia exacta. Estas parcelas comparten la matriz.' : '',
          page.missing ? (page.missing === 1 ? 'Un registro sin geometría en el WFS.' : page.missing + ' registros sin geometría en el WFS.') : '',
          page.partial ? 'Resultados parciales. Refiná la búsqueda.' : '',
          !rows.length && !page.missing && !page.failed.length && !page.partial
            ? target === 'nc'
              ? 'Sin coincidencias en los ' + page.sources + ' WFS parcelarios de Mendoza. La gráfica de Catastro puede tener cambios pendientes de publicación.'
              : 'Sin resultados. Revisá el número y el departamento.'
            : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    } catch (e) {
      if (!c.signal.aborted)
        say(
          e instanceof Error && !(e instanceof TypeError)
            ? e.message
            : 'No se pudo consultar el WFS. Volvé a intentar.',
        );
    } finally {
      if (!c.signal.aborted) loading(false);
    }
  }
  return (
    <form
      ref={form}
      className="search"
      role="search"
      onFocus={() => {
        show(true);
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
    >
      <div className="search-box">
        <label className="mode">
          {mode === 'nc' && q.length >= 16 ? (
            <><span className="nc-long">Nomenclatura</span><span className="nc-short">NC</span></>
          ) : modes[mode][0]} <ChevronDown size={14} />
          <select
            aria-label="Buscar por"
            value={mode}
            onChange={(e) => {
              edit('');
              restrict('');
              setMode(e.target.value as Mode);
              input.current?.focus();
            }}
          >
            {Object.entries(modes).map(([key, [name]]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <input
          ref={input}
          type="text"
          value={q}
          placeholder={mode === 'nc' ? 'Ingresá 16 o 21 dígitos' : prompt}
          aria-label={prompt}
          maxLength={450}
          onChange={(e) => {
            edit(e.target.value);
            show(true);
          }}
          onClick={() => show(true)}
          autoComplete="off"
        />
        {q && (
          <button
            type="button"
            aria-label="Limpiar búsqueda"
            onClick={() => {
              edit('');
              input.current?.focus();
            }}
          >
            <X size={16} />
          </button>
        )}
        <button aria-label="Buscar" className="submit">
          {busy ? <LoaderCircle className="spin" /> : <Lens />}
        </button>
      </div>
      {open && (
        <div className="search-list">
          {(mode === 'plano' || mode === 'padron') && (
            <select
              aria-label="Departamento"
              value={department}
              onChange={(e) => {
                onSearch();
                restrict(e.target.value);
                reset();
              }}
            >
              <option value="">Detectar departamento por código</option>
              {departments.map((l) => (
                <option key={l.id} value={l.parcel}>
                  {l.parcel} · {l.name}
                </option>
              ))}
            </select>
          )}
          <p role="status">
            {busy
              ? progress || 'Consultando el parcelario…'
              : message || (results.length ? results.length + ' coincidencias' : help)}
          </p>
          {mode === 'department' &&
            matchesDepartment.map((d) => (
              <button key={d.id} type="button" onClick={() => go(d)}>
                <MapPin />
                {d.name}
                <ArrowRight />
              </button>
            ))}
          {results.map((h, i) => (
            <button
              type="button"
              key={i}
              onClick={() => {
                close();
                choose(h);
              }}
            >
              <LocateFixed />
              <span>
                {title(h.feature)}
                <small>{[h.name, padron(h.feature), place(h.feature)].filter(Boolean).join(' · ')}</small>
              </span>
              <ArrowRight />
            </button>
          ))}
          {!busy && !q && mode === 'nc' && (
            <div className="quick-modes">
              {(['padron', 'plano', 'department', 'coords'] as Mode[]).map((k) => (
                <button
                  type="button"
                  key={k}
                  onClick={() => {
                    onSearch();
                    setMode(k);
                    input.current?.focus();
                  }}
                >
                  {k === 'coords' ? <Crosshair /> : null}
                  {modes[k][0]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </form>
  );
}
