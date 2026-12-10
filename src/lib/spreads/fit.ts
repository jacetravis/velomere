/** Spread a layout toward the edges so the cards can use the table, without moving stacked cards apart. */
export function expandedPositions<T extends { x: number; y: number }>(positions: T[], edge = 0.18): T[] {
  if (positions.length < 2) return positions;
  const xs = positions.map((item) => item.x);
  const ys = positions.map((item) => item.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const map = (value: number, min: number, span: number) => (span < 0.04 ? value : edge + ((value - min) / span) * (1 - edge * 2));
  return positions.map((item) => ({ ...item, x: map(item.x, minX, spanX), y: map(item.y, minY, spanY) }));
}

/** Largest uniform card width that keeps every card on the canvas. Scale only; aspect stays the deck's. */
export function fittedCardWidth({
  width,
  height,
  aspect,
  positions,
  margin = 8,
}: {
  width: number;
  height: number;
  aspect: number;
  positions: { x: number; y: number; rotationDeg: number }[];
  margin?: number;
}): number {
  if (width < 40 || height < 40 || !positions.length) return Math.min(width, height) * 0.42;
  const cardAspect = Math.min(1.4, Math.max(0.35, aspect || 0.62));
  const cap = Math.min(width * 0.62, height * cardAspect * 0.9);
  let low = 28;
  let high = Math.max(low, cap);
  const fits = (cardWidth: number) => {
    const cardHeight = cardWidth / cardAspect;
    const boxes = positions.map((position) => {
      const turned = position.rotationDeg === 90 || position.rotationDeg === 270;
      const boxWidth = turned ? cardHeight : cardWidth;
      const boxHeight = turned ? cardWidth : cardHeight;
      return {
        x: position.x * width,
        y: position.y * height,
        hw: boxWidth / 2,
        hh: boxHeight / 2,
      };
    });
    for (const box of boxes) {
      if (box.x - box.hw < margin) return false;
      if (box.x + box.hw > width - margin) return false;
      if (box.y - box.hh < margin) return false;
      if (box.y + box.hh > height - margin) return false;
    }
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < 12) continue;
        const apartX = Math.abs(a.x - b.x) >= a.hw + b.hw + 4;
        const apartY = Math.abs(a.y - b.y) >= a.hh + b.hh + 4;
        if (!apartX && !apartY) return false;
      }
    }
    return true;
  };
  if (!fits(low)) return low;
  for (let step = 0; step < 18; step += 1) {
    const mid = (low + high) / 2;
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return low;
}

export type LayoutFrame = {
  /** Canvas fraction corresponding to raw coordinate 0. */
  originX: number;
  originY: number;
  /** Canvas fraction covered by one raw unit. */
  scaleX: number;
  scaleY: number;
};

export type FitPoint = {
  x: number;
  y: number;
  rotationDeg: number;
  id?: string;
  intentionalOverlapWith?: string[];
};

/** Map a stored spread coordinate through the same frame the cards use. */
export function projectFrame(x: number, y: number, frame: LayoutFrame) {
  return {
    x: frame.originX + x * frame.scaleX,
    y: frame.originY + y * frame.scaleY,
  };
}

export function unprojectFrame(x: number, y: number, frame: LayoutFrame) {
  return {
    x: Math.abs(frame.scaleX) < 1e-8 ? x : (x - frame.originX) / frame.scaleX,
    y: Math.abs(frame.scaleY) < 1e-8 ? y : (y - frame.originY) / frame.scaleY,
  };
}

function halfExtents(cardWidth: number, cardAspect: number, rotationDeg: number) {
  const cardHeight = cardWidth / cardAspect;
  const turned = rotationDeg === 90 || rotationDeg === 270;
  return {
    hw: (turned ? cardHeight : cardWidth) / 2,
    hh: (turned ? cardWidth : cardHeight) / 2,
  };
}

/** Largest scale that keeps every half-extent inside the canvas. A flat axis stays 1:1 with the stored coordinates. */
function axisFrame(raw: number[], half: number[], canvas: number, margin: number): { origin: number; scale: number } | null {
  const min = Math.min(...raw);
  const max = Math.max(...raw);
  if (max - min < 0.02) {
    for (let i = 0; i < raw.length; i += 1) {
      const at = raw[i] * canvas;
      if (at - half[i] < margin - 0.5 || at + half[i] > canvas - margin + 0.5) return null;
    }
    return { origin: 0, scale: canvas };
  }
  let scale = Number.POSITIVE_INFINITY;
  for (let i = 0; i < raw.length; i += 1) {
    for (let j = 0; j < raw.length; j += 1) {
      const delta = raw[j] - raw[i];
      if (delta <= 1e-6) continue;
      const room = canvas - 2 * margin - half[i] - half[j];
      if (room <= 0) return null;
      scale = Math.min(scale, room / delta);
    }
  }
  if (!Number.isFinite(scale) || scale <= 0) return null;
  let low = Number.NEGATIVE_INFINITY;
  let high = Number.POSITIVE_INFINITY;
  for (let i = 0; i < raw.length; i += 1) {
    low = Math.max(low, margin + half[i] - raw[i] * scale);
    high = Math.min(high, canvas - margin - half[i] - raw[i] * scale);
  }
  if (low > high + 0.5) return null;
  return { origin: (low + high) / 2, scale };
}

function pairKey(left: string, right: string) {
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

/**
 * Largest uniform card width for the real table.
 * Positions keep their relative geometry. The waiting stack and the labels are not part of the fit,
 * so the scale stays the same while cards are revealed and after the stack is gone.
 * Intentional overlaps, including two cards on one seat, do not shrink the others.
 */
export function fittedSpread<T extends FitPoint>({
  width,
  height,
  aspect,
  positions,
  margin = 8,
}: {
  width: number;
  height: number;
  aspect: number;
  positions: T[];
  margin?: number;
}): { cardWidth: number; positions: T[]; frame: LayoutFrame } {
  const cardAspect = Math.min(1.4, Math.max(0.35, aspect || 0.62));
  const identity: LayoutFrame = { originX: 0, originY: 0, scaleX: 1, scaleY: 1 };
  if (width < 40 || height < 40 || !positions.length) {
    return {
      cardWidth: Math.min(width, height) * 0.42,
      positions: positions.map((position) => ({ ...position })),
      frame: identity,
    };
  }
  const cap = Math.min(width * 0.62, height * cardAspect * 0.9);
  const excused = new Set<string>();
  for (const position of positions) {
    if (!position.id || !position.intentionalOverlapWith) continue;
    for (const other of position.intentionalOverlapWith) excused.add(pairKey(position.id, other));
  }
  const place = (cardWidth: number) => {
    const halves = positions.map((position) => halfExtents(cardWidth, cardAspect, position.rotationDeg));
    const axisX = axisFrame(positions.map((position) => position.x), halves.map((item) => item.hw), width, margin);
    const axisY = axisFrame(positions.map((position) => position.y), halves.map((item) => item.hh), height, margin);
    if (!axisX || !axisY) return null;
    const frame: LayoutFrame = {
      originX: axisX.origin / width,
      originY: axisY.origin / height,
      scaleX: axisX.scale / width,
      scaleY: axisY.scale / height,
    };
    const boxes = positions.map((position, index) => {
      const point = projectFrame(position.x, position.y, frame);
      return {
        id: position.id ?? String(index),
        rawX: position.x,
        rawY: position.y,
        x: point.x * width,
        y: point.y * height,
        hw: halves[index].hw,
        hh: halves[index].hh,
      };
    });
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        if (excused.has(pairKey(a.id, b.id))) continue;
        if (Math.hypot(a.rawX - b.rawX, a.rawY - b.rawY) < 0.02) continue;
        const apartX = Math.abs(a.x - b.x) >= a.hw + b.hw + 3;
        const apartY = Math.abs(a.y - b.y) >= a.hh + b.hh + 3;
        if (!apartX && !apartY) return null;
      }
    }
    return {
      frame,
      positions: positions.map((position) => {
        const point = projectFrame(position.x, position.y, frame);
        return { ...position, x: point.x, y: point.y };
      }),
    };
  };
  let low = 20;
  let high = Math.max(low, cap);
  if (!place(low)) {
    const fallback = place(Math.min(low, cap)) ?? {
      frame: identity,
      positions: positions.map((position) => ({ ...position })),
    };
    return { cardWidth: low, ...fallback };
  }
  for (let step = 0; step < 20; step += 1) {
    const mid = (low + high) / 2;
    if (place(mid)) low = mid;
    else high = mid;
  }
  const laid = place(low);
  return {
    cardWidth: low,
    frame: laid?.frame ?? identity,
    positions: laid?.positions ?? positions.map((position) => ({ ...position })),
  };
}
