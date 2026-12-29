import { useEffect, useMemo, useState } from 'react';
import type OlMap from 'ol/Map';
import GeoJSON from 'ol/format/GeoJSON';
import VectorSource from 'ol/source/Vector';
import VectorLayer from 'ol/layer/Vector';
import { Fill, Stroke, Style } from 'ol/style';
import type { Hit } from '../portalConfig';
import { nc } from '../portalConfig';
import type { Parcel, Networks, PowerResult } from './compute';
import { fetchPower } from './fetchPower';
import { type Scenario } from './config';

const json = new GeoJSON({ featureProjection: 'EPSG:3857', dataProjection: 'EPSG:4326' });
type Input = { parcel: Parcel; digits: string };
export type Study = Input & { result?: PowerResult; error?: string; busy: boolean };
type Sources = { input: Input; networks?: Networks; error?: string };
type Output = { input: Input; medium: Scenario; result?: PowerResult; error?: string };

export function usePowerStudy(map: OlMap | undefined, hit: Hit | undefined,
  medium: Scenario, revision: number, bare: boolean) {
  // Only real parcels selected by the portal can reach this hook. Neither the
  // approximate NC marker nor other layer geometries may become a study.
  const f = hit?.layer.parcel ? hit.feature : undefined;
  const input = useMemo<Input | undefined>(() => {
    const g = f?.getGeometry();
    if (!g || !f || !['MultiPolygon', 'Polygon'].includes(g.getType())) return;
    const digits = nc(f).replace(/\D/g, '');
    if (!/^\d{16}(\d{5})?$/.test(digits)) return;
    const geometry = json.writeGeometryObject(g) as Parcel['geometry'];
    return { digits, parcel: { type: 'Feature', properties: {}, geometry } };
  }, [f, revision]);
  const [data, sources] = useState<Sources>();
  const [done, finish] = useState<Output>();
  useEffect(() => {
    if (!input) { sources(undefined); finish(undefined); return; }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetchPower(input.parcel, ctrl.signal).then(networks => {
        if (!ctrl.signal.aborted) sources({ input, networks });
      }).catch(() => {
        if (!ctrl.signal.aborted) sources({ input, error: 'No se pudo consultar el entorno de la parcela.' });
      });
    }, 120);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [input]);

  // Scenario changes reuse the four responses, even if the user pans or zooms.
  const networks = data?.input === input ? data?.networks : undefined;
  useEffect(() => {
    if (!input || !networks) return;
    let worker: Worker | undefined;
    let active = true;
    const stop = () => { active = false; clearTimeout(timer); worker?.terminate(); };
    const complete = (result?: PowerResult) => {
      if (!active) return;
      stop();
      finish(result ? { input, medium, result } : {
        input, medium, error: 'No se pudo calcular la franja. Verificá la geometría y la extensión de la parcela.',
      });
    };
    const timer = setTimeout(() => complete(), 20000);
    try {
      worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = e => complete(e.data.result);
      worker.onerror = () => complete();
      worker.onmessageerror = () => complete();
      worker.postMessage({ parcel: input.parcel, networks, medium });
    } catch { complete(); }
    return stop;
  }, [input, networks, medium]);
  const output = done?.input === input && done?.medium === medium ? done : undefined;
  const result = output?.result;
  const error = (data?.input === input && data?.error) || output?.error;
  useEffect(() => {
    if (!map || !result || bare || !result.affected) return;
    // The highlighted area is the union clipped to this lot. The context
    // switches only control the four background networks.
    const source = new VectorSource({ wrapX: false });
    const layer = new VectorLayer({ source, zIndex: 505 });
    const add = (geometry: object, style: Style | Style[]) => {
      const feature = json.readFeature(geometry);
      if (Array.isArray(feature)) return;
      feature.setStyle(style);
      source.addFeature(feature);
    };
    for (const [shape, fill, outline] of [
      [result.overlapMax, 'rgba(255,127,43,.45)', '#b5450f'],
      [result.overlapMin, 'rgba(240,72,9,.56)', '#9d2a00'],
    ] as const) {
      if (shape) add(shape, new Style({ fill: new Fill({ color: fill }), stroke: new Stroke({ color: outline, width: 1.4 }) }));
    }
    const line = ['#fff', '#be3909'].map((color, i) =>
      new Style({ stroke: new Stroke({ color, width: i ? 3.2 : 5.5 }), zIndex: 2 + i }));
    for (const feature of result.view.lines.features) add(feature, line);
    map.addLayer(layer);
    return () => { map.removeLayer(layer); layer.dispose(); source.clear(true); };
  }, [result, map, bare]);
  return input ? { ...input, result, error, busy: !result && !error } satisfies Study : undefined;
}
