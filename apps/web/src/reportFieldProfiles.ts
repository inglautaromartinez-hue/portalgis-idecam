import { isTaxIdField } from './publicData';
import { AREA_FIELD, isHiddenParcelField } from './parcelPublic';

const PROFILE_PATTERNS: Array<{ match: RegExp; fields: RegExp[] }> = [
  {
    match: /parcela|parcelario/i,
    fields: [
      /nomen/i,
      /padron.*ren|padron_r|padron$/i,
      /padron.*mun/i,
      /depart/i,
      /distrit/i,
      /calle/i,
      /puerta|numero/i,
      /superfic|sup_emp|sup.*tit|sup.*parc/i,
      /plano|^zona$/i,
      /tipo_der|concesion|derecho/i,
      /cc_pp|cauce|^cc$|^pg$|^pp$/i,
      /uso_riego|riego/i,
    ],
  },
  {
    match: /distrito/i,
    fields: [/depart/i, /distrit/i, /codigo_dep|cod.*dep/i],
  },
  {
    match: /PH|VESEP|MENSURA|ACTUALIZ|UNIFIC|FRACCION|PME|LOTEO|SERVIDUMBRE|ELECTRODUCTO/i,
    fields: [/tipo|clase|tramite/i, /plano|exped|ident|numero|nro/i, /nomen/i, /depart/i, /distrit/i, /observ/i],
  },
];

function internalField(field: string): boolean {
  return /^(fid|fid_\d+|gid|id|objectid|ogc_fid)$/i.test(field) || /geometry/i.test(field);
}

export function reportFields(layerName: string, fields: string[], mode: 'all' | 'recommended' | 'none', parcel: boolean): string[] {
  if (mode === 'none') return [];
  // The projected area is shown once in the geometry summary, even for "all".
  const visible = parcel
    ? fields.filter(key => key.toUpperCase() !== AREA_FIELD && !isHiddenParcelField(key))
    : fields.filter(key => !isTaxIdField(key));
  if (mode === 'all') return visible;
  const useful = visible.filter((field) => !internalField(field));
  const profile = useful.some(field => /^nomenclat/i.test(field))
    ? PROFILE_PATTERNS[0]
    : PROFILE_PATTERNS.find((item) => item.match.test(layerName));
  if (!profile) return useful.slice(0, 8);

  const picked: string[] = [];
  for (const pattern of profile.fields) {
    for (const field of useful) {
      if (pattern.test(field) && !picked.includes(field)) picked.push(field);
    }
  }
  return (picked.length ? picked : useful).slice(0, 12);
}

const fixed = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function reportParcelMetrics(metrics: { area: number; perimeter: number } | undefined): string {
  if (!metrics) return 'Medidas cartográficas no disponibles';
  return `Superficie cartográfica ${fixed.format(metrics.area)} m² · Perímetro ${fixed.format(metrics.perimeter)} m`;
}

const labels: Record<string, string> = {
  NOMENCLATU: 'Nomenclatura', NOMENCLAT: 'Nomenclatura', NOMENCLA: 'Nomenclatura',
  PADRON: 'Padrón de Rentas', PADRON_REN: 'Padrón de Rentas', PADRON_MUN: 'Padrón municipal',
  NRO_PLANO: 'Plano', TIPO_PLANO: 'Tipo de plano', ZONA: 'Zona', CALLE: 'Calle',
  DEPARTAMEN: 'Departamento', DISTRITO: 'Distrito', SUPERFICIE: 'Superficie',
  NRO_PUERTA: 'Número de puerta', PUERTA_NRO: 'Número de puerta',
  TIPO_DER_R: 'Derecho de riego', CONCESION: 'Concesión', USO_RIEGO: 'Uso de riego',
};

export function reportFieldLabel(field: string) {
  return labels[field.toUpperCase()] || field.replaceAll('_', ' ');
}
