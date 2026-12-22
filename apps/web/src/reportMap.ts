import Map from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import { baseTiles } from './baseTiles';
import VectorSource from 'ol/source/Vector';
import { unByKey } from 'ol/Observable';
import { getPointResolution, toLonLat, transformExtent } from 'ol/proj';
import Polygon from 'ol/geom/Polygon';
import { BASES } from './portalConfig';

export type ReportBase = 'current' | 'satellite' | 'streets' | 'plain' | 'none';

function mapInfo(map: Map) {
  const view = map.getView();
  const center = view.getCenter()!;
  const size = map.getSize()!;
  const [w,h] = size;
  const coords = [[0,0],[w,0],[w,h],[0,h],[0,0]].map(p => map.getCoordinateFromPixel(p));
  const projection = view.getProjection();
  const resolution = view.getResolution()!;
  return {
    area: new Polygon([coords]), size, center, projection, resolution,
    rotation: view.getRotation(), zoom: view.getZoom()!,
    bounds: transformExtent(view.calculateExtent(size), projection, 'EPSG:4326'),
    location: toLonLat(center, projection),
    widthMeters: w * getPointResolution(projection, resolution, center, 'm'),
  };
}

function render(map: Map, signal: AbortSignal) {
  return new Promise<boolean>(resolve => {
    function finish(ok: boolean) {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      unByKey(key);
      resolve(ok);
    }
    const cancel = () => finish(false);
    const timer = window.setTimeout(cancel, 14000);
    const key = map.once('rendercomplete', () => finish(true));
    signal.addEventListener('abort', cancel, { once: true });
    map.renderSync();
  });
}

function composite(map: Map, ratio: number, satellite = false) {
  const [width, height] = map.getSize()!;
  const out = document.createElement('canvas');
  out.width = Math.round(width * ratio);
  out.height = Math.round(height * ratio);
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  for (const canvas of map.getViewport()!.querySelectorAll<HTMLCanvasElement>('.ol-layer canvas, canvas.ol-layer')) {
    if (!canvas.width || !canvas.height) continue;
    ctx.globalAlpha = Number(canvas.parentElement?.style.opacity || canvas.style.opacity || 1);
    const transform = canvas.style.transform
      ? new DOMMatrix(canvas.style.transform)
      : new DOMMatrix().scale(width / canvas.width, height / canvas.height);
    ctx.setTransform(new DOMMatrix().scale(ratio).multiply(transform));
    ctx.drawImage(canvas, 0, 0);
  }
  // Keep linework lossless on paper. Photos use high-quality JPEG, with the
  // scale, corner and measurement labels printed separately as selectable text.
  return satellite ? out.toDataURL('image/jpeg', .96) : out.toDataURL('image/png');
}

// El mapa de impresión tiene su propio DOM y su propia vista. Nunca se modifica el original.
export async function captureReport(map: Map, base: ReportBase, signal: AbortSignal) {
  const info = mapInfo(map);
  const empty = { ...info, image: '', credit: '', warning: '', paper: false };
  if (base === 'none') return empty;
  const original = map.getLayers().item(0) as TileLayer;
  const current = Object.values(BASES).find(config => config.name === original.get('baseName')) || BASES.satellite;
  const config = base === 'current' ? (original.getVisible() ? current : null)
    : base === 'plain' ? null : BASES[base];
  // A fresh source detects failed tiles even when the live view already cached the error.
  const tiles = config ? baseTiles(config) : undefined;
  const source = tiles?.source;
  const credit = config ? [config.name, config.attribution].join(' · ') : 'Fondo técnico';
  const [w, h] = info.size;
  const ratio = Math.min(3, 3200 / Math.max(w,h));
  const target = document.createElement('div');
  target.style.cssText = `position:fixed;left:-200vw;top:0;width:${w}px;height:${h}px;pointer-events:none;`;
  target.setAttribute('aria-hidden', 'true');
  document.body.appendChild(target);
  const tile = new TileLayer({ className: 'ol-layer report-base', source, visible: !!source });
  const visible = map.getAllLayers()
    .filter((layer): layer is VectorLayer => layer instanceof VectorLayer && !layer.get('skipReport') && layer.isVisible(map.getView()));
  const vectors = visible.map(layer => new VectorLayer({
      // Freeze membership while WFS requests for the next view may still be running.
      source: new VectorSource({ features: layer.getSource()?.getFeatures(), wrapX: false }),
      opacity: layer.getOpacity(), style: layer.getStyle(),
      zIndex: layer.getZIndex(), declutter: layer.getDeclutter(), renderOrder: layer.getRenderOrder() ?? undefined,
    }));
  function paperStyles() {
    visible.forEach((layer, index) => {
      const style = layer.get('paperStyle');
      if (style) vectors[index].setStyle(style);
    });
  }
  if (!config || config === BASES.streets) paperStyles();
  const copy = new Map({
    target, controls: [], interactions: [], pixelRatio: ratio, layers: [tile, ...vectors],
    view: new View({
      center: info.center, resolution: info.resolution, rotation: info.rotation,
      projection: info.projection, maxZoom: 28, constrainOnlyCenter: true,
    }),
  });
  let errors = false;
  const errorKey = source?.on('tileloaderror', () => { errors = true; });
  try {
    const loaded = await render(copy, signal);
    signal.throwIfAborted();
    if (loaded && !errors && !tiles?.hasGaps()) {
      try {
        const scaled = !!tiles && (tiles.wasEnlarged() || info.zoom > 19);
        return { ...empty, image: composite(copy, ratio, config === BASES.satellite), paper: !config || config === BASES.streets,
          credit: scaled ? credit + ' · Imagen ampliada' : credit };
      } catch { /* Una base sin CORS obliga a regenerar los lienzos. */ }
    }
    copy.removeLayer(tile);
    paperStyles();
    copy.renderSync();
    return {
      ...empty, image: composite(copy, ratio), credit: 'Fondo técnico', paper: true,
      warning: 'La base no se pudo capturar completa. Se imprimen las capas vectoriales sobre fondo blanco.',
    };
  } finally {
    if (errorKey) unByKey(errorKey);
    copy.dispose();
    target.remove();
    for (const layer of vectors) {
      layer.getSource()?.clear(true);
      layer.dispose();
    }
    tile.dispose();
    tiles?.dispose();
  }
}

export type ReportMap = Awaited<ReturnType<typeof captureReport>>;
