import { powerLayers, scenarioOf, type Scenario } from './config';
import type { Displays } from '../portalConfig';

export const networksPreset = ['parcelas', ...powerLayers];
export const defaultScenario: Scenario = 'unknown';

export type Workspace = { ids: string[]; departments: string[]; prefs: Displays };

// Explicit layer lists in shared links can hide any network, even all four.
// Absent lists select the whole preset. Visibility never limits the analysis.
export function readPreset(params: URLSearchParams) {
  const power = params.get('tema') === 'redes';
  const scenario = power ? scenarioOf(params.get('mt')) : defaultScenario;
  const ids = params.has('layers')
    ? [...new Set(params.getAll('layers').filter(Boolean))].slice(0, 40)
    : power ? [...networksPreset] : ['parcelas'];
  return { power, scenario, ids };
}
export function writePreset(params: URLSearchParams, power: boolean, scenario: Scenario) {
  if (power) params.set('tema', 'redes');
  else params.delete('tema');
  if (power && scenario !== 'unknown') params.set('mt', scenario);
  else params.delete('mt');
}

export function writeWorkspace(params: URLSearchParams, power: boolean, scenario: Scenario,
  ids: string[], departments: string[], label?: string) {
  writePreset(params, power, scenario);
  params.delete('layers');
  const defaults = power ? networksPreset : ['parcelas'];
  if (ids.length !== defaults.length || !ids.every((id, i) => id === defaults[i])) {
    for (const id of ids.length ? ids : ['']) params.append('layers', id);
  }
  if (departments.length) params.set('deps', departments.join(','));
  else params.delete('deps');
  if (label) params.set('label', label);
  else params.delete('label');
}
