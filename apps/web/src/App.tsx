import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  CircleHelp,
  Copy,
  Expand,
  Home,
  Layers3,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Minus,
  Moon,
  MousePointer2,
  PencilRuler,
  Plus,
  Printer,
  RefreshCw,
  Ruler,
  Share2,
  Sun,
  X,
} from 'lucide-react';
import { fromLonLat, toLonLat, transformExtent } from 'ol/proj';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import { getCenter, intersects } from 'ol/extent';
import { unByKey } from 'ol/Observable';
import type { BaseQuality } from './baseTiles';
import { makeMap, fit, zoomToLayer, type Engine } from './cartography';
import {
  BASES,
  DEPARTMENTS,
  MIN_PARCEL_ZOOM,
  PARCELS,
  START,
  START_ZOOM,
  RIGHTS,
  WATER,
  keyOf,
  layerColor,
  nc,
  number,
  padron,
  readLink,
  title,
  type Display,
  type Displays,
  type Hit,
  type Panel,
} from './portalConfig';
import { useLayers } from './useLayers';
import { choosePrimaryIdentifyCandidate } from './identifySelection';
import { irrigationRightFromFeature } from './irrigationRightsStyle';
import { matches } from './matches';
import { searchParcel } from './ideParcel';
import { query, FALLBACK, type LayerDef } from './wfs';
import type { Frame } from './viewport';
import { NcReference, focusReference, incomplete, referenceFor, type Reference } from './NcReference';
import { CoordinateBar } from './CoordinateBar';
import { chooseCrs, preferenceKey, type Crs } from './coordinates';
import { Search } from './Search';
import { Layers } from './Layers';
import { Details } from './Details';
import { Irrigation } from './Irrigation';

import { MapPresets } from './power/MapPresets';
import { usePowerStudy } from './power/usePowerStudy';
import { usePowerContext } from './power/context';
import { networksPreset, writeWorkspace, type Workspace } from './power/session';
import './power/power.css';

const StudyPanel = lazy(() => import('./power/StudyPanel'));
const Report = lazy(() => import('./Report'));
const Sketch = lazy(() => import('./Sketch'));
const Attributes = lazy(() => import('./Attributes'));
const link = readLink(location.hash);
const mobileMedia = matchMedia('(max-width:760px)');
const tools = [
  ['measure', 'Medir', Ruler],
  ['draw', 'Dibujar', PencilRuler],
  ['report', 'Informe', Printer],
] as const;
function initialCrs() {
  let saved: string | null = null;
  try { saved = localStorage.getItem(preferenceKey); } catch {}
  return chooseCrs(new URLSearchParams(location.hash.slice(1)).get('crs'), saved);
}
function initialTheme() {
  try {
    return localStorage.getItem('portalgis-theme') === 'dark';
  } catch {
    return false;
  }
}

export function App() {
  const target = useRef<HTMLDivElement>(null);
  const [crs, setCrs] = useState<Crs>(initialCrs);
  function changeCrs(code: Crs) {
    setCrs(code);
    try { localStorage.setItem(preferenceKey, code); } catch {}
    // An explicit change on a shared view should survive a reload of that URL.
    const params = new URLSearchParams(location.hash.slice(1));
    if (params.has('crs')) {
      params.set('crs', code);
      history.replaceState(history.state, '', '#' + params);
    }
  }
  const hint = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<Engine>();
  const map = engine?.map;
  const [mobile, setMobile] = useState(mobileMedia.matches);
  const [workspace, showLayers] = useState(!mobile);
  const [dark, theme] = useState(initialTheme);
  const [panel, open] = useState<Panel>(null);
  const [base, setBase] = useState(link.base);
  const [bare, peek] = useState(false);
  const [frame, setFrame] = useState<Frame>();
  const [revision, refresh] = useState(0);
  const [notice, notify] = useState('');
  const [ids, setIds] = useState(link.ids);
  const [departments, setDepartments] = useState(link.departments);
  const [prefs, setPrefs] = useState<Displays>({ [PARCELS]: { label: link.label } });
  const [previous, setPrevious] = useState<string[]>();
  const [hidden, hide] = useState<string[]>([]);
  const [tableId, table] = useState(PARCELS);
  const [selected, selection] = useState<Hit[]>([]);
  const [index, selectIndex] = useState(0);
  const [boundary, warn] = useState(false);
  const [finding, setFinding] = useState(false);
  const identification = useRef<AbortController>();
  const pendingPick = useRef<Event>();
  const linkedSearch = useRef<AbortController>();
  const [reference, markReference] = useState<Reference>();
  const [linkStatus, setLinkStatus] = useState('');
  const [shareUrl, share] = useState('');
  const [baseQuality, setBaseQuality] = useState<BaseQuality>('native');
  const [baseAttempt, reloadBase] = useState(0);
  const [tracking, track] = useState(false);
  const water = !!previous;
  const [beforePower, setBeforePower] = useState<Workspace | undefined>(() =>
    link.power ? { ids: [PARCELS], departments: [], prefs: {} } : undefined);
  const power = !!beforePower;
  const [medium, setMedium] = useState(link.scenario);
  const { catalogue, active, state, raw, filtered, grouped } = useLayers(
    frame,
    ids,
    departments,
    prefs,
    hidden,
    revision,
  );
  const group = grouped.find((g) => g.id === tableId);
  const parcels = grouped.find((g) => g.id === PARCELS);
  const busy = grouped.some((g) => g.loading);
  const draw = panel === 'draw' || panel === 'measure';
  const current = selected[index];
  const study = usePowerStudy(map, power ? current : undefined, medium, revision, bare);
  const context = usePowerContext(map, ids, prefs, grouped, power && !bare, revision);
  const hits = useMemo(
    () =>
      active.flatMap((layer) =>
        (filtered[layer.id]?.features ?? []).map((feature) => ({ feature, name: layer.name, layer })),
      ),
    [active, filtered],
  );
  const rows = useMemo(
    () =>
      group?.defs.flatMap((layer) =>
        (raw[layer.id]?.features ?? [])
          .filter((f) => layer.id !== RIGHTS || !hidden.includes(irrigationRightFromFeature(f) ?? 'NULL'))
          .map((feature) => ({ feature, name: layer.name, layer })),
      ) ?? [],
    [raw, group, hidden],
  );
  const update = (id: string, d: Display) => setPrefs((s) => ({ ...s, [id]: { ...s[id], ...d } }));
  const cancel = useCallback(() => {
    pendingPick.current = undefined;
    identification.current?.abort();
    setFinding(false);
  }, []);
  const discardReference = useCallback(() => {
    linkedSearch.current?.abort();
    setLinkStatus('');
    markReference(undefined);
  }, []);
  const clear = useCallback(() => {
    cancel();
    discardReference();
    selection((items) => items.length ? [] : items);
    selectIndex(0);
    warn(false);
  }, [cancel, discardReference]);
  const beginLookup = useCallback(() => {
    clear();
    open((p) => p === 'info' ? null : p);
  }, [clear]);
  const close = useCallback(() => {
    if (panel === 'info') clear();
    open(power && current && (panel === 'share' || panel === 'report') ? 'info' : null);
  }, [panel, clear, power, current]);
  function panelTo(p: Panel) {
    cancel();
    peek(false);
    open(p);
    if (mobile || window.innerWidth < 1010) showLayers(false);
  }
  function toggle(id: string) {
    peek(false);
    if (id === RIGHTS && water) {
      leaveWater();
      return;
    }
    setIds((s) => (s.includes(id) ? s.filter((k) => k !== id) : [...s, id]));
    if (current && keyOf(current.layer) === id) {
      clear();
      if (panel === 'info') open(null);
    }
    if (panel === 'table' && tableId === id) open(null);
  }
  // A direct theme link must not reopen the preset after the user exited it.
  const selectedNc = reference?.digits || (current?.layer.parcel ? nc(current.feature) : '');
  const priorLink = useRef({ power, selectedNc });
  const parcelLabel = prefs[PARCELS]?.label;
  useEffect(() => {
    const prior = priorLink.current;
    priorLink.current = { power, selectedNc };
    if (!power && !prior.power) return;
    const params = new URLSearchParams(location.hash.slice(1));
    writeWorkspace(params, power, medium, previous ?? ids, departments, parcelLabel);
    if (selectedNc) {
      if (params.get('nc') !== selectedNc) params.delete('map');
      params.set('nc', selectedNc);
    } else if (prior.selectedNc || prior.power !== power) params.delete('nc');
    const hash = params.toString();
    if (hash !== location.hash.slice(1))
      history.replaceState(history.state, '', location.pathname + location.search + (hash ? '#' + hash : ''));
  }, [power, medium, ids, departments, parcelLabel, previous, selectedNc]);
  function powerPanel() {
    if (!power) {
      setBeforePower({ ids: previous ?? ids, departments, prefs });
      setPrevious(undefined);
      setIds([...networksPreset]);
      setDepartments([]);
      setPrefs({ [PARCELS]: { label: prefs[PARCELS]?.label } });
      hide([]);
      if (current && !current.layer.parcel) clear();
      else if (current) { selection([current]); selectIndex(0); }
    }
    panelTo(current?.layer.parcel ? 'info' : null);
    showLayers(window.innerWidth >= 1010);
    if (!current?.layer.parcel && window.innerWidth < 1010)
      notify('Redes eléctricas · Tocá una parcela para ver el cruce');
  }
  function restoreWorkspace() {
    if (!beforePower) return;
    setIds(beforePower.ids);
    setDepartments(beforePower.departments);
    setPrefs(beforePower.prefs);
    setBeforePower(undefined);
    setMedium('unknown');
  }
  function leavePower() {
    if (!beforePower) return;
    restoreWorkspace();
    const keep = current?.layer.parcel && beforePower.ids.includes(PARCELS);
    if (keep) { selection([current]); selectIndex(0); }
    else clear();
    panelTo(keep ? 'info' : null);
  }
  function waterPanel() {
    if (!water) {
      setPrevious(beforePower?.ids ?? ids);
      restoreWorkspace();
      setIds([RIGHTS, WATER]);
      clear();
      hide([]);
    }
    panelTo('water');
  }
  function leaveWater() {
    if (previous) setIds(previous);
    setPrevious(undefined);
    hide([]);
    clear();
    open(null);
  }
  function openTable(id: string) {
    table(id);
    panelTo('table');
  }
  function locateReference(value: Reference) {
    if (!map) return;
    clear();
    peek(false);
    panelTo(null);
    if (!ids.includes(PARCELS)) setIds([...ids, PARCELS]);
    if (departments.length) setDepartments([]);
    if (prefs[PARCELS]?.filter) update(PARCELS, { filter: undefined });
    markReference(value);
    focusReference(map, value);
  }
  function choose(item: Hit) {
    discardReference();
    const id = keyOf(item.layer);
    peek(false);
    if (!ids.includes(id)) setIds([...ids, id]);
    if (item.layer.parcel && departments.length && !departments.includes(item.layer.parcel)) setDepartments([]);
    if (prefs[id]?.filter && !matches(item.feature, prefs[id].filter)) update(id, { filter: undefined });
    selection([item]);
    selectIndex(0);
    warn(false);
    panelTo('info');
    if (map && item.feature.getGeometry()) fit(map, item.feature.getGeometry()!.getExtent(), true);
  }
  function goTo(l?: LayerDef) {
    discardReference();
    if (map) zoomToLayer(map, l);
    if (mobile) showLayers(false);
  }
  const copy = useCallback((text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => notify('Copiado al portapapeles'))
      .catch(() => notify('No se pudo copiar. Seleccioná el texto para copiarlo.'));
    if (!navigator.clipboard) notify('El portapapeles requiere una conexión segura.');
  }, []);
  function shareView() {
    if (!map) return;
    const view = map.getView();
    const params = new URLSearchParams({
      map: [...toLonLat(view.getCenter()!).map((v) => v.toFixed(7)), view.getZoom()!.toFixed(2)].join(','),
      base, crs,
    });
    writeWorkspace(params, power, medium, ids, departments, parcelLabel);
    if (selectedNc) params.set('nc', selectedNc);
    share(location.href.split('#')[0] + '#' + params);
    panelTo('share');
  }
  function locate() {
    if (!map || !navigator.geolocation) return notify('Este navegador no ofrece ubicación.');
    track(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        track(false);
        clear();
        open(null);
        const center = fromLonLat([coords.longitude, coords.latitude]);
        map.getView().animate({ center, zoom: 18, duration: 450 });
        engine.mark(new Feature(new Point(center)));
        notify('Ubicación aproximada · precisión de ' + number(coords.accuracy) + ' m');
      },
      () => {
        track(false);
        notify('No se pudo acceder a tu ubicación. Revisá los permisos del navegador.');
      },
      { timeout: 10000, enableHighAccuracy: true },
    );
  }

  useEffect(() => {
    const onResize = () => {
      setMobile(mobileMedia.matches);
      showLayers(!mobileMedia.matches);
    };
    mobileMedia.addEventListener('change', onResize);
    const e = makeMap(target.current!, link.center, link.zoom);
    setEngine(e);
    const updateFrame = () => {
      const view = e.map.getView();
      setFrame({ extent: view.calculateExtent(e.map.getSize()), zoom: view.getZoom()! });
    };
    e.map.on('moveend', updateFrame);
    updateFrame();
    const ctrl = new AbortController();
    if (link.selected) {
      linkedSearch.current = ctrl;
      searchParcel(FALLBACK, 'nc', link.selected, ctrl.signal, undefined, (n, total) =>
        setLinkStatus('Buscando NC · ' + n + '/' + total), () => setLinkStatus('Verificando NC en IDE Mendoza…'))
        .then((page) => {
          if (ctrl.signal.aborted) return;
          const ref = referenceFor(link.selected, page);
          if (ref) {
            peek(false);
            markReference(ref);
            focusReference(e.map, ref);
            if (window.innerWidth < 1010) showLayers(false);
            return;
          }
          if (page.failed.length) {
            notify(incomplete(page));
            return;
          }
          if (page.matrix || page.items.length !== 1 || page.partial || page.missing) {
            notify(page.ideFailed ? 'No se pudo comprobar la NC en IDE Mendoza. Volvé a intentar.' : page.missing
              ? 'El WFS publicó un registro sin geometría.'
              : page.matrix || page.items.length
                ? 'Hay varias unidades posibles. Usá el buscador para elegir una.'
                : 'Sin coincidencias en los ' + page.sources + ' WFS parcelarios.');
            return;
          }
          const geometry = page.items[0].feature.getGeometry();
          if (!link.hasMap && geometry) fit(e.map, geometry.getExtent(), true);
          else if (geometry && mobileMedia.matches && link.power) {
            // A link framed on desktop can put the lot under the phone's bottom sheet.
            const center = getCenter(geometry.getExtent());
            const size = e.map.getSize();
            const pixel = e.map.getPixelFromCoordinate(center);
            if (size && pixel && pixel[1] >= size[1] - window.innerHeight * 0.49) {
              e.map.getView().centerOn(center, size, [size[0] / 2 - 16, size[1] * 0.25]);
            }
          }
          if (window.innerWidth < 1010) showLayers(false);
          selection(page.items.map((item) => ({ ...item, name: item.layer.name })));
          open('info');
        })
        .catch(() => {
          if (!ctrl.signal.aborted) notify('No se pudo recuperar la parcela del enlace.');
        })
        .finally(() => { if (!ctrl.signal.aborted) setLinkStatus(''); });
    }
    return () => {
      ctrl.abort();
      identification.current?.abort();
      mobileMedia.removeEventListener('change', onResize);
      e.dispose();
    };
  }, []);
  useEffect(() => {
    if (!engine) return;
    setBaseQuality('native');
    engine.changeBase(base, setBaseQuality);
  }, [engine, base, revision, baseAttempt]);
  useEffect(() => {
    if (!engine) return;
    engine.sync(active, filtered, prefs, base, water, bare, notify);
  }, [engine, active, filtered, prefs, base, water, bare]);
  useEffect(() => {
    engine?.mark(bare ? undefined : current?.feature);
  }, [engine, current, bare]);
  useEffect(() => {
    try {
      localStorage.setItem('portalgis-theme', dark ? 'dark' : 'light');
    } catch {}
  }, [dark]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(''), 3800);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (!e.defaultPrevented && e.key === 'Escape') {
        if (panel) close();
        else if (mobile) showLayers(false);
        else clear();
      }
    }
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [panel, mobile, close, clear]);

  useEffect(() => {
    if (!engine || !map) return;
    const viewport = map.getViewport()!;
    let last: Feature | undefined;
    const out = () => {
      if (hint.current) hint.current.hidden = true;
      engine.mark(undefined, true);
      last = undefined;
      viewport.style.cursor = '';
    };
    viewport.addEventListener('pointerleave', out);
    const move = map.on('pointermove', (e) => {
      if (draw || mobile) return;
      if (e.dragging) {
        out();
        return;
      }
      const match = engine.pick(e.pixel, 1).find((h) => h.parcel);
      const f = match?.feature;
      if (last !== f) {
        engine.mark(f, true);
        last = f;
        viewport.style.cursor = f ? 'pointer' : '';
        if (hint.current) {
          hint.current.hidden = !f;
          hint.current.textContent = f ? (padron(f) ? 'Padrón ' + padron(f) : title(f)) : '';
        }
      }
      if (f && hint.current)
        hint.current.style.transform =
          'translate(' + Math.min(e.pixel[0] + 16, map.getSize()![0] - 235) + 'px,' + (e.pixel[1] + 17) + 'px)';
    });
    // OpenLayers delays singleclick to distinguish a double click. A newer
    // search or table pick during that delay cancels the original gesture.
    const gesture = map.on('click', (e) => { pendingPick.current = e.originalEvent; });
    const click = map.on('singleclick', async (e) => {
      if (pendingPick.current !== e.originalEvent) return;
      pendingPick.current = undefined;
      if (draw || panel === 'report') return;
      if (bare) {
        peek(false);
        return;
      }
      out();
      beginLookup();
      if (mobile) showLayers(false);
      const items = engine.pick(e.pixel, mobile ? 8 : 3);
      if (!ids.includes(DEPARTMENTS) && items.length > 1) {
        const overview = items.findIndex((i) => i.layer.id === DEPARTMENTS);
        if (overview >= 0) items.splice(overview, 1);
      }
      if (!ids.includes(DEPARTMENTS) && items.length === 1 && items[0].layer.id === DEPARTMENTS) {
        const zoom = map.getView().getZoom()!;
        map.getView().animate({ center: e.coordinate, zoom: Math.min(16, zoom + 3), duration: 320 });
        return;
      }
      const gotParcel = items.some((i) => i.parcel);
      // A dense view may be truncated. Ask for a small envelope at the click instead of guessing.
      const ll = toLonLat(e.coordinate);
      const missing = active.filter(
        (l) =>
          l.parcel &&
          !gotParcel &&
          (!l.bbox || intersects(l.bbox, [...ll, ...ll])) &&
          (!filtered[l.id] || filtered[l.id]?.partial || filtered[l.id]?.loading),
      );
      if (missing.length && map.getView().getZoom()! >= MIN_PARCEL_ZOOM) {
        const [x, y] = e.coordinate,
          r = map.getView().getResolution()! * (mobile ? 8 : 3);
        const bbox = transformExtent([x - r, y - r, x + r, y + r], 'EPSG:3857', 'EPSG:4326');
        const controller = new AbortController();
        identification.current = controller;
        setFinding(true);
        let failures = 0;
        for (const layer of missing) {
          if (controller.signal.aborted) return;
          try {
            const result = await query(layer, bbox, controller.signal, { limit: 25 });
            for (const f of result.features) {
              const near = f.getGeometry()!.getClosestPoint(e.coordinate);
              if (
                (f.getGeometry()!.intersectsCoordinate(e.coordinate) ||
                  Math.hypot(near[0] - x, near[1] - y) <= r) &&
                matches(f, prefs[PARCELS]?.filter)
              )
                items.push({ feature: f, layer, name: layer.name, parcel: true });
            }
          } catch {
            failures++;
          }
        }
        if (controller.signal.aborted) return;
        setFinding(false);
        if (failures && !items.length) {
          notify('No se pudo completar la identificación. Volvé a intentar.');
          return;
        }
      }
      if (!items.length) {
        clear();
        open(null);
        if (ids.includes(PARCELS) && map.getView().getZoom()! < MIN_PARCEL_ZOOM) {
          map
            .getView()
            .animate({ center: e.coordinate, zoom: Math.min(16, map.getView().getZoom()! + 3), duration: 360 });
        } else notify('No hay objetos visibles en ese punto.');
        return;
      }
      const result = choosePrimaryIdentifyCandidate(items, e.coordinate);
      selection(result.ordered);
      warn(result.boundaryHit);
      selectIndex(0);
      panelTo('info');
      if (mobile || e.pixel[0] > map.getSize()![0] - 445 || window.innerWidth < 1010) {
        const [w, h] = map.getSize()!;
        const padding = mobile ? [75, 38, h * 0.55, 38] : [65, 432, 55, w > 1010 && workspace ? 350 : 40];
        map
          .getView()
          .fit([e.coordinate[0], e.coordinate[1], e.coordinate[0], e.coordinate[1]], {
            maxZoom: map.getView().getZoom(),
            padding,
            duration: 280,
          });
      }
    });
    const start = map.on('movestart', () => {
      out();
      cancel();
    });
    return () => {
      unByKey([move, gesture, click, start]);
      viewport.removeEventListener('pointerleave', out);
      out();
    };
  }, [engine, map, mobile, draw, panel, active, filtered, ids, prefs, cancel, clear, beginLookup, bare, workspace]);

  const zoom = frame?.zoom ?? START_ZOOM;
  const retry = () => refresh((v) => v + 1);
  const status = linkStatus || (bare
    ? 'Mostrar las capas'
    : finding
      ? 'Identificando…'
      : busy
        ? 'Consultando WFS…'
        : context === 'error'
          ? 'Redes incompletas · Reintentar'
        : parcels && zoom < MIN_PARCEL_ZOOM
          ? 'Acercate para ver parcelas'
          : grouped.some((g) => g.errors)
            ? 'Faltan capas · Reintentar'
            : grouped.some((g) => g.partial)
              ? 'Vista parcial · Acercate'
              : parcels
                ? number(parcels.count) + (parcels.count === 1 ? ' parcela en vista' : ' parcelas en vista')
                : number(hits.length) + ' objetos en vista');
  return (
    <main className={'portal' + (dark ? ' dark' : '') + (workspace ? ' with-layers' : '')}>
      <header className="top">
        <div className="brand">
          <img src="/idecam.svg" alt="" />
          <h1>
            Portal<span>GIS</span>
          </h1>
          <b>IDECAM</b>
        </div>
        <Search
          crs={crs}
          initialNc={link.selected}
          selected={current}
          onSearch={beginLookup}
          locateReference={locateReference}
          layers={catalogue}
          map={map}
          hits={hits}
          choose={choose}
          notify={notify}
          onOpen={() => {
            if (mobile) {
              showLayers(false);
              close();
            }
          }}
        />
        <div className="utilities">
          <MapPresets power={power} water={water} choosePower={powerPanel}
            chooseWater={waterPanel} restore={water ? leaveWater : leavePower} />
          <button onClick={shareView} aria-label="Compartir mapa" title="Compartir mapa">
            <Share2 />
            <span>Compartir</span>
          </button>
          <button
            onClick={() => theme(!dark)}
            aria-label={dark ? 'Tema claro' : 'Tema oscuro'}
            title="Cambiar tema"
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button aria-label="Ayuda" title="Ayuda" onClick={() => panelTo('help')}>
            <CircleHelp />
          </button>
        </div>
      </header>
      <div className="canvas">
        <div
          ref={target}
          className="map"
          data-testid="idecam-map"
          role="region"
          aria-label="Mapa interactivo de Mendoza"
          tabIndex={0}
        />
        {map && reference && !bare && panel !== 'report' && !draw && (
          <NcReference map={map} value={reference} close={discardReference} choose={choose} />
        )}
        <div className="hint" ref={hint} hidden />
        {workspace ? (
          <Layers key={power ? 'power' : 'default'}
            power={power} powerPanel={powerPanel} leavePower={leavePower} context={context}
            catalogue={catalogue}
            state={state}
            ids={ids}
            groups={grouped}
            toggle={toggle}
            base={base}
            basemap={setBase}
            departments={departments}
            setDepartments={setDepartments}
            settings={prefs}
            update={update}
            close={() => showLayers(false)}
            zoom={goTo}
            table={openTable}
            retry={retry}
            water={water}
            waterPanel={waterPanel}
            mobile={mobile}
          />
        ) : (
          !mobile && (
            <button className="open-layers floating" onClick={() => showLayers(true)}>
              <Layers3 />
              Capas
            </button>
          )
        )}
        <nav className="floating tools" aria-label="Herramientas">
          {mobile && (
            <button
              aria-pressed={workspace}
              onClick={() => {
                close();
                showLayers(!workspace);
              }}
            >
              <Layers3 />
              Capas
            </button>
          )}
          <button
            aria-pressed={(!draw && panel !== 'report' && !workspace) || (!mobile && !draw && panel !== 'report')}
            onClick={() => {
              close();
              peek(false);
              if (mobile) showLayers(false);
              notify('Tocá una parcela para ver su ficha.');
            }}
          >
            <MousePointer2 />
            Consultar
          </button>
          {tools.map(([key, name, Icon]) => (
            <button
              key={key}
              aria-pressed={panel === key}
              onClick={() => (panel === key ? close() : panelTo(key))}
            >
              <Icon />
              {name}
            </button>
          ))}
        </nav>
        <div className="navigation">
          <div className="floating">
            <button
              className="icon"
              title="Acercar"
              aria-label="Acercar"
              onClick={() => map?.getView().animate({ zoom: zoom + 1, duration: 200 })}
            >
              <Plus />
            </button>
            <button
              className="icon"
              title="Alejar"
              aria-label="Alejar"
              onClick={() => map?.getView().animate({ zoom: zoom - 1, duration: 200 })}
            >
              <Minus />
            </button>
          </div>
          <div className="floating">
            <button
              className="icon"
              title={bare ? 'Mostrar capas' : 'Ver solo el mapa base'}
              aria-label={bare ? 'Mostrar capas' : 'Ver solo el mapa base'}
              aria-pressed={bare}
              onClick={() => {
                if (panel) open(null);
                peek(!bare);
              }}
            >
              {bare ? <EyeOff /> : <Eye />}
            </button>
            <button
              className="icon"
              aria-label="Vista inicial"
              title="Vista inicial"
              onClick={() => {
                discardReference();
                map?.getView().animate({ center: fromLonLat(START), zoom: START_ZOOM, duration: 400 });
              }}
            >
              <Home />
            </button>
            <button className="icon" aria-label="Ver provincia" title="Ver toda Mendoza" onClick={() => goTo()}>
              <Expand />
            </button>
            <button
              className="icon"
              aria-label="Mi ubicación"
              title="Mi ubicación"
              disabled={tracking}
              onClick={locate}
            >
              {tracking ? <LoaderCircle className="spin" /> : <LocateFixed />}
            </button>
          </div>
        </div>
        {water && panel !== 'water' && (
          <button className="water-reopen floating" onClick={waterPanel}>
            Derechos de riego
          </button>
        )}
        {(baseQuality === 'technical' || baseQuality === 'partial') && (
          <button className="base-error" onClick={() => reloadBase(n => n + 1)}>
            <RefreshCw size={15} />
            {baseQuality === 'technical' ? 'Fondo técnico · Reintentar imagen' : 'Cobertura parcial · Reintentar'}
          </button>
        )}
        {notice && (
          <div className="toast" role="status">
            {notice}
          </div>
        )}
        <button
          className="status floating"
          aria-live="polite"
          title="Estado de la vista. Actualizar o acercar"
          onClick={() => {
            if (bare) {
              peek(false);
              return;
            }
            if (context === 'error') return retry();
            if ((zoom < MIN_PARCEL_ZOOM && parcels) || grouped.some((g) => g.partial && !g.errors))
              map?.getView().animate({ zoom: Math.max(zoom + 1, 15), duration: 350 });
            else retry();
          }}
        >
          {finding || busy ? (
            <LoaderCircle className="spin" />
          ) : grouped.some((g) => g.errors) ? (
            <RefreshCw />
          ) : (
            <i />
          )}
          {status}
        </button>
        {panel === 'info' && current && map && (
          <Details power={power} key={study?.digits ?? 'feature'}
            networkStudy={study && <Suspense fallback={<p>Consultando redes…</p>}>
              <StudyPanel study={study} medium={medium} change={setMedium} retry={retry}/>
            </Suspense>}
            map={map}
            notify={notify}
            items={selected}
            index={index}
            pick={selectIndex}
            close={close}
            copy={copy}
            share={shareView}
            boundary={boundary}
            zoom={() => map && fit(map, current.feature.getGeometry()!.getExtent(), true)}
            report={() => panelTo('report')}
          />
        )}
        {panel === 'water' && map && (
          <Irrigation
            features={raw[RIGHTS]?.features ?? []}
            loading={!!raw[RIGHTS]?.loading}
            partial={!!raw[RIGHTS]?.partial}
            close={close}
            leave={leaveWater}
            hidden={hidden}
            hide={hide}
            zoom={(ext) => fit(map, ext, true)}
            table={() => openTable(RIGHTS)}
          />
        )}
        {(panel === 'share' || panel === 'help') && (
          <section className="drawer small-drawer">
            <header className="drawer-head">
              <h2>{panel === 'share' ? 'Compartir mapa' : 'Cómo usar el mapa'}</h2>
              <button className="icon" aria-label="Cerrar" onClick={close}>
                <X />
              </button>
            </header>
            <div className="drawer-inner">
              {panel === 'share' ? (
                <>
                  <p>
                    El enlace guarda el encuadre, la base, las capas, el sistema de coordenadas y la nomenclatura seleccionada. Los dibujos,
                    mediciones y filtros quedan en tu sesión.
                    {power && ' También se comparte el escenario de media tensión.'}
                  </p>
                  <input value={shareUrl} readOnly onFocus={(e) => e.target.select()} />
                  <button className="primary" onClick={() => copy(shareUrl)}>
                    <Copy />
                    Copiar enlace
                  </button>
                </>
              ) : (
                <>
                  <h3>Encontrá una parcela</h3>
                  <p>
                    Elegí nomenclatura, padrón o plano en la barra superior. Con 16 dígitos buscás la matriz y con
                    21, la parcela exacta. La búsqueda por NC consulta los 18 departamentos, incluso con capas
                    ocultas. Si los 18 responden y falta la geometría exacta de 21 dígitos, se consulta también
                    IDE Mendoza en los departamentos con servicio compatible. La ficha identifica esa fuente.
                    Si la NC posicional no aparece o figura sin geometría, el mapa se centra
                    automáticamente en el punto aproximado. Si falla algún WFS, el visor igual ubica la NC
                    posicional y avisa «Consulta incompleta». Podés elegir las coincidencias disponibles en la lista.
                    La tecla / abre la búsqueda.
                  </p>
                  <h3>Explorá el mapa</h3>
                  <p>
                    Desde el nivel {MIN_PARCEL_ZOOM} se dibujan las parcelas. Tocá una para consultar su ficha. Si
                    hay varias, recorré las coincidencias con las flechas.
                  </p>
                  <h3>Consultá redes eléctricas</h3>
                  <p>En Mapas elegí Redes eléctricas. Buscá una nomenclatura o tocá una parcela.
                    La ficha permite comparar escenarios de media tensión y descargar el cruce.
                    El cálculo consulta las cuatro redes aunque ocultes alguna. Las franjas son orientativas.
                    Para recuperar las capas y filtros anteriores, elegí Volver a mi mapa.</p>
                  <h3>Leé y copiá coordenadas</h3>
                  <p>
                    La barra inferior muestra el puntero o, al desplazar el mapa, el centro. En el celular usá el centro.
                    Elegí el sistema en el selector EPSG. El valor inicial es POSGAR 2007, faja 2.
                    Tocá los valores o presioná C sobre el mapa para copiar Este y Norte en metros.
                    En grados se copia latitud y longitud. Podés pegar el par en la búsqueda por coordenadas.
                  </p>
                  <p>
                    El triángulo indica una zona fuera de la faja recomendada o una transformación aproximada.
                    La lectura es orientativa. Las medidas y descargas CAD conservan EPSG:5344.
                  </p>
                  <h3>Trabajá con las capas</h3>
                  <p>
                    Activá capas en el catálogo. En la tabla podés filtrar los objetos visibles, ver estadísticas y
                    exportar. Si aparece “Vista parcial”, acercate antes de analizar.
                  </p>
                  <h3>Medí y dibujá</h3>
                  <p>
                    Marcá los vértices. Doble clic para terminar. Guardá tu trabajo en GeoJSON antes de salir.
                    Informe prepara la impresión A3 o A4.
                  </p>
                  <p className="note">
                    IDECAM · Colegio de Agrimensura de Mendoza. Datos WFS de IDECAM e IGN. Las imágenes pueden
                    presentar desplazamientos. El visor es orientativo.
                  </p>
                </>
              )}
            </div>
          </section>
        )}
      </div>
      <Suspense fallback={<div className="toast">Abriendo herramienta…</div>}>
        {panel === 'table' && group && (
          <Attributes
            key={group.id}
            name={group.name}
            rows={rows}
            loading={group.loading}
            partial={group.partial || !!group.zoom}
            filter={prefs[tableId]?.filter}
            setFilter={(filter) => update(tableId, { filter })}
            onClose={close}
            notify={notify}
            select={(r) => choose(r as Hit)}
          />
        )}
        {engine && map && draw && (
          <Sketch
            key={panel}
            mode={panel}
            map={map}
            drawings={engine.drawings}
            measures={engine.measures}
            notify={notify}
            onClose={close}
          />
        )}
        {engine && map && panel === 'report' && (
          <Report
            study={study}
            crs={crs}
            map={map}
            onClose={close}
            measures={engine.measures.getFeatures()}
            drawings={engine.drawings.getFeatures()}
            selected={current ? [current] : []}
            layers={grouped.map((g) => ({
              id: g.id,
              name: g.name,
              color: prefs[g.id]?.color || layerColor(g.def, base),
              paperColor: prefs[g.id]?.color || layerColor(g.def, 'light'),
              features: g.defs.flatMap((l) => filtered[l.id]?.features ?? []),
              partial: g.partial || g.loading || !!g.zoom || !!g.errors,
            }))}
          />
        )}
      </Suspense>
      <footer className="bar">
        <span>
          <MapPin /> Mendoza, Argentina
        </span>
        <CoordinateBar map={map} crs={crs} onChange={changeCrs} copy={copy} />
        <span>Nivel {number(zoom, 1)}</span>
        <span className="credit">
          {baseQuality === 'technical' ? 'Fondo técnico' : BASES[base].attribution}
          {baseQuality === 'enlarged' && ' · Imagen ampliada'} · IDECAM {active.some((l) => l.id.startsWith('ign:')) ? '· IGN' : ''}
        </span>
      </footer>
    </main>
  );
}
