import { useEffect, useState } from 'react';
import type OlMap from 'ol/Map';
import { unByKey } from 'ol/Observable';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import type { ImageSourceEvent } from 'ol/source/Image';
import type { Displays } from '../portalConfig';
import type { Group } from '../useLayers';
import { NETWORKS, WFS_URL } from './config';

type State = 'loading' | 'ready' | 'error' | 'off';

// Only static layer names, validated hex colours and numeric styles enter the SLD.
function namedLayer(network: typeof NETWORKS[number], color: string, opacity: number) {
  const stroke = (paint: string, width: number, dash = '') =>
    '<LineSymbolizer><Stroke>' +
    `<CssParameter name="stroke">${paint}</CssParameter>` +
    `<CssParameter name="stroke-width">${width}</CssParameter>` +
    `<CssParameter name="stroke-opacity">${opacity}</CssParameter>` +
    (dash ? `<CssParameter name="stroke-dasharray">${dash}</CssParameter>` : '') +
    '</Stroke></LineSymbolizer>';
  return `<NamedLayer><Name>${network.layer}</Name><UserStyle><FeatureTypeStyle><Rule>` +
    stroke('#ffffff', 3.6) + stroke(color, 2, network.dash.join(' ')) +
    '</Rule></FeatureTypeStyle></UserStyle></NamedLayer>';
}

// One overview image for all zoom-limited or incomplete sources. Its pixels
// must never participate in identification, parcel analysis, counts or reports.
export function usePowerContext(
  map: OlMap | undefined, ids: string[], prefs: Displays, grouped: Group[], enabled: boolean, revision: number,
): State {
  const [state, setState] = useState<State>('off');
  const active = enabled ? NETWORKS.filter(({ layer }) => {
    const g = grouped.find(group => group.id === layer);
    return ids.includes(layer) && !prefs[layer]?.filter && prefs[layer]?.opacity !== 0 &&
      !!(g && (g.zoom || g.errors || g.partial));
  }) : [];
  // Primitive effect keys keep unrelated WFS progress and new object identities
  // from restarting a request. OpenLayers handles pan/zoom on this same source.
  const layers = active.map(n => n.layer).join(',');
  const styles = active.map(n => {
    const { color, opacity } = prefs[n.layer] ?? {};
    return namedLayer(n, color && /^#[a-f\d]{6}$/i.test(color) ? color : n.color,
      typeof opacity === 'number' && Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1);
  }).join('');

  useEffect(() => {
    if (!map || !layers) {
      setState('off');
      return;
    }
    setState('loading');
    const source = new ImageWMS({
      url: WFS_URL.replace(/\/wfs$/, '/wms'),
      crossOrigin: 'anonymous', ratio: 1.12, hidpi: false, serverType: 'geoserver',
      params: {
        LAYERS: layers, TRANSPARENT: true, FORMAT: 'image/png',
        SLD_BODY: '<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld">' +
          styles + '</StyledLayerDescriptor>',
      },
    });
    const layer = new ImageLayer({ source, zIndex: 8, opacity: 0.85 });
    layer.set('skipReport', true);
    let current: ImageSourceEvent['image'] | undefined;
    const keys = [
      source.on('imageloadstart', ({ image }) => {
        current = image;
        setState('loading');
      }),
      source.on('imageloadend', ({ image }) => {
        if (current === image) setState('ready');
      }),
      source.on('imageloaderror', ({ image }) => {
        if (current === image) setState('error');
      }),
    ];
    // Coalesce simultaneous layer toggles, WFS updates and opacity changes.
    const timer = window.setTimeout(() => map.addLayer(layer), 100);
    return () => {
      window.clearTimeout(timer);
      unByKey(keys);
      map.removeLayer(layer);
      layer.dispose();
      source.dispose();
    };
  }, [map, layers, styles, revision]);
  return !map || !layers ? 'off' : state === 'off' ? 'loading' : state;
}
