import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChartColumn, ChevronLeft, ChevronRight, Copy, Download, Filter, LocateFixed, Table2, X } from 'lucide-react';
import GeoJSON from 'ol/format/GeoJSON';
import { aggregate, compareValues, columns, csv, numeric, type AttributeRow } from './attributeData';
import { matches, type AttributeFilter } from './matches';
import { AREA_FIELD, AREA_LABEL } from './parcelPublic';
import './attributes.css';

const fieldLabel = (key: string) => key === AREA_FIELD ? AREA_LABEL : key;
const areaFormat = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface Props {
  name: string;
  rows: AttributeRow[];
  partial: boolean;
  loading: boolean;
  filter?: AttributeFilter;
  setFilter: (filter?: AttributeFilter) => void;
  select: (row: AttributeRow) => void;
  onClose: () => void;
  notify: (message: string) => void;
}

const empty: AttributeFilter = { field: '*', op: 'contains', value: '' };
const format = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
const pageSize = 30;
const valueText = (value: unknown) => value == null || value === '' ? '—' : String(value);

function download(data: string, filename: string, type: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export default function Attributes({ name, rows, loading, partial, filter, setFilter, select, onClose, notify }: Props) {
  const [draft, setDraft] = useState(filter ?? empty);
  const [sort, setSort] = useState<{ key: string; order: 1 | -1 }>();
  const [page, setPage] = useState(0);
  const [stats, setStats] = useState(false);
  const [group, setGroup] = useState('');
  const [measure, setMeasure] = useState('');
  const viewport = useRef<HTMLDivElement>(null);
  const fields = useMemo(() => columns(rows), [rows]);
  const visible = useMemo(() => {
    const result = rows.filter(({ feature }) => matches(feature, filter));
    if (!sort) return result;
    return result.sort((a, b) => {
      const x = a.feature.get(sort.key);
      const y = b.feature.get(sort.key);
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return sort.order * compareValues(x, y);
    });
  }, [rows, filter, sort]);

  const measures = useMemo(() => stats ? fields.filter(key =>
    !/^(fid|id|objectid|nomen|padron|cuit|cod|nro_|prc_pad)/i.test(key) &&
    rows.some(({ feature }) => numeric(feature.get(key)) !== null)) : [], [stats, fields, rows]);
  const groupedBy = fields.includes(group) ? group :
    fields.find(key => /^(distrito|zona|tipo_der_r|departamen|objeto)$/i.test(key)) ?? fields[0];
  const metric = measures.includes(measure) ? measure : measures[0] ?? '';
  const groups = useMemo(() => stats && groupedBy ? aggregate(visible, groupedBy, metric) : [],
    [stats, visible, groupedBy, metric]);

  const total = stats ? groups.length : visible.length;
  const last = Math.max(0, Math.ceil(total / pageSize) - 1);
  const current = Math.min(page, last);
  const start = current * pageSize;
  const end = Math.min(start + pageSize, total);
  useEffect(() => { if (viewport.current) viewport.current.scrollTop = 0; }, [current, filter, sort, group, stats]);

  function apply(next?: AttributeFilter) {
    setFilter(next);
    setDraft(next ?? empty);
    setPage(0);
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      notify('Copiado al portapapeles.');
    } catch {
      notify('El navegador bloqueó la copia. Seleccioná el texto de la celda para copiarlo.');
    }
  }

  function exportRows(geo: boolean) {
    const file = [stats ? 'resumen' : 'atributos', name.replace(/[^\p{L}\d]+/gu, '_'), partial && 'parcial'].filter(Boolean).join('_');
    try {
      if (geo) {
        const text = new GeoJSON().writeFeatures(visible.map(row => row.feature),
          { featureProjection: 'EPSG:3857', dataProjection: 'EPSG:4326' });
        download(text, file + '.geojson', 'application/geo+json');
      } else {
        const data = stats ? [
          [groupedBy, 'Cantidad', ...(metric ? ['Valores válidos', 'Suma de ' + metric, 'Promedio de ' + metric] : [])],
          ...groups.map(g => [g.label, g.count, ...(metric ? [g.valid, g.sum, g.avg] : [])]),
        ] : [
          ['Capa de origen', ...fields],
          ...visible.map(row => [row.name, ...fields.map(key => row.feature.get(key))]),
        ];
        download(csv(data), file + '.csv', 'text/csv;charset=utf-8');
        if (fields.some(key => /nomen|padron/i.test(key))) notify('Al importar el CSV, elegí texto para las nomenclaturas y padrones.');
      }
    } catch { notify('No se pudo exportar la selección. Probá con un área más chica.'); }
  }

  const fieldOptions = fields.map(key => <option key={key} value={key}>{fieldLabel(key)}</option>);
  const message = loading ? 'Actualizando…' : partial ? 'Datos parciales' : 'En pantalla';
  return (
    <section className="attr-sheet" aria-label={'Tabla de atributos de ' + name}>
      <header>
        <h2 title={name}>{name}</h2>
        <span role="status" className={partial ? 'attr-warning' : ''}>{message} · {format.format(visible.length)}</span>
        <button className="icon" aria-label="Cerrar tabla de atributos" onClick={onClose}><X size={18}/></button>
      </header>
      <div className="attr-tools">
        <div className="attr-tabs">
          <button aria-pressed={!stats} onClick={() => { setStats(false); setPage(0); }}><Table2 size={15}/>Tabla</button>
          <button aria-pressed={stats} onClick={() => { setStats(true); setPage(0); }}><ChartColumn size={15}/>Resumen</button>
        </div>
        {stats ? <div className="attr-fields">
          <label>Agrupar por<select value={groupedBy ?? ''} onChange={e => { setGroup(e.target.value); setPage(0); }}>{fieldOptions}</select></label>
          {metric && <label>Sumar y promediar<select value={metric} onChange={e => setMeasure(e.target.value)}>{measures.map(key => <option key={key} value={key}>{fieldLabel(key)}</option>)}</select></label>}
        </div> : <form className="attr-fields" onSubmit={e => { e.preventDefault(); apply(draft.value.trim() ? draft : undefined); }}>
          <select aria-label="Campo a filtrar" value={draft.field} onChange={e => setDraft({ ...draft, field: e.target.value })}>
            <option value="*">Todos los campos</option>
            {draft.field !== '*' && !fields.includes(draft.field) && <option value={draft.field}>{fieldLabel(draft.field)}</option>}
            {fieldOptions}
          </select>
          <select aria-label="Condición" value={draft.op} onChange={e => setDraft({ ...draft, op: e.target.value === 'equals' ? 'equals' : 'contains' })}>
            <option value="contains">Contiene</option><option value="equals">Es igual a</option>
          </select>
          <input aria-label="Valor del filtro" placeholder="Buscar en la vista" value={draft.value} onChange={e => setDraft({ ...draft, value: e.target.value })}/>
          <button className="primary" title="Filtrar la tabla y el mapa"><Filter size={14}/>Filtrar</button>
        </form>}
        <div className="attr-export">
          <button disabled={!total || loading} onClick={() => exportRows(false)}><Download size={14}/>CSV</button>
          {!stats && <button disabled={!total || loading} onClick={() => exportRows(true)}>GeoJSON</button>}
        </div>
      </div>
      {filter && <button className="attr-filter" onClick={() => apply()} aria-label="Quitar filtro">
        <span>{filter.field === '*' ? 'Todos' : fieldLabel(filter.field)} {filter.op === 'equals' ? '=' : 'contiene'} «{filter.value}»</span><X size={14}/>
      </button>}
      <div className="attr-scroll" ref={viewport}>
        {!total ? <p>{loading ? 'Consultando datos de la vista…' : filter ? 'Sin resultados para este filtro.' : 'Acercate a la capa para ver los atributos.'}</p> :
          stats ? <table className="attr-summary">
            <thead><tr><th>{fieldLabel(groupedBy)}</th><th>Cantidad</th><th>% de registros</th>{metric && <><th>Valores válidos</th><th>Suma</th><th>Promedio</th></>}</tr></thead>
            <tbody>{groups.slice(start, end).map((g, i) => <tr key={i}>
              <td>{g.label ?? 'Sin dato'}</td><td>{format.format(g.count)}</td>
              <td><meter min="0" max={visible.length} value={g.count}/>{format.format(100 * g.count / visible.length)} %</td>
              {metric && <><td>{format.format(g.valid)}</td><td>{g.sum == null ? '—' : format.format(g.sum)}</td><td>{g.avg == null ? '—' : format.format(g.avg)}</td></>}
            </tr>)}</tbody>
          </table> : <table className="attr-rows">
            <thead><tr><th>Mapa</th>{fields.map(key => <th key={key} aria-sort={sort?.key !== key ? 'none' : sort.order === 1 ? 'ascending' : 'descending'}>
              <button onClick={() => { setSort({ key, order: sort?.key === key && sort.order === 1 ? -1 : 1 }); setPage(0); }}>
                {fieldLabel(key)}{sort?.key === key && (sort.order === 1 ? <ArrowUp size={13}/> : <ArrowDown size={13}/>)}
              </button>
            </th>)}</tr></thead>
            <tbody>{visible.slice(start, end).map((row, i) => <tr key={i} onClick={() => { if (!window.getSelection()?.toString()) select(row); }}>
              <td><button aria-label={'Ubicar e incluir en el informe, fila ' + (start + i + 1)} title="Ubicar e incluir en el informe"
                onClick={e => { e.stopPropagation(); select(row); }}><LocateFixed size={16}/></button></td>
              {fields.map(key => {
                const raw = row.feature.get(key);
                const value = key === AREA_FIELD && typeof raw === 'number' ? areaFormat.format(raw) : valueText(raw);
                return <td key={key} title={value}>{value}
                  {value !== '—' && /nomen|padron/i.test(key) && <button title={'Copiar ' + key} aria-label={'Copiar ' + key}
                    onClick={e => { e.stopPropagation(); void copy(value); }}><Copy size={13}/></button>}
                </td>;
              })}
            </tr>)}</tbody>
          </table>}
      </div>
      <footer>
        <span>{partial ? 'Cobertura parcial. Acercate para consultar más datos.' : stats ? 'Los cálculos excluyen valores vacíos o no numéricos.' : 'Seleccioná una fila para ubicarla e incluirla en el informe.'}</span>
        <button aria-label="Página anterior" disabled={!current} onClick={() => setPage(current - 1)}><ChevronLeft size={16}/></button>
        {total ? format.format(start + 1) + '–' + format.format(end) + ' de ' + format.format(total) : '0'}
        <button aria-label="Página siguiente" disabled={current >= last} onClick={() => setPage(current + 1)}><ChevronRight size={16}/></button>
      </footer>
    </section>
  );
}
