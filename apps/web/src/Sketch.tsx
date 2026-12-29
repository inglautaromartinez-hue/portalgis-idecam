import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, Focus, MapPin, Pencil, Pentagon, Route, Trash2, Undo2, Upload, X } from 'lucide-react';
import type Feature from 'ol/Feature.js';
import type Map from 'ol/Map.js';
import type VectorSource from 'ol/source/Vector.js';
import type { EventsKey } from 'ol/events.js';
import { primaryAction, never } from 'ol/events/condition.js';
import { unByKey } from 'ol/Observable.js';
import { getUid } from 'ol/util.js';
import Draw from 'ol/interaction/Draw.js';
import Modify from 'ol/interaction/Modify.js';
import { createEmpty, extend } from 'ol/extent.js';
import { download, readLocal, summary } from './sketchGeo';
import './sketch.css';

interface Props {
  map: Map;
  drawings: VectorSource;
  measures: VectorSource;
  mode: 'draw' | 'measure';
  onClose: () => void;
  notify: (message: string) => void;
}

const shapes = { Point: 'Punto', LineString: 'Línea', Polygon: 'Polígono' };
type Shape = keyof typeof shapes;
type Tool = Shape | 'edit';
const annotations = ['Observación', 'Área de interés', 'Relevamiento', 'Parcela de consulta', 'Otro'];
function field(f: Feature, key: string): string {
  const value: unknown = f.get(key);
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

export default function Sketch(props: Props) {
  return <Toolbox key={props.mode} {...props} />;
}

function Toolbox({ map, measures, drawings, mode, onClose, notify }: Props) {
  const measuring = mode === 'measure';
  const source = measuring ? measures : drawings;
  const [tool, setTool] = useState<Tool>(measuring ? 'LineString' : 'Polygon');
  const [items, setItems] = useState(() => source.getFeatures());
  const [selected, setSelected] = useState<Feature | undefined>(items[0]);
  const [live, setLive] = useState<ReturnType<typeof summary> | null>(null);
  const [importing, setImporting] = useState(false);
  const actions = useRef<Array<{ restore: () => void; focus?: Feature }>>([]);
  const draw = useRef<Draw>();
  const upload = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);
  // Parent updates (tile loads, cursor position) must not restart a sketch.
  const notice = useRef(notify);
  notice.current = notify;

  const refresh = useCallback((preferred?: Feature) => {
    const all = source.getFeatures();
    setItems(all);
    setSelected(preferred && all.includes(preferred) ? preferred : all[0]);
  }, [source]);

  const remember = useCallback((restore: () => void, focus?: Feature) => {
    actions.current.push({ restore, focus });
    if (actions.current.length > 20) actions.current.shift();
  }, []);

  useEffect(() => {
    const viewport = map.getViewport();
    if (!viewport) return;
    const cursor = viewport.style.cursor;
    viewport.style.cursor = tool === 'edit' ? 'default' : 'crosshair';
    setLive(null);
    if (tool === 'edit') {
      const modify = new Modify({ source, pixelTolerance: 12 });
      let revert: () => void;
      modify.on('modifystart', ({ features }) => {
        const before = features.getArray().map(f => [f, f.getGeometry()!.clone()] as const);
        revert = () => before.forEach(([f, g]) => f.setGeometry(g));
      });
      modify.on('modifyend', ({ features }) => {
        if (revert) remember(revert, features.item(0));
        refresh(features.item(0));
      });
      map.addInteraction(modify);
      return () => {
        map.removeInteraction(modify);
        viewport.style.cursor = cursor;
      };
    }
    const interaction = new Draw({ type: tool, stopClick: true, condition: primaryAction, freehandCondition: never });
    draw.current = interaction;
    let sketch: Feature | undefined;
    let listener: EventsKey | undefined;
    let frame = 0;
    const reset = () => {
      if (listener) unByKey(listener);
      listener = undefined;
      sketch = undefined;
      cancelAnimationFrame(frame);
      setLive(null);
    };
    interaction.on('drawstart', ({ feature }) => {
      sketch = feature;
      if (tool === 'Point') return;
      const geometry = feature.getGeometry()!;
      const update = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => setLive(summary(geometry, true)));
      };
      listener = geometry.on('change', update);
      update();
    });
    interaction.on('drawabort', reset);
    interaction.on('drawend', ({ feature }) => {
      reset();
      if (!measuring) feature.setProperties({
        nombre: shapes[tool] + ' ' + (source.getFeatures().length + 1),
        tipo: annotations[0], observaciones: '', fecha: new Date().toISOString(),
      });
      source.addFeature(feature);
      remember(() => source.removeFeature(feature));
      refresh(feature);
    });
    const finish = (e: Event) => {
      if (!sketch) return;
      e.preventDefault();
      const min = tool === 'Polygon' ? 3 : 2;
      if (summary(sketch.getGeometry()!, true).count >= min) interaction.finishDrawing();
      else notice.current('Marcá al menos ' + min + ' vértices para terminar.');
    };
    const onKey = (e: KeyboardEvent) => {
      if (!sketch || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Enter') finish(e);
      else if (e.key === 'Escape') interaction.abortDrawing();
      else if (e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) interaction.removeLastPoint();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    map.addInteraction(interaction);
    viewport.addEventListener('contextmenu', finish);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      viewport.removeEventListener('contextmenu', finish);
      viewport.style.cursor = cursor;
      interaction.abortDrawing();
      map.removeInteraction(interaction);
      draw.current = undefined;
    };
  }, [map, measuring, refresh, remember, source, tool]);

  function zoom(features: Feature[]) {
    const extent = createEmpty();
    for (const f of features) extend(extent, f.getGeometry()!.getExtent());
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    const [width, height] = map.getSize()!;
    const bounds = panel.current!.getBoundingClientRect();
    const padding = [36, 36, 36, 36];
    if (mobile) padding[2] = Math.min(height * 0.65, bounds.height + 30);
    else padding[bounds.left < width / 2 ? 3 : 1] = Math.min(width * 0.5, bounds.width + 80);
    map.getView().fit(extent, { padding, duration: 320, maxZoom: 19 });
  }

  function undo() {
    if (live) return draw.current?.removeLastPoint();
    const last = actions.current.pop();
    if (!last) return;
    last.restore();
    refresh(last.focus ?? selected);
    if (tool === 'edit' && !source.getFeatures().length) setTool(measuring ? 'LineString' : 'Polygon');
  }

  function remove(features: Feature[]) {
    remember(() => source.addFeatures(features), selected);
    if (features.length === items.length) source.clear();
    else features.forEach(f => source.removeFeature(f));
    refresh();
    if (tool === 'edit' && features.length === items.length) setTool(measuring ? 'LineString' : 'Polygon');
  }

  async function importFile(file: File) {
    if (file.size > 5 * 1024 * 1024) return notify('Elegí un GeoJSON de hasta 5 MB.');
    setImporting(true);
    try {
      const contents = await file.text();
      if (!panel.current) return;
      const features = readLocal(contents, source.getFeatures());
      source.addFeatures(features);
      remember(() => features.forEach(f => source.removeFeature(f)));
      refresh(features[0]);
      zoom(features);
      setTool('edit');
      notify('Se importaron ' + features.length + ' objetos.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo leer el archivo.');
    } finally {
      setImporting(false);
    }
  }

  const result = live || (selected && summary(selected.getGeometry()!));
  const enough = live && live.count >= (tool === 'Polygon' ? 3 : 2);
  const category = selected && field(selected, 'tipo');
  const tips = tool === 'edit' ? 'Arrastrá un vértice o un borde. Con Alt y clic podés quitar un vértice.'
    : tool === 'Point' ? 'Tocá el mapa para marcar un punto.'
    : live ? 'Usá Finalizar o doble clic para terminar.'
    : tool === 'LineString' ? 'Tocá el mapa para marcar el inicio y los tramos.'
    : 'Marcá al menos tres vértices sobre el mapa.';

  return <section className="drawer sketch" ref={panel}>
    <header className="drawer-head">
      <h2>{measuring ? 'Medir' : 'Digitalizar'}</h2>
      <button className="icon" aria-label="Cerrar" onClick={onClose}><X size={18}/></button>
    </header>
    <div className="drawer-inner">
      <div className="sk-tools" aria-label="Herramientas de trazado">
        {!measuring && <button aria-pressed={tool === 'Point'} onClick={() => setTool('Point')}><MapPin/>Punto</button>}
        <button aria-pressed={tool === 'LineString'} onClick={() => setTool('LineString')}><Route/>{measuring ? 'Distancia' : 'Línea'}</button>
        <button aria-pressed={tool === 'Polygon'} onClick={() => setTool('Polygon')}><Pentagon/>{measuring ? 'Área' : 'Polígono'}</button>
        <button aria-pressed={tool === 'edit'} disabled={!items.length} onClick={() => setTool('edit')} title="Editar vértices"><Pencil/>Editar</button>
      </div>
      <p className="sk-tip">{tips}</p>
      <div className="sk-actions">
        <button className="secondary" disabled={!live && !actions.current.length} onClick={undo}><Undo2/>Deshacer</button>
        {live ? <>
          <button className="primary" disabled={!enough} onClick={() => draw.current?.finishDrawing()}><Check/>Finalizar</button>
          <button className="icon" aria-label="Cancelar trazado" onClick={() => draw.current?.abortDrawing()}><X/></button>
        </> : <button className="secondary" disabled={!items.length} onClick={() => remove(items)}><Trash2/>Limpiar</button>}
      </div>
      {result && <div className="sk-result">
        <div><span>{result.label}{live ? ' parcial' : ''}</span><span>{result.count} {result.count === 1 ? 'vértice' : 'vértices'}</span></div>
        <strong>{result.primary}</strong>
        {result.segment && <div><span>Tramo</span><b>{result.segment}</b></div>}
        {result.perimeter && <div><span>Perímetro</span><b>{result.perimeter}</b></div>}
        {result.primary !== result.coord && <div><span>Lat., lon.</span><b>{result.coord}</b></div>}
      </div>}
      {!live && selected && <div className="sk-properties" key={getUid(selected)}>
        <div className="sk-actions">
          <select aria-label="Seleccionar objeto" value={getUid(selected)} onChange={e => setSelected(items.find(item => getUid(item) === e.target.value))}>
            {items.map((f, index) => <option key={getUid(f)} value={getUid(f)}>{field(f, 'nombre') || (measuring ? 'Medición ' : 'Objeto ') + (index + 1)}</option>)}
          </select>
          <button className="icon" title="Acercar al objeto" onClick={() => zoom([selected])}><Focus/></button>
          <button className="icon" title="Quitar el objeto" onClick={() => remove([selected])}><Trash2/></button>
        </div>
        {!measuring && <>
          <label>Nombre<input maxLength={150} defaultValue={field(selected, 'nombre')} onChange={e => {
            selected.set('nombre', e.target.value);
            setItems([...items]);
          }}/></label>
          <label>Tipo<select defaultValue={category} onChange={e => selected.set('tipo', e.target.value)}>
            {category && !annotations.includes(category) && <option>{category}</option>}
            {!category && <option value="">Sin clasificación</option>}
            {annotations.map(value => <option key={value}>{value}</option>)}
          </select></label>
          <label>Observaciones<textarea maxLength={1500} rows={2} defaultValue={field(selected, 'observaciones')} onChange={e => selected.set('observaciones', e.target.value)}/></label>
        </>}
      </div>}
      {!live && <div className="sk-actions sk-files">
        {!measuring && <>
          <input hidden ref={upload} type="file" accept=".geojson,.json,application/geo+json" onChange={e => {
            const file = e.target.files?.[0];
            if (file) void importFile(file);
            e.target.value = '';
          }}/>
          <button className="secondary" disabled={importing} title="Importar GeoJSON en WGS 84" onClick={() => upload.current?.click()}><Upload/>Importar</button>
        </>}
        <button className="primary" disabled={!items.length} onClick={() => download(items, measuring)}><Download/>GeoJSON{items.length > 0 && ' (' + items.length + ')'}</button>
      </div>}
      <p className="sk-tip sk-note">Medidas aproximadas sobre la esfera. Exportá el GeoJSON en WGS 84 antes de recargar la página.</p>
    </div>
  </section>;
}
