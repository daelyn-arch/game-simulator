import type { GridSpec } from './types';

const SQRT3 = Math.sqrt(3);

export interface Axial {
  q: number;
  r: number;
}

export function hexToPixel(grid: GridSpec, { q, r }: Axial): { x: number; y: number } {
  const s = grid.size;
  if (grid.orientation === 'pointy') {
    return { x: grid.originX + s * SQRT3 * (q + r / 2), y: grid.originY + s * 1.5 * r };
  }
  return { x: grid.originX + s * 1.5 * q, y: grid.originY + s * SQRT3 * (r + q / 2) };
}

export function pixelToHex(grid: GridSpec, x: number, y: number): Axial {
  const s = grid.size;
  const px = x - grid.originX;
  const py = y - grid.originY;
  let q: number;
  let r: number;
  if (grid.orientation === 'pointy') {
    q = ((SQRT3 / 3) * px - (1 / 3) * py) / s;
    r = ((2 / 3) * py) / s;
  } else {
    q = ((2 / 3) * px) / s;
    r = ((-1 / 3) * px + (SQRT3 / 3) * py) / s;
  }
  return axialRound(q, r);
}

export function axialRound(q: number, r: number): Axial {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  // Normalise -0 to 0 so results compare cleanly.
  return { q: rq + 0, r: rr + 0 };
}

/** Snap a point to the centre of the nearest grid hex. */
export function snapToGrid(grid: GridSpec, x: number, y: number): { x: number; y: number } {
  return hexToPixel(grid, pixelToHex(grid, x, y));
}

/** Corner points of a hex centred at 0,0 (for drawing). */
export function hexCorners(size: number, orientation: 'pointy' | 'flat'): number[] {
  const pts: number[] = [];
  const offset = orientation === 'pointy' ? 30 : 0;
  for (let i = 0; i < 6; i++) {
    const a = ((60 * i - offset) * Math.PI) / 180;
    pts.push(size * Math.cos(a), size * Math.sin(a));
  }
  return pts;
}
