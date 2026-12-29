import { inject, pageview, type BeforeSendEvent } from '@vercel/analytics';

const sites = new Set([
  'https://portalgis-idecam.vercel.app',
  'https://portalgis-idecam-idecam.vercel.app',
]);

// Only a fixed public origin is allowed. Never forward the requested path,
// query, map hash, parcel identifiers or custom event properties.
export function publicView(event: BeforeSendEvent): BeforeSendEvent | null {
  if (event.type !== 'pageview') return null;
  try {
    const { origin } = new URL(event.url);
    return sites.has(origin) ? { type: 'pageview', url: origin + '/' } : null;
  } catch {
    return null;
  }
}

let started = false;

export function startAnalytics() {
  if (started || !sites.has(location.origin)) return;
  started = true;
  // PortalGIS is a single document. Its hash changes as the map is used.
  // Count one opening, independently of React renders and history updates.
  try {
    inject({ framework: 'react', disableAutoTrack: true, beforeSend: publicView });
    pageview({ route: '/', path: '/' });
  } catch {
    // Browsers that block analytics must still be able to use the map.
  }
}
