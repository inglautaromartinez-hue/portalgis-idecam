// Canonical GeoNode sources shared with IDECAM Redes. Never mix in the
// similarly named copies ending in "0" when calculating an intersection.
export const WFS_URL = 'https://geonode-cam.marketsis.com.ar/geoserver/wfs';
const mt = { fields: 'the_geom,id_origen,distribuid,tension_kv', voltage: 'tension_kv', owner: 'distribuid' };
export const NETWORKS = [
  { ...mt, id: 'edemsa', label: 'EDEMSA', layer: 'geonode:Red_EDEMSA_media_tension', color: '#9c5700', dash: [9,5] },
  { ...mt, id: 'edeste', label: 'EDESTE', layer: 'geonode:Red_EDESTE', color: '#5546a3', dash: [10,4,2,4] },
  { ...mt, id: 'cooperativas', label: 'Cooperativas', layer: 'geonode:Red_electrica_cooperativas', color: '#006f74', dash: [3,5] },
  { id: 'alta', label: 'Alta tensión', layer: 'geonode:linea_alta_tension', color: '#9b3276', dash: [],
    fields: 'the_geom,NOMBRE,TENSION,PROPIEDAD,CONCESION', voltage: 'TENSION', owner: 'PROPIEDAD' },
] as const;
export const networkByLayer = (id: string) => NETWORKS.find(n => n.layer === id);
export const nameOfNetwork = (id: string) => NETWORKS.find(n => n.id === id)?.label ?? id;
export const powerLayers = NETWORKS.map(n => n.layer);
export const scenarios = {
  unknown: 'Tipo sin identificar',
  open: 'Desnuda o protegida',
  bundled: 'Preensamblada',
  compact: 'Compacta',
};
export type Scenario = keyof typeof scenarios;
export const scenarioOf = (v: string | null): Scenario =>
  v && Object.hasOwn(scenarios, v) ? v as Scenario : 'unknown';
