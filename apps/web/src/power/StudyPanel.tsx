import { FileDown, LoaderCircle, Zap } from 'lucide-react';
import type { Study } from './usePowerStudy';
import { nameOfNetwork, scenarioOf, scenarios, type Scenario } from './config';
import { areaLabel, asNumber, caution, studyExport, studyTitle, warning, width } from './exports';

export default function StudyPanel({ study, medium, change, retry }: {
  study: Study; medium: Scenario; change: (value: Scenario) => void; retry: () => void;
}) {
  const { result: r, error, digits, parcel } = study;
  function save(kind: 'csv' | 'geojson') {
    if (!r) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([studyExport(kind, digits, parcel, r)], {
      type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/geo+json',
    }));
    a.download = 'Redes_' + digits + '_' + r.medium + '.' + kind;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  return <section className="study" aria-label="Análisis de redes">
    <header><Zap size={16}/>Redes eléctricas</header>
    <div role="status">
      {study.busy && <p><LoaderCircle className="spin" size={14}/> Consultando las cuatro redes…</p>}
      {error && <p>{error}</p>}
      {r && <>
        <strong>{studyTitle(r)}</strong>
        {!!r.affected && <b className="study-area">{areaLabel(r)}</b>}
        {warning(r) && <p className="warning">{warning(r)}</p>}
      </>}
    </div>
    {(error || r && !r.complete) && <button className="link" onClick={retry}>Reintentar consulta</button>}
    <label>Escenario de media tensión
      <select value={medium} onChange={e => change(scenarioOf(e.target.value))}>
        {Object.entries(scenarios).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
    {r && r.affected > 0 && <div className="study-lines">
      {r.view.rows.map((row,i) => <div key={i}>
        <b>{nameOfNetwork(row.source)} · {asNumber(row.voltage!)} kV</b>
        <span>{width(row,2)} de ancho · {width(row)} por lado</span>
      </div>)}
    </div>}
    <small>{caution}</small>
    <details>
      <summary>Cómo se calcula</summary>
      <p>Se consultan cuatro fuentes WFS a 200 m del lote. La superficie corresponde a la unión de las franjas dentro de la parcela. Las superposiciones se cuentan una vez.</p>
      <p>El naranja marca el cruce estimado. El tono más oscuro corresponde al mínimo. Los escenarios se aplican a 13,2 y 33 kV. Para 66 y 132 kV se usan anchos de referencia sujetos a verificación de diseño y jurisdicción.</p>
      <p>El cálculo geodésico puede diferir de la superficie plana de la ficha. Verificá trazado y documentación con la distribuidora.</p>
      <a href="https://epremendoza.gob.ar/2019/resoluciones-anexos/Res%20155-2025.pdf" target="_blank" rel="noopener noreferrer">Referencia EPRE · Anexo 155/2025</a>
    </details>
    {r && (r.complete || !!r.affected) && <div className="study-export">
      <button onClick={() => save('csv')}><FileDown size={14}/>CSV de redes</button>
      <button onClick={() => save('geojson')}><FileDown size={14}/>GeoJSON de redes</button>
    </div>}
  </section>;
}
