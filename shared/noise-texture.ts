// Seamlessly tiling noise fields for procedural textures (shared by all games).

/**
 * Seamlessly tiling fractal noise in [0, 1]: lattice values wrap with the texture size,
 * so the left/right and top/bottom edges match exactly.
 */
export function tileableField(size: number, cells: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1, norm = 0;
  let s = seed;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let oct = 0; oct < 5; oct++) {
    const n = Math.max(2, Math.round(cells * 2 ** oct));
    const lat = new Float32Array(n * n).map(() => rnd());
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * n, fy = (y / size) * n;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const v = (i: number, j: number) => lat[((j % n) * n) + (i % n)];
        const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
        const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
        out[y * size + x] += (a + (b - a) * sy) * amp;
      }
    norm += amp;
    amp *= 0.5;
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < out.length; i++) { out[i] /= norm; lo = Math.min(lo, out[i]); hi = Math.max(hi, out[i]); }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo || 1);
  return out;
}

/**
 * RGBA bytes for a tiling normal map made from a noise field: RGB = the normal (tangent space, z up),
 * A = the height itself (useful as a second noise, e.g. for foam).
 */
export function normalMapBytes(size: number, cells: number, seed: number, strength: number): Uint8Array {
  const h = tileableField(size, cells, seed);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const hx = h[y * size + ((x + 1) % size)] - h[y * size + ((x + size - 1) % size)];
      const hy = h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x];
      const nx = -hx * strength, ny = -hy * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      data[i] = Math.round(((nx / l) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((ny / l) * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255);
      data[i + 3] = Math.round(h[y * size + x] * 255);
    }
  return data;
}
