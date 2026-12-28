import { useEffect, useState } from 'react';
import { FileDown, Ruler, Table2 } from 'lucide-react';
import Feature from 'ol/Feature.js';
import type Map from 'ol/Map.js';
import LineString from 'ol/geom/LineString.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import { Fill, Stroke, Style, Text } from 'ol/style.js';
import { parcelRings, sideLength, vertexCsv, type Ring } from './parcelCad';
import { parcelDxf } from './parcelDxf';
import './parcelTools.css';

interface Props {
  map: Map;
  feature: Feature;
  name: string;
  notify: (message: string) => void;
}

function dimensionLayer(rings: Ring[]) {
  const fill = new Fill({ color: '#ffffff' });
  const stroke = new Stroke({ color: '#102931', width: 4 });
  const lines = rings.flatMap(({ vertices }) =>
    vertices.map((v, i) => {
      const end = vertices[(i + 1) % vertices.length];
      const label =
        sideLength(v, end)
          .toFixed(2)
          .replace('.', ',') + ' m';
      const line = new LineString([v.map, end.map]);
      const feature = new Feature(line);
      const style = new Style({
        text: new Text({
          text: label,
          placement: 'line',
          offsetY: -10,
          font: 'bold 12px sans-serif',
          fill,
          stroke,
        }),
      });
      const length = line.getLength();
      feature.setStyle((_, resolution) => (length / resolution >= 50 ? style : undefined));
      return feature;
    }),
  );
  return new VectorLayer({
    source: new VectorSource({ features: lines, wrapX: false }),
    declutter: true,
    zIndex: 12000,
  });
}

export default function ParcelTools({ map, feature, name, notify }: Props) {
  const [active, setActive] = useState<{ feature: Feature; rings: Ring[] }>();
  const showing = active?.feature === feature;
  useEffect(() => {
    if (!active || !showing) return;
    const layer = dimensionLayer(active.rings);
    // The report positions its own labels in paper units.
    layer.set('skipReport', true);
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
      layer.dispose();
    };
  }, [map, active, showing]);

  function action(type: 'cotas' | 'dxf' | 'csv', version: 'R2000' | 'R12' = 'R2000') {
    if (type === 'cotas' && showing) return setActive(undefined);
    try {
      const rings = parcelRings(feature.getGeometry());
      if (type === 'cotas') {
        if (rings.reduce((n, r) => n + r.vertices.length, 0) > 500) {
          return notify('Más de 500 lados. Descargá los vértices o el DXF para ver el detalle.');
        }
        setActive({ feature, rings });
        return;
      }
      const data = type === 'csv' ? vertexCsv(rings) : parcelDxf(rings, version);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(
        new Blob([data], { type: type === 'csv' ? 'text/csv;charset=utf-8' : 'application/dxf' }),
      );
      const base = name.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 90) || 'parcela';
      link.download = base + (version === 'R12' ? '_5344_R12.' : '_5344.') + type;
      document.body.append(link);
      link.click();
      link.remove();
      if (version === 'R12') notify('DXF R12 sin unidad automática. Elegí metros al importar.');
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo procesar la parcela.');
    }
  }

  return (
    <div className="parcel-tools">
      <div>
        <button className="secondary" aria-pressed={showing} onClick={() => action('cotas')}>
          <Ruler size={16} />
          Cotas
        </button>
        <button className="secondary" title="DXF AutoCAD 2000 · Polilíneas cerradas en metros" onClick={() => action('dxf')}>
          <FileDown size={16} />
          DXF
        </button>
        <button className="secondary" title="Descargar vértices en CSV" onClick={() => action('csv')}>
          <Table2 size={16} />
          Vértices
        </button>
      </div>
      <small>
        POSGAR 2007 / Argentina 2 · EPSG:5344
        <br />X Este · Y Norte · Datos gráficos aproximados en metros.
        {showing && ' Acercate para ver los lados cortos.'}
      </small>
      <button className="legacy-dxf" onClick={() => action('dxf', 'R12')}
        title="Solo para CAD antiguo. Al importar, elegí metros.">
        <FileDown size={14} />
        DXF R12 para CAD antiguo · 1 unidad = 1 m
      </button>
    </div>
  );
}
