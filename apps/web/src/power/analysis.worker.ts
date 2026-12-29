import { compute, type Medium, type Networks, type Parcel } from './compute';

type Input = { parcel: Parcel; networks: Networks; medium: Medium };
self.onmessage = ({ data }: MessageEvent<Input>) => {
  try {
    self.postMessage({ result: compute(data.parcel, data.networks, data.medium) });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    self.postMessage({ error: ['PARCEL_INVALID', 'AREA_TOO_LARGE'].includes(code) ? code : 'ANALYSIS_UNAVAILABLE' });
  }
};
