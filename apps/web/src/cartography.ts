import { networkByLayer } from './power/config';
import OlMap from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { unByKey } from 'ol/Observable';
import { baseTiles, type BaseQuality } from './baseTiles';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import { ScaleLine } from 'ol/control';
import { Fill, Stroke, Style, Circle, Text } from 'ol/style';
import { fromLonLat, transformExtent } from 'ol/proj';
import Feature from 'ol/Feature';
import type { StyleFunction } from 'ol/style/Style';
import type { Extent } from 'ol/extent';
import {
  BASES,
  DEPARTMENTS,
  keyOf,
  layerColor,
  MENDOZA,
  RIGHTS,
  type Display,
  type Base,
  type Displays,
} from './portalConfig';
import { createIrrigationRightStyle } from './irrigationRightsStyle';
import type { LayerDef } from './wfs';
import type { Batch, Results } from './viewport';

function symbol(color: string, width: number, fill: string) {
  return new Style({
    stroke: new Stroke({ color, width }),
    fill: new Fill({ color: fill }),
    image: new Circle({
      radius: 5,
      fill: new Fill({ color }),
      stroke: new Stroke({ color: 'white', width: 1.6 }),
    }),
  });
}
function overlay(style: Style | Style[], zIndex: number) {
  return new VectorLayer({ source: new VectorSource<Feature>({ wrapX: false }), style, zIndex });
}
const rightsStyle = createIrrigationRightStyle();
function styleFor(layer: LayerDef, pref: Display, base: Base, water: boolean): StyleFunction {
  if (water && layer.id === RIGHTS) return rightsStyle;
  const color = pref.color || layerColor(layer, base);
  const plain = symbol(color, layer.parcel ? 1 : 1.9, layer.parcel ? 'rgba(0,0,0,0)' : color + '25');
  const network = networkByLayer(layer.id);
  const halo = network && new Style({ stroke: new Stroke({ color: '#fffffff2', width: 4.6 }) });
  if (network) plain.setStroke(new Stroke({ color, width: 2.65, lineDash: [...network.dash] }));
  const text = new Text({
    font: 'bold 12px sans-serif',
    fill: new Fill({ color: '#102931' }),
    stroke: new Stroke({ color: '#fff', width: 3 }),
    overflow: true,
  });
  const labeled = new Style({
    stroke: plain.getStroke()!,
    fill: plain.getFill()!,
    text,
    image: plain.getImage()!,
  });
  const normalStyle = halo ? [halo, plain] : plain;
  const withText = halo ? [halo, labeled] : labeled;
  return (f, res) => {
    if (layer.id === DEPARTMENTS && res > 12) {
      text.setText(String(f.get('DEPARTAMEN') ?? ''));
      text.setOverflow(false);
      return labeled;
    }
    if (!pref.label || res > 2.5) return normalStyle;
    const label = String(f.get(pref.label) ?? '');
    if (!label) return normalStyle;
    text.setText(label);
    return withText;
  };
}

export function fit(map: OlMap, extent: Extent, side = false) {
  if (!extent.every(Number.isFinite)) return;
  const [w, h] = map.getSize()!;
  const mobile = w <= 760;
  const left = !mobile && w >= 1010 && document.querySelector('.workspace') ? 365 : 38;
  const padding = mobile ? [80, 69, side ? h * 0.57 : 80, 35] : [60, side ? 425 : 80, 65, left];
  map.getView().fit(extent, { maxZoom: 19.6, padding, duration: 350 });
}
export function zoomToLayer(map: OlMap, l?: LayerDef) {
  fit(map, transformExtent(l?.bbox ?? MENDOZA, 'EPSG:4326', 'EPSG:3857'));
}
export function makeMap(target: HTMLElement, center: number[], zoom: number) {
  const tile = new TileLayer({ zIndex: 0 });
  const selected = overlay([symbol('#113932', 5, 'transparent'), symbol('#ffdd58', 3, '#ffcb1e4d')], 500);
  const hover = overlay(symbol('#fffcef', 2.2, '#ffffff32'), 490);
  hover.set('skipReport', true);
  const drawings = overlay(symbol('#ff6d54', 2.8, '#ff715337'), 520);
  const measures = overlay(symbol('#1b97ff', 3, '#1a91ff38'), 530);
  const map = new OlMap({
    target,
    controls: [new ScaleLine({ minWidth: 80 })],
    layers: [tile, hover, selected, drawings, measures],
    view: new View({ center: fromLonLat(center), zoom, minZoom: 4, maxZoom: 22, enableRotation: false }),
  });
  const dynamic = new Map<
    string,
    { layer: VectorLayer<VectorSource<Feature>>; raster?: ImageLayer<ImageWMS>; batch?: Batch; styleKey?: string }
  >();
  function sync(
    defs: LayerDef[],
    data: Results,
    settings: Displays,
    base: Base,
    water: boolean,
    bare: boolean,
    notify: (s: string) => void,
  ) {
    drawings.setVisible(!bare);
    measures.setVisible(!bare);
    const used = new Set(defs.map((d) => d.id));
    for (const [id, { layer, raster }] of dynamic)
      if (!used.has(id)) {
        if (raster) {
          map.removeLayer(raster);
          raster.dispose();
        }
        map.removeLayer(layer);
        layer.dispose();
        dynamic.delete(id);
      }
    defs.forEach((def, index) => {
      const id = def.id;
      let item = dynamic.get(id);
      if (!item) {
        const layer = new VectorLayer({
          source: new VectorSource<Feature>({ wrapX: false }),
          declutter: true,
          renderBuffer: 30,
        });
        layer.set('def', def);
        map.addLayer(layer);
        item = { layer };
        dynamic.set(id, item);
      }
      const { layer } = item;
      const pref = settings[keyOf(def)] ?? {};
      layer.setVisible(!bare);
      layer.setZIndex(def.parcel ? 10 : 20 + index);
      // Explicit, translucent server image for context only. Never mix its pixels into WFS counts.
      const showWms =
        pref.wms &&
        !bare &&
        !pref.filter &&
        !def.predicate &&
        !(water && id === RIGHTS) &&
        !data[id]?.zoom &&
        !!(data[id]?.features.length || data[id]?.error);
      if (showWms && !item.raster) {
        const source = new ImageWMS({
          url: def.url.replace(/\/wfs$/, '/wms'),
          ratio: 1.1,
          crossOrigin: 'anonymous',
          params: { LAYERS: def.typeName, TRANSPARENT: true, FORMAT: 'image/png' },
          serverType: 'geoserver',
        });
        source.once('imageloaderror', () => notify('No se pudo cargar la referencia WMS de ' + def.name + '.'));
        item.raster = new ImageLayer({ source, zIndex: 5 });
        map.addLayer(item.raster);
      }
      if (item.raster) {
        item.raster.setVisible(!!showWms);
        item.raster.setOpacity(0.45 * (pref.opacity ?? 1));
      }

      layer.setOpacity(pref.opacity ?? (def.parcel ? 0.86 : 1));
      const styleKey = [pref.label, pref.color, base, water].join('|');
      if (styleKey !== item.styleKey) {
        layer.setStyle(styleFor(def, pref, base, water));
        if (def.parcel) layer.set('paperStyle', styleFor(def, pref, 'light', water), true);
        item.styleKey = styleKey;
      }
      if (data[id] !== item.batch) {
        const source = layer.getSource()!;
        source.clear(true);
        if (data[id]?.features.length) source.addFeatures(data[id].features);
        item.batch = data[id];
      }
    });
  }
  let releaseBase = () => {};
  function changeBase(base: Base, onQuality: (value: BaseQuality) => void) {
    releaseBase();
    const config = BASES[base];
    tile.set('baseName', config.name);
    target.classList.toggle('technical', base === 'light' || base === 'streets');
    tile.setVisible(base !== 'light');
    if (base === 'light') {
      tile.setSource(null);
      releaseBase = () => {};
      return;
    }
    const tiles = baseTiles(config, 160);
    tile.setSource(tiles.source);
    const update = () => {
      const size = map.getSize();
      if (size && tile.getSource() === tiles.source) onQuality(tiles.quality(map.getView(), size));
    };
    const listeners = [map.on('moveend', update), map.on('rendercomplete', update)];
    const reconnect = () => {
      if (tiles.hasGaps() && tile.getSource() === tiles.source) {
        onQuality('native');
        changeBase(base, onQuality);
      }
    };
    window.addEventListener('online', reconnect);
    releaseBase = () => {
      window.removeEventListener('online', reconnect);
      unByKey(listeners);
      tiles.dispose();
    };
  }
  function pick(pixel: number[], tolerance = 4) {
    const items: { layer: LayerDef; feature: Feature; name: string; parcel: boolean }[] = [];
    map.forEachFeatureAtPixel(
      pixel,
      (feature, owner) => {
        const layer = owner?.get('def') as LayerDef | undefined;
        if (layer && feature instanceof Feature)
          items.push({ feature, layer, name: layer.name, parcel: !!layer.parcel });
      },
      { hitTolerance: tolerance, layerFilter: (l) => !!l.get('def') },
    );
    return items;
  }
  function mark(f?: Feature, highlight = false) {
    const src = (highlight ? hover : selected).getSource()!;
    if (f && src.hasFeature(f)) return;
    src.clear(true);
    // Do not give editable overlays ownership of the WFS geometry.
    if (f) src.addFeature(f);
  }
  return {
    map,
    sync,
    changeBase,
    pick,
    mark,
    drawings: drawings.getSource()!,
    measures: measures.getSource()!,
    dispose() {
      releaseBase();
      map.setTarget(undefined);
      map.dispose();
      for (const { layer, raster } of dynamic.values()) {
        layer.dispose();
        raster?.dispose();
      }
      dynamic.clear();
    },
  };
}
export type Engine = ReturnType<typeof makeMap>;
