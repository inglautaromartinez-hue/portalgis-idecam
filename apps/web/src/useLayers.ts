import { useEffect, useMemo, useRef, useState } from 'react';
import { matches } from './matches';
import { catalog, FALLBACK, type LayerDef } from './wfs';
import { loadFrame, ViewCache, type Frame, type Results } from './viewport';
import { DEPARTMENTS, MIN_PARCEL_ZOOM, keyOf, PARCELS, RIGHTS, type Displays } from './portalConfig';
import { irrigationRightFromFeature } from './irrigationRightsStyle';

export function useLayers(
  frame: Frame | undefined,
  ids: string[],
  departments: string[],
  settings: Displays,
  hidden: string[],
  revision: number,
) {
  const [catalogue, setCatalogue] = useState(FALLBACK);
  const [state, setState] = useState('loading');
  const [raw, setRaw] = useState<Results>({});
  const rawRef = useRef(raw);
  const cache = useMemo(() => new ViewCache(), []);
  useEffect(() => {
    cache.clear();
    const c = new AbortController();
    setState('loading');
    const receive = (layers: LayerDef[]) => {
      if (!c.signal.aborted) setCatalogue(layers);
    };
    let partial = false;
    catalog(c.signal, receive, () => {
      partial = true;
    })
      .then((layers) => {
        if (!c.signal.aborted) {
          receive(layers);
          setState(partial ? 'partial' : 'ready');
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setState('fallback');
      });
    return () => c.abort();
  }, [revision, cache]);
  // Give the provincial view a navigable boundary layer until parcel details are useful.
  const overview = !!frame && frame.zoom < MIN_PARCEL_ZOOM && ids.includes(PARCELS) && !ids.includes(DEPARTMENTS);
  const active = useMemo(
    () =>
      catalogue.filter(
        (l) =>
          (ids.includes(keyOf(l)) || (overview && l.id === DEPARTMENTS)) &&
          (!l.parcel || !departments.length || departments.includes(l.parcel)),
      ),
    [catalogue, ids, departments, overview],
  );
  // Adding IGN metadata must not restart parcel requests already in flight.
  const sourceKey = JSON.stringify(active.map((l) => [l.id, l.typeName, l.url, l.minZoom]));
  useEffect(() => {
    if (!frame) return;
    const c = new AbortController();
    const timer = window.setTimeout(() => {
      void loadFrame(active, frame, cache, rawRef.current, c.signal, (r) => {
        rawRef.current = r;
        setRaw(r);
      });
    }, 120);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [frame, sourceKey, revision, cache]);
  const filtered = useMemo(() => {
    const output: Results = {};
    for (const layer of active) {
      const data = raw[layer.id];
      if (!data) continue;
      const filter = settings[keyOf(layer)]?.filter;
      const water = hidden.length > 0 && layer.id === RIGHTS;
      output[layer.id] =
        !filter && !water
          ? data
          : {
              ...data,
              features: data.features.filter(
                (f) => matches(f, filter) && (!water || !hidden.includes(irrigationRightFromFeature(f) ?? 'NULL')),
              ),
            };
    }
    return output;
  }, [raw, active, settings, hidden]);
  const grouped = useMemo(
    () =>
      ids
        .map((id) => {
          const defs = active.filter((l) => keyOf(l) === id);
          const batches = defs.map((l) => filtered[l.id]);
          const count = batches.reduce((n, b) => n + (b?.features.length ?? 0), 0);
          const errors = batches.filter((b) => b?.error);
          const zoom = batches.find((b) => b?.zoom)?.zoom;
          return {
            id,
            def: defs[0],
            name: id === PARCELS ? 'Parcelario provincial' : defs[0]?.name || id,
            loading: batches.some((b) => !b || b.loading),
            partial: batches.some((b) => b?.partial),
            errors: errors.length,
            error: errors[0]?.error,
            zoom,
            count,
            defs,
          };
        })
        .filter((g) => !!g.def),
    [ids, active, filtered],
  );
  return { catalogue, state, active, raw, filtered, grouped };
}
export type Group = ReturnType<typeof useLayers>['grouped'][number];
