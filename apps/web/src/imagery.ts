// A valid JPEG and HTTP 200 do not imply satellite coverage. The World Imagery
// placeholder is almost entirely #ccc with a small, light text label. Sample
// without interpolation, before OpenLayers can cache or paint the tile.
export function looksUnavailable(pixels: Uint8ClampedArray) {
  let grey = 0, transparent = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 8) transparent++;
    else if (Math.abs(pixels[i] - 204) <= 4 && Math.abs(pixels[i + 1] - 204) <= 4
      && Math.abs(pixels[i + 2] - 204) <= 4) grey++;
  }
  const count = pixels.length / 4;
  return !count || transparent > count * 0.98 || grey > count * 0.85;
}

// North-up XYZ, with (0,0) at the top left. Only the source rectangle
// changes. The destination always represents the original tile's footprint.
export function ancestor(z: number, x: number, y: number, levels: number) {
  const factor = 2 ** levels;
  const size = 256 / factor;
  return { z: z - levels, x: Math.floor(x / factor), y: Math.floor(y / factor),
    sx: (x % factor) * size, sy: (y % factor) * size, size };
}

export async function findImage<T>(
  z: number, x: number, y: number,
  load: (z: number, x: number, y: number) => Promise<T | null>,
  signal: AbortSignal,
) {
  for (let levels = 0; levels <= Math.min(z, 4); levels++) {
    signal.throwIfAborted();
    const crop = ancestor(z, x, y, levels);
    let image: T | null = null;
    try {
      image = await load(crop.z, crop.x, crop.y);
    } catch {
      // A missing tile can manifest as a 404 without CORS or a decoding error.
    }
    signal.throwIfAborted();
    if (image != null) return { image, crop };
  }
  return null;
}
