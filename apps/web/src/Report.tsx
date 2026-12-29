import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, FileText, Printer, X } from 'lucide-react';
import { captureReport, type ReportBase, type ReportMap } from './reportMap';
import { ReportDocument, polygons, sections, type ReportProps, type Settings } from './reportDocument';
import { maxOffsetMm, reportRings } from './reportSides';
import { isParcelFeature } from './parcelPublic';
import { reportCrs } from './reportCoordinates';
import { systems } from './coordinates';
import './report.css';

type Snapshot = { props: ReportProps; capture: ReportMap; settings: Settings; when: string };
const frameHtml = '<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><title>Informe cartográfico · IDECAM</title></head><body></body></html>';

function Preview({ data, onBack }: { data: Snapshot; onBack: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog className="rp-preview" ref={dialog} aria-label="Vista previa del informe" onCancel={onBack}
    onKeyDown={event => event.stopPropagation()}>
    <div className="rp-bar">
      <button type="button" onClick={onBack}><ArrowLeft size={17}/> Editar</button>
      <b>Vista previa · {data.settings.paper}</b>
      <button type="button" className="rp-primary" disabled={!body} onClick={() => body?.ownerDocument.defaultView?.print()}>
        <Printer size={17}/> Imprimir / PDF
      </button>
    </div>
    <iframe title="Informe cartográfico IDECAM" srcDoc={frameHtml}
      onLoad={e => setBody(e.currentTarget.contentDocument?.body || null)} />
    {body && createPortal(<ReportDocument {...data} />, body)}
  </dialog>;
}

export default function Report(props: ReportProps) {
  const [settings, setSettings] = useState<Settings>(() => ({
    paper: 'A4', landscape: true, vertices: 'sides', base: 'current', title: 'Informe cartográfico', subtitle: '',
    author: '', fields: 'recommended', area: polygons(props)[0]?.name || 'none',
    include: { legend: true, layers: false, measures: true, coordinates: true,
      north: true, scale: true, date: true, source: true },
  }));
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController>();
  useEffect(() => () => controller.current?.abort(), []);

  function change(patch: Partial<Settings>) {
    setSettings(s => ({ ...s, ...patch }));
  }

  async function preview() {
    if (busy) return;
    setBusy(true);
    setError('');
    const abort = new AbortController();
    controller.current = abort;
    try {
      const when = new Date().toLocaleString('es-AR', {
        timeZone: 'America/Argentina/Mendoza', dateStyle: 'short', timeStyle: 'short',
      });
      const capture = await captureReport(props.map, settings.base, abort.signal);
      if (!abort.signal.aborted) setSnapshot({ props, capture, settings, when });
    } catch {
      if (!abort.signal.aborted) setError('No se pudo generar la vista previa. Probá con el fondo técnico o sin mapa.');
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }

  const options = polygons(props);
  const planar = reportCrs(props.crs);
  const geometry = props.selected.find(item => isParcelFeature(item.feature))?.feature.getGeometry();
  const counts = useMemo(() => {
    if (!geometry) return;
    try {
      const { total, originalTotal } = reportRings(geometry);
      if (total < originalTotal) return { total, originalTotal };
    } catch {
      // The report already includes a warning if the geometry cannot be read.
    }
  }, [geometry]);
  return <aside className="rp-panel" aria-label="Informe cartográfico">
    <div className="rp-bar">
      <FileText size={20} color="var(--accent)"/><h2>Informe cartográfico</h2>
      <button type="button" aria-label="Cerrar informe" onClick={props.onClose}><X size={18}/></button>
    </div>
    <div className="rp-body">
      <div className="rp-row">
        <label>Papel
          <select value={settings.paper} onChange={e => change({paper:e.target.value as Settings['paper']})}>
            <option>A4</option><option>A3</option>
          </select>
        </label>
        <label>Orientación
          <select value={settings.landscape ? 'h' : 'v'} onChange={e => change({landscape:e.target.value === 'h'})}>
            <option value="h">Horizontal</option>
            <option value="v">Vertical</option>
          </select>
        </label>
      </div>
      <label>Título
        <input maxLength={120} value={settings.title} onChange={e => change({title:e.target.value})} />
      </label>
      <details>
        <summary>Subtítulo y autor</summary>
        <label>Subtítulo<input maxLength={160} value={settings.subtitle} onChange={e => change({subtitle:e.target.value})} /></label>
        <label>Autor<input maxLength={90} value={settings.author} onChange={e => change({author:e.target.value})} /></label>
      </details>
      <label>Mapa base
        <select value={settings.base} onChange={e => change({base:e.target.value as ReportBase})}>
          <option value="current">Igual que en el visor</option>
          <option value="satellite">Satelital · Esri World Imagery</option>
          <option value="streets">Calles · OpenStreetMap</option>
          <option value="plain">Fondo técnico blanco</option>
          <option value="none">Sin mapa</option>
        </select>
      </label>
      <label>Atributos
        <select value={settings.fields} onChange={e => change({fields:e.target.value as Settings['fields']})}>
          <option value="recommended">Campos recomendados</option>
          <option value="all">Todos los campos</option>
          <option value="none">Sin atributos</option>
        </select>
      </label>
      {settings.fields !== 'none' && <>
        <label>Agregar intersecciones
          <select value={settings.area} onChange={e => change({area:e.target.value})}>
            <option value="none">Solo la selección ({props.selected.length})</option>
            <option value="screen">Encuadre del mapa</option>
            {options.map(p => <option key={p.name} value={p.name}>{p.name} · polígono</option>)}
          </select>
        </label>
        {settings.area !== 'none' && <p>Se analizan las capas cargadas con sus filtros actuales. Se imprimen hasta 300 coincidencias por capa.</p>}
      </>}
      <fieldset>
        <legend>Incluir en el informe</legend>
        {(Object.keys(sections) as (keyof typeof sections)[]).map(key => {
          const disabled = settings.base === 'none' && ['legend','north','scale'].includes(key);
          return <label key={key}>
            <input type="checkbox" disabled={disabled} checked={!disabled && settings.include[key]}
              onChange={e => change({include:{...settings.include, [key]: e.target.checked}})} />
            {sections[key]}
          </label>;
        })}
      </fieldset>
      {settings.include.coordinates && counts && (
        <label>Vértices de la parcela
          <select value={settings.vertices}
            onChange={e => change({ vertices: e.target.value === 'original' ? 'original' : 'sides' })}>
            <option value="sides">Agrupar por lado · {counts.total} vértices</option>
            <option value="original">Mostrar originales · {counts.originalTotal} vértices</option>
          </select>
        </label>
      )}
      {settings.include.coordinates && <p className="rp-projection">
        <b>Vértices en {systems[planar].name} · EPSG:{planar}</b><br/>
        {counts && settings.vertices === 'sides'
          ? <>El mapa y la tabla agrupan tramos alineados con un desvío de hasta {maxOffsetMm} mm. Se conservan la superficie y el perímetro originales. </>
          : 'Se incluyen las cuatro esquinas del encuadre y los vértices originales de la parcela seleccionada. '}
        Cotas en metros (EPSG:5344). Acercá el mapa para dar espacio a las cotas.
        {props.crs === '4326' && ' Con el visor en grados se usa la faja 2 para el informe.'}
      </p>}
    </div>
    <div className="rp-action">
      {error && <p role="alert">{error}</p>}
      {props.study?.busy && <span role="status">Calculando franjas…</span>}
      <button type="button" className="rp-primary" disabled={busy || props.study?.busy} onClick={preview}>
        {busy ? 'Preparando informe…' : 'Vista previa'} <ArrowRight size={16}/>
      </button>
    </div>
    {snapshot && <Preview data={snapshot} onBack={() => setSnapshot(null)} />}
  </aside>;
}
