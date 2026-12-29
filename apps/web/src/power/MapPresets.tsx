import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Droplets, Eye, EyeOff, Grid2x2, Map, X, Zap } from 'lucide-react';
import type { Displays } from '../portalConfig';
import type { Group } from '../useLayers';
import { NETWORKS } from './config';

type SwitchProps = { power: boolean; water: boolean; choosePower: () => void; chooseWater: () => void; restore: () => void };

export function MapPresets(p: SwitchProps) {
  const [open, show] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!root.current?.contains(e.target as Node)) show(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  const choices = [
    { name: p.power || p.water ? 'Volver a mi mapa' : 'Mapa general', description: 'Parcelario y capas elegidas', icon: Grid2x2,
      active: !p.power && !p.water, action: p.restore },
    { name: 'Redes eléctricas', description: 'Tendidos y franjas por parcela', icon: Zap, active: p.power, action: p.choosePower },
    { name: 'Derechos de riego', description: 'Derechos y red de riego', icon: Droplets, active: p.water, action: p.chooseWater },
  ];
  const Icon = p.power ? Zap : p.water ? Droplets : Map;
  return <div ref={root} className="map-presets" onKeyDown={e => {
    if (open && e.key === 'Escape') { e.preventDefault(); show(false); trigger.current?.focus(); }
  }}>
    <button ref={trigger} className="preset-trigger" aria-label="Mapas temáticos" title="Mapas temáticos"
      aria-expanded={open} data-active={p.power || p.water} onClick={() => show(!open)}>
      <Icon size={16}/><strong>{p.power ? 'Redes' : p.water ? 'Riego' : 'Mapas'}</strong><ChevronDown size={14}/>
    </button>
    {open && <section className="preset-choices" aria-label="Elegí un mapa">
      <h2>Mapas temáticos</h2>
      {choices.map(({name, description, active, action, icon: Symbol}) =>
        <button key={name} aria-pressed={active} onClick={() => { show(false); action(); }}>
          <Symbol/><div>{name}<small>{description}</small></div>{active ? <Check size={16}/> : <ChevronRight size={16}/>}
        </button>)}
    </section>}
  </div>;
}

export function PowerLegend({ ids, settings, groups, context, toggle, leave, retry }: {
  ids: string[]; settings: Displays; groups: Group[]; context: string;
  toggle: (id: string) => void; leave: () => void; retry: () => void;
}) {
  return <section className="power-legend">
    <header><Zap size={17}/><h3>Redes eléctricas</h3>
      <button aria-label="Salir de redes eléctricas" title="Volver a mi mapa" onClick={leave}><X size={16}/></button>
    </header>
    <p>Elegí una parcela para calcular la franja de referencia.</p>
    {NETWORKS.map(n => {
      const active = ids.includes(n.layer);
      const g = groups.find(g => g.id === n.layer);
      const color = settings[n.layer]?.color || n.color;
      return <button key={n.id} className="net-toggle" onClick={() => toggle(n.layer)} aria-pressed={active}>
        <svg width="34" height="14" viewBox="0 0 34 14" aria-hidden="true">
          <path d="M1 7H33" stroke="white" strokeWidth="5"/>
          <path d="M1 7H33" stroke={color} strokeWidth="3" strokeDasharray={n.dash.join(' ') || undefined}/>
        </svg>
        {n.label}
        {active && <small>{!g || g.errors ? 'Incompleta' : g.loading ? 'Cargando…' :
          settings[n.layer]?.filter && g.zoom ? 'Acercate' : context === 'error' && g.zoom ? 'Incompleta' :
          g.zoom ? 'Vista general' : g.partial ? 'Parcial' : g.count + ' en vista'}</small>}
        {active ? <Eye size={16}/> : <EyeOff size={16}/>}
      </button>;
    })}
    {context === 'error' ? <button className="link" onClick={retry}>Vista general incompleta · Reintentar</button>
      : <small>{context === 'loading' ? 'Cargando trazado…' : 'El cálculo consulta las cuatro redes, incluso las ocultas.'}</small>}
  </section>;
}
