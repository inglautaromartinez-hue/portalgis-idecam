import { PowerLegend } from './power/MapPresets';
import { networkByLayer } from './power/config';
import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CloudOff,
  Droplets,
  Eye,
  EyeOff,
  Focus,
  Grid2x2,
  History,
  LandPlot,
  Layers3,
  Library,
  LoaderCircle,
  Map,
  MapPinned,
  PanelLeftClose,
  Pentagon,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Table2,
  Tags,
  UtilityPole,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import {
  BASES,
  keyOf,
  layerColor,
  norm,
  number,
  PARCELS,
  type Base,
  type Display,
  type Displays,
} from './portalConfig';
import type { LayerDef } from './wfs';
import type { Group } from './useLayers';

const icons: Record<string, typeof Map> = {
  'Límites y territorio': Map,
  Servicios: Zap,
  Irrigación: Waves,
  'Intervenciones CAM': LandPlot,
  Infraestructura: UtilityPole,
  IDECAM: Library,
  IGN: MapPinned,
  Históricas: History,
};
const palettes = ['#80f8eb', '#ffffff', '#ffee77', '#f57952', '#1479bc', '#00776f'];
interface Props {
  power: boolean;
  powerPanel: () => void;
  leavePower: () => void;
  context: string;
  catalogue: LayerDef[];
  groups: Group[];
  state: string;
  ids: string[];
  toggle: (id: string) => void;
  base: Base;
  basemap: (b: Base) => void;
  departments: string[];
  setDepartments: (v: string[]) => void;
  settings: Displays;
  update: (id: string, d: Display) => void;
  close: () => void;
  zoom: (l?: LayerDef) => void;
  table: (id: string) => void;
  retry: () => void;
  water: boolean;
  waterPanel: () => void;
  mobile: boolean;
}
function BaseGallery({ base, basemap }: { base: Base; basemap: (b: Base) => void }) {
  return (
    <div className="base-gallery">
      <h3>Mapa base</h3>
      <div>
        {(Object.keys(BASES) as Base[]).map((b) => {
          const url = BASES[b].url.replace('{x}', '20235').replace('{y}', '39114').replace('{z}', '16');
          return (
            <button key={b} aria-pressed={base === b} onClick={() => basemap(b)}>
              <span className={b} style={url ? { backgroundImage: 'url("' + url + '")' } : undefined}>
                {base === b && <Check />}
              </span>
              {BASES[b].name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Layers(p: Props) {
  const [expanded, setExpanded] = useState<string>('');
  const [tab, change] = useState<'map' | 'catalog'>('map');
  const [filter, text] = useState('');
  const [section, sectionTo] = useState('');
  const [deps, showDeps] = useState(false);
  const departments = p.catalogue.filter((l) => l.parcel).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const cats = useMemo(
    () =>
      Object.keys(icons)
        .map((group) => ({
          group,
          layers: p.catalogue.filter(
            (l) =>
              l.group === group &&
              norm(l.name + ' ' + l.typeName + ' ' + l.group + ' ' + (l.geometry ?? '')).includes(norm(filter)),
          ),
        }))
        .filter((g) => g.layers.length),
    [p.catalogue, filter],
  );
  function goCatalog(group = '') {
    sectionTo(group);
    text('');
    change('catalog');
  }
  function switchDepartment(code: string) {
    const all = departments.map((l) => l.parcel!);
    const previous = p.departments.length ? p.departments : all;
    const result = previous.includes(code) ? previous.filter((c) => c !== code) : [...previous, code];
    if (!result.length) p.toggle(PARCELS);
    p.setDepartments(result.length === all.length ? [] : result);
  }
  function renderLayer(g: Group) {
    const { def, id } = g;
    const parcel = id === PARCELS;
    const pref = p.settings[id] ?? {};
    const color = pref.color || layerColor(def, p.base);
    const opened = expanded === id;
    const label = g.zoom
      ? 'Acercate al nivel ' + g.zoom
      : g.loading
        ? 'Actualizando…'
        : g.errors
          ? 'Error en ' + g.errors + ' servicio(s)'
          : number(g.count) + (g.partial ? ' · vista parcial' : g.count === 1 ? ' objeto' : ' objetos');
    return (
      <section className="active-layer" key={id}>
        <div className="layer-name">
          <button
            className="swatch"
            style={{ backgroundColor: color + '27', color, borderColor: color }}
            title="Configurar estilo"
            onClick={() => setExpanded(opened ? '' : id)}
            aria-label={'Estilo de ' + g.name}
          >
            {parcel ? <Grid2x2 /> : <Pentagon />}
          </button>
          <button className="truncate" aria-expanded={opened} onClick={() => setExpanded(opened ? '' : id)}>
            <b>{g.name}</b>
            <small className={g.errors || g.partial ? 'caution' : ''}>
              {g.loading && <LoaderCircle className="spin" />}
              {label}
              {pref.filter ? ' · filtrado' : ''}
            </small>
          </button>
          <button
            className="icon"
            title="Configurar capa"
            aria-label={'Configurar ' + g.name}
            aria-pressed={opened}
            onClick={() => setExpanded(opened ? '' : id)}
          >
            <SlidersHorizontal />
          </button>
          <button
            className="icon eye"
            title="Ocultar"
            aria-label={'Ocultar ' + g.name}
            onClick={() => p.toggle(id)}
          >
            <Eye />
          </button>
        </div>
        {opened && (
          <div className="preferences">
            <label>
              Opacidad
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={Math.round((pref.opacity ?? (parcel ? 0.86 : 1)) * 100)}
                onChange={(e) => p.update(id, { opacity: Number(e.target.value) / 100 })}
              />
              <b>{Math.round((pref.opacity ?? (parcel ? 0.86 : 1)) * 100)}%</b>
            </label>
            <div className="palette">
              Color
              {palettes.map((c) => (
                <button
                  key={c}
                  aria-label={'Color ' + c}
                  aria-pressed={color === c}
                  style={{ background: c }}
                  onClick={() => p.update(id, { color: c })}
                />
              ))}
              <input
                type="color"
                value={color}
                aria-label="Color personalizado"
                onChange={(e) => p.update(id, { color: e.target.value })}
              />
            </div>
            {parcel && (
              <>
                <label>
                  <Tags size={15} />
                  Etiquetas
                  <select value={pref.label || ''} onChange={(e) => p.update(id, { label: e.target.value })}>
                    <option value="">Sin etiquetas</option>
                    <option value="PADRON">Padrón</option>
                    <option value="NOMENCLATU">Nomenclatura</option>
                    <option value="NRO_PLANO">Plano</option>
                  </select>
                </label>
                {pref.label && <small>Visibles desde el nivel 16 cuando hay espacio.</small>}
                <button className="dep" onClick={() => showDeps(!deps)}>
                  {p.departments.length || departments.length} departamentos
                  <ChevronsUpDown size={15} />
                </button>
                {deps && (
                  <div className="department-list">
                    <button className="link" onClick={() => p.setDepartments([])}>
                      Activar todos
                    </button>
                    {departments.map((l) => (
                      <div key={l.id}>
                        <label>
                          <input
                            type="checkbox"
                            checked={!p.departments.length || p.departments.includes(l.parcel!)}
                            onChange={() => switchDepartment(l.parcel!)}
                          />
                          {l.name}
                        </label>
                        <button className="link" onClick={() => p.setDepartments([l.parcel!])}>
                          Solo
                        </button>
                        <button className="icon" title={'Ir a ' + l.name} onClick={() => p.zoom(l)}>
                          <Focus />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            <button
              className="link"
              onClick={() =>
                p.zoom(
                  parcel
                    ? departments.find((l) => p.departments.length === 1 && p.departments.includes(l.parcel!))
                    : def,
                )
              }
            >
              <Focus size={15} />
              Ir a la extensión
            </button>
            {!def.predicate && !(p.power && networkByLayer(id)) && (
              <label>
                <input
                  type="checkbox"
                  checked={!!pref.wms}
                  onChange={(e) => p.update(id, { wms: e.target.checked })}
                />
                Referencia WMS
              </label>
            )}
            {pref.wms && (
              <small>
                Imagen adicional del servidor. Se oculta con filtros y al imprimir. La tabla usa solo objetos WFS.
              </small>
            )}
            {g.error && (
              <p className="warning">
                {g.error}{' '}
                <button className="link" onClick={p.retry}>
                  Reintentar
                </button>
              </p>
            )}
            {!parcel && <small>{def.typeName}</small>}
          </div>
        )}
        <div className="row-tools">
          <button onClick={() => p.table(id)}>
            <Table2 />
            Tabla de atributos
          </button>
          {parcel && (
            <button
              aria-pressed={!!pref.label}
              title="Alternar etiquetas de padrón"
              onClick={() => p.update(id, { label: pref.label ? '' : 'PADRON' })}
            >
              <Tags />
              {pref.label ? 'Ocultar rótulos' : 'Etiquetar'}
            </button>
          )}
          {pref.filter && <button onClick={() => p.update(id, { filter: undefined })}>Quitar filtro</button>}
        </div>
      </section>
    );
  }
  return (
    <aside className="workspace" aria-label="Capas del mapa">
      <header className="drawer-head">
        <h2>
          <Layers3 />
          Capas del mapa
        </h2>
        <button className="icon" onClick={p.close} aria-label="Cerrar capas">
          {p.mobile ? <X /> : <PanelLeftClose />}
        </button>
      </header>
      <div className="tabs">
        <button aria-pressed={tab === 'map'} onClick={() => change('map')}>
          Activas <span>{p.groups.length}</span>
        </button>
        <button aria-pressed={tab === 'catalog'} onClick={() => goCatalog()}>
          Catálogo
        </button>
      </div>
      <div className="ws-scroll" key={tab}>
        {tab === 'map' ? (
          <>
            {!p.ids.includes(PARCELS) && (
              <button className="restore" onClick={() => p.toggle(PARCELS)}>
                <EyeOff />
                Parcelario provincial
                <Plus />
              </button>
            )}
            {p.power && <PowerLegend {...p} leave={p.leavePower} />}
            {p.groups.filter(g => !p.power || !networkByLayer(g.id)).map(renderLayer)}
            {p.power && p.groups.some(g => networkByLayer(g.id)) && <details className="net-extra">
              <summary>Estilos y tablas de redes</summary>
              {p.groups.filter(g => networkByLayer(g.id)).map(renderLayer)}
            </details>}
            <div className="heading">
              <h3>Agregar capas</h3>
              <button className="link" onClick={() => goCatalog()}>
                Ver todas <ChevronRight />
              </button>
            </div>
            <div className="cats">
              {!p.power && <button className="power-open" onClick={p.powerPanel}>
                <Zap/>Redes eléctricas<ChevronRight/>
              </button>}
              {['Límites y territorio', 'Servicios', 'Intervenciones CAM', 'Infraestructura'].map((group) => {
                const Icon = icons[group];
                return (
                  <button key={group} onClick={() => goCatalog(group)}>
                    <Icon />
                    {group}
                    <ChevronRight />
                  </button>
                );
              })}
              <button className={p.water ? 'on' : ''} onClick={p.waterPanel}>
                <Droplets />
                Derechos de riego
                <ChevronRight />
              </button>
            </div>
            <BaseGallery base={p.base} basemap={p.basemap} />
          </>
        ) : (
          <>
            <label className="catalog-filter">
              <Search size={18} />
              <input
                aria-label="Filtrar catálogo"
                value={filter}
                placeholder="Nombre, tema u origen"
                onChange={(e) => text(e.target.value)}
              />
              {filter && (
                <button onClick={() => text('')}>
                  <X size={16} />
                </button>
              )}
            </label>
            {!filter && (
              <button
                className="catalog-parcels"
                onClick={() => {
                  if (!p.ids.includes(PARCELS)) p.toggle(PARCELS);
                  setExpanded(PARCELS);
                  showDeps(true);
                  change('map');
                }}
              >
                <Grid2x2 />
                Parcelario provincial <ChevronRight />
              </button>
            )}
            {cats.map(({ group, layers }) => {
              const Icon = icons[group];
              const opened = !!filter || section === group;
              return (
                <section key={group} className="catalog-group">
                  <button
                    aria-expanded={opened}
                    onClick={() => {
                      sectionTo(section === group ? '' : group);
                      if (filter) text('');
                    }}
                  >
                    <Icon />
                    {group}
                    <small>{layers.length}</small>
                    {opened ? <ChevronDown /> : <ChevronRight />}
                  </button>
                  {opened && layers.length > 1 && layers.length <= 20 && (
                    <button
                      className="link"
                      onClick={() => {
                        const turnOn = layers.some((l) => !p.ids.includes(l.id));
                        layers.forEach((l) => {
                          if (p.ids.includes(l.id) !== turnOn) p.toggle(l.id);
                        });
                      }}
                    >
                      {layers.every((l) => p.ids.includes(l.id)) ? 'Quitar grupo' : 'Activar grupo'}
                    </button>
                  )}
                  {opened &&
                    layers.map((l) => {
                      const enabled = p.ids.includes(keyOf(l));
                      return (
                        <div key={l.id} className="catalog-item">
                          <button title={l.typeName} aria-pressed={enabled} onClick={() => p.toggle(l.id)}>
                            <span style={{ background: l.color }} />
                            {l.name}
                            {enabled ? <Check /> : <Plus />}
                          </button>
                          {l.bbox && (
                            <button className="icon" aria-label={'Ir a ' + l.name} onClick={() => p.zoom(l)}>
                              <Focus />
                            </button>
                          )}
                        </div>
                      );
                    })}
                </section>
              );
            })}
            {!cats.length && <p className="note">No se encontraron capas con ese nombre.</p>}
          </>
        )}
      </div>
      <div className="ws-bottom">
        <span>
          {p.state === 'loading' ? (
            <LoaderCircle className="spin" />
          ) : p.state === 'fallback' ? (
            <CloudOff />
          ) : (
            <i />
          )}
          {p.state === 'fallback'
            ? 'Catálogo de respaldo'
            : p.state === 'loading'
              ? 'Actualizando catálogo…'
              : p.state === 'partial'
                ? 'Catálogo parcial · WFS'
                : 'IDECAM + IGN · WFS'}
        </span>
        <button
          className="icon"
          title="Volver a consultar servicios"
          aria-label="Actualizar servicios"
          onClick={p.retry}
        >
          <RefreshCw />
        </button>
      </div>
    </aside>
  );
}
