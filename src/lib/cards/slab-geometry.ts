/** One drawn card. Real stock is 0.012 in on a 2.75 in card.
 *  The drawn edge is 2.17728× that so a tilted side still has pixels for the metallic catch.
 *  Face-on it is still a thin line. */
export const STOCK_SCALE = 2.17728;
export const REAL_CARD_WIDTH_IN = 2.75;
export const REAL_CARD_THICKNESS_IN = 0.012;
/** Fallback before a face width is known. A usual drawn face is about 200px. */
export const STOCK_DEPTH = (200 * REAL_CARD_THICKNESS_IN * STOCK_SCALE) / REAL_CARD_WIDTH_IN;
export const FACE_PROUD = 0.08;
export const FACETS_PER_CORNER = 10;

export type CornerName = "tl" | "tr" | "bl" | "br";

export type CornerFacet = {
  id: string;
  corner: CornerName;
  /** Center of the facet, measured from the card's corner toward the middle. */
  alongX: number;
  alongY: number;
  span: number;
  /** Degrees for `rotateZ(spin) rotateX(90deg)`, so the face normal points outward. */
  spin: number;
  nx: number;
  ny: number;
};

/** Stock thickness in CSS px for a face of `facePx` width. 4× a real card, so the side can catch light. */
export function stockDepth(facePx: number) {
  if (!Number.isFinite(facePx) || facePx <= 0) return STOCK_DEPTH;
  return (facePx * REAL_CARD_THICKNESS_IN * STOCK_SCALE) / REAL_CARD_WIDTH_IN;
}

export function facePlanes(depth = STOCK_DEPTH) {
  const stock = Number.isFinite(depth) ? Math.max(0, depth) : STOCK_DEPTH;
  // A thick sample keeps the old 0.35px lift. A real card cannot spare that much, or the edge opens.
  const proud = Math.min(FACE_PROUD, stock * 0.12);
  const frontZ = stock / 2 + proud;
  return { depth: stock, frontZ, backZ: -frontZ, faceGap: frontZ * 2 };
}

/**
 * Spin that aims a facet after `rotateX(90deg)`.
 * That rotation leaves the face normal pointing down; rotateZ then turns it.
 */
export function spinForOutward(nx: number, ny: number) {
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return 0;
  return (Math.atan2(-nx, ny) * 180) / Math.PI;
}

export function wallSeam(radius: number) {
  if (!Number.isFinite(radius) || radius <= 0) return 0;
  return Math.min(1.6, radius * 0.45);
}

/** How far a straight wall stays back from the sharp corner, so the arc owns the turn. */
export function straightWallInset(radius: number) {
  if (!Number.isFinite(radius) || radius <= 0) return 0;
  return Math.max(0, radius - wallSeam(radius));
}

export function cornerFacets(radius: number, count = FACETS_PER_CORNER): CornerFacet[] {
  const r = Number.isFinite(radius) ? Math.max(0, radius) : 0;
  if (r < 0.5) return [];
  const n = Math.max(1, Math.round(Number.isFinite(count) ? count : FACETS_PER_CORNER));
  const delta = Math.PI / 2 / n;
  const chord = 2 * r * Math.tan(delta / 2);
  const overlap = Math.max(1.6, chord * 0.18);
  const span = chord + overlap;
  const corners: CornerName[] = ["tl", "tr", "bl", "br"];
  const pieces: CornerFacet[] = [];
  for (const corner of corners) {
    const sx = corner === "tr" || corner === "br" ? 1 : -1;
    const sy = corner === "bl" || corner === "br" ? 1 : -1;
    for (let index = 0; index < n; index += 1) {
      const alpha = (index + 0.5) * delta;
      const localNx = -Math.cos(alpha);
      const localNy = -Math.sin(alpha);
      const nx = sx === -1 ? localNx : -localNx;
      const ny = sy === -1 ? localNy : -localNy;
      pieces.push({
        id: `${corner}-${index}`,
        corner,
        alongX: r * (1 - Math.cos(alpha)),
        alongY: r * (1 - Math.sin(alpha)),
        span,
        spin: spinForOutward(nx, ny),
        nx,
        ny,
      });
    }
  }
  return pieces;
}
