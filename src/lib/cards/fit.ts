import { CARD_TEMPLATES, cardFrame, clampDim, type CardTemplateId } from "./shape.ts";

export type PictureBox = {
  imageAspect: number;
  content: { x: number; y: number; w: number; h: number };
};

/** A pale rim this wide or narrower is the card's own border, not a scan margin. */
export const PRINTED_RIM = 0.055;
/** How far border 0 pulls the edge in from the printed card, toward the art. */
export const TIGHT_INSET = 0.1;
/** A little of the printed border stays. 0 is tight to the art; 100 is the whole card. */
export const DEFAULT_BORDER = 62;

export function contentAspect(picture: PictureBox) {
  const w = Math.max(0.05, picture.content.w);
  const h = Math.max(0.05, picture.content.h);
  return picture.imageAspect * (w / h);
}

export function dimsForAspect(template: CardTemplateId | null, imageRatio: number, sizeHint = 100) {
  const spec = CARD_TEMPLATES.find((item) => item.id === template) ?? { w: 2, h: 3 };
  const base = spec.w / spec.h;
  const ratio = Math.min(2.4, Math.max(0.28, imageRatio));
  const rel = ratio / base;
  const hint = clampDim(sizeHint);
  let width: number;
  let length: number;
  if (rel >= 1) {
    length = hint;
    width = clampDim(Math.round(length * rel));
    length = clampDim(Math.round(width / rel));
  } else {
    width = hint;
    length = clampDim(Math.round(width / rel));
    width = clampDim(Math.round(length * rel));
  }
  return {
    cardWidth: width,
    cardLength: length,
    aspect: cardFrame(template, width, length).aspect,
  };
}

function laidOut(mode: "contain" | "cover", frameAspect: number, imageAspect: number) {
  const wider = imageAspect >= frameAspect;
  if (mode === "contain") {
    if (wider) {
      const drawnH = frameAspect / imageAspect;
      return { ox: 0, oy: (1 - drawnH) / 2, drawnW: 1, drawnH };
    }
    const drawnW = imageAspect / frameAspect;
    return { ox: (1 - drawnW) / 2, oy: 0, drawnW, drawnH: 1 };
  }
  if (wider) {
    const drawnW = imageAspect / frameAspect;
    return { ox: (1 - drawnW) / 2, oy: 0, drawnW, drawnH: 1 };
  }
  const drawnH = frameAspect / imageAspect;
  return { ox: 0, oy: (1 - drawnH) / 2, drawnW: 1, drawnH };
}

function clamp(value: number, min: number, max: number) {
  const rounded = Math.min(max, Math.max(min, Math.round(value)));
  return rounded === 0 ? 0 : rounded;
}

export function fitPicture(mode: "contain" | "cover", frameAspect: number, picture: PictureBox) {
  const box = picture.content;
  const laid = laidOut(mode, frameAspect, picture.imageAspect);
  const left = laid.ox + box.x * laid.drawnW;
  const top = laid.oy + box.y * laid.drawnH;
  const cw = Math.max(0.05, box.w * laid.drawnW);
  const ch = Math.max(0.05, box.h * laid.drawnH);
  const scale = Math.max(1 / cw, 1 / ch);
  const tx = -((left + cw / 2) - 0.5) * scale;
  const ty = -((top + ch / 2) - 0.5) * scale;
  return {
    imageScale: clamp(scale * 100, 40, 220),
    imageX: clamp(tx * 100, -80, 80),
    imageY: clamp(ty * 100, -80, 80),
  };
}

function borderAmount(border: number) {
  const value = Number.isFinite(border) ? border : DEFAULT_BORDER;
  return Math.min(100, Math.max(0, value)) / 100;
}

/** The window of a printed card kept at this border. 0 sits in toward the art; 100 keeps the card. */
export function borderWindow(content: PictureBox["content"], border: number) {
  const inset = TIGHT_INSET * (1 - borderAmount(border));
  const w = content.w * (1 - inset * 2);
  const h = content.h * (1 - inset * 2);
  return {
    x: content.x + (content.w - w) / 2,
    y: content.y + (content.h - h) / 2,
    w,
    h,
  };
}

export function planFromExample(
  template: CardTemplateId | null,
  example: PictureBox,
  border: number,
  sizeHint = 100,
) {
  const window = borderWindow(example.content, border);
  const ratio = contentAspect({ imageAspect: example.imageAspect, content: window });
  return { window, ...dimsForAspect(template, ratio, sizeHint) };
}

/** Place one card in the example's frame, using the same border on that card's own printed box. */
export function placeInFrame(frameAspect: number, picture: PictureBox, border: number) {
  return fitPicture("contain", frameAspect, {
    imageAspect: picture.imageAspect,
    content: borderWindow(picture.content, border),
  });
}

/** Scale the fitted art so it can run past the card edge. 0 shows the fitted card. 100 is the fullest bleed. The card's own size does not change. */
export function withBleed(
  place: { imageScale: number; imageX: number; imageY: number },
  bleed: number,
) {
  const amount = Math.min(100, Math.max(0, Number.isFinite(bleed) ? bleed : 0)) / 100;
  return {
    imageScale: Math.min(220, Math.max(40, Math.round(place.imageScale * (1 + amount * 0.5)))),
    imageX: place.imageX,
    imageY: place.imageY,
  };
}

/**
 * Space around the picture. 50 sits the edge on the picture.
 * Lower adds a white border. Higher crops into the picture so extra space can be cut off.
 * The picture is never stretched.
 */
export function artMargins(widthValue: number, heightValue: number, border = 100) {
  const clamp = (value: number) => Math.min(100, Math.max(0, Number.isFinite(value) ? value : 50));
  const edge = (value: number) => {
    const v = clamp(value);
    return v <= 50 ? ((50 - v) / 50) * 0.42 : -((v - 50) / 50) * 0.27;
  };
  const keep = clamp(border) / 100;
  return { marginX: edge(widthValue) * keep, marginY: edge(heightValue) * keep };
}

/** Card shape that puts `marginX` and `marginY` around an unchanged picture. */
export function paddedAspect(imageAspect: number, marginX: number, marginY: number) {
  const picture = imageAspect > 0 ? imageAspect : 0.58;
  return (picture * (1 + 2 * marginX)) / (1 + 2 * marginY);
}

/**
 * Height sets the white border or crop above and below. Width does the same on the sides.
 * 50 shows the whole picture. Higher crops into it. The picture keeps its ratio.
 */
export function cropPlace(
  widthValue: number,
  heightValue: number,
  panX: number,
  panY: number,
  frameAspect: number,
  imageAspect: number,
  border = 100,
) {
  const aspect = frameAspect > 0 ? frameAspect : 0.58;
  const picture = imageAspect > 0 ? imageAspect : aspect;
  const { marginX, marginY } = artMargins(widthValue, heightValue, border);
  const displayedW = 1 / (1 + 2 * marginX);
  const displayedH = 1 / (1 + 2 * marginY);
  const drawn =
    picture >= aspect
      ? { drawnW: 1, drawnH: Math.max(0.05, aspect / picture) }
      : { drawnW: Math.max(0.05, picture / aspect), drawnH: 1 };
  const clampScale = (value: number) => Math.min(220, Math.max(40, Math.round(value)));
  const clampPan = (value: number) => Math.min(80, Math.max(-80, Math.round(Number.isFinite(value) ? value : 0)));
  const widthFit = displayedW / drawn.drawnW;
  const heightFit = displayedH / drawn.drawnH;
  const fitted = marginX < 0 || marginY < 0 ? Math.max(widthFit, heightFit) : Math.min(widthFit, heightFit);
  const scale = clampScale(fitted * 100);
  return {
    imageScale: scale,
    imageScaleX: scale,
    imageX: clampPan(panX),
    imageY: clampPan(panY),
  };
}

/**
 * A modest pale rim is the printed border, so it stays part of the card.
 * A wide pale rim is outside the card and stays cropped. A full card returns null.
 */
export function printedBox(raw: PictureBox["content"]): PictureBox["content"] | null {
  const right = 1 - (raw.x + raw.w);
  const bottom = 1 - (raw.y + raw.h);
  const x = raw.x > PRINTED_RIM ? raw.x : 0;
  const y = raw.y > PRINTED_RIM ? raw.y : 0;
  const rightEdge = right > PRINTED_RIM ? raw.x + raw.w : 1;
  const bottomEdge = bottom > PRINTED_RIM ? raw.y + raw.h : 1;
  const w = rightEdge - x;
  const h = bottomEdge - y;
  if (w < 0.45 || h < 0.45) return null;
  if (x < 0.008 && y < 0.008 && w > 0.984 && h > 0.984) return null;
  return { x, y, w, h };
}

function isMargin(r: number, g: number, b: number, a: number) {
  return palePixel(r, g, b, a, false);
}

/** A tight pass also treats a near-white printed rim as outside the card. */
function palePixel(r: number, g: number, b: number, a: number, tight: boolean) {
  if (a < 12) return true;
  const light = (r + g + b) / 3;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  return tight ? light > 230 && chroma < 26 : light > 236 && chroma < 22;
}

function scanContent(image: HTMLImageElement, tight = false): PictureBox["content"] | null {
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;
  const longest = Math.max(iw, ih);
  const scale = Math.min(1, 720 / longest);
  const sw = Math.max(1, Math.round(iw * scale));
  const sh = Math.max(1, Math.round(ih * scale));
  const canvas = document.createElement("canvas");
  canvas.width = sw;
  canvas.height = sh;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, sw, sh);
  const data = context.getImageData(0, 0, sw, sh).data;
  const paleAt = (x: number, y: number) => {
    const index = (y * sw + x) * 4;
    return palePixel(data[index], data[index + 1], data[index + 2], data[index + 3], tight);
  };
  // A rounded white frame leaves art in the square corners. The tight pass
  // reads the middle of each edge, where that frame is a solid pale band.
  const marginRow = (y: number) => {
    const x0 = tight ? Math.floor(sw * 0.16) : 0;
    const x1 = tight ? Math.ceil(sw * 0.84) : sw;
    let ink = 0;
    let seen = 0;
    for (let x = x0; x < x1; x += 1) {
      seen += 1;
      if (!paleAt(x, y)) ink += 1;
    }
    return ink < seen * (tight ? 0.08 : 0.02);
  };
  const marginCol = (x: number) => {
    const y0 = tight ? Math.floor(sh * 0.16) : 0;
    const y1 = tight ? Math.ceil(sh * 0.84) : sh;
    let ink = 0;
    let seen = 0;
    for (let y = y0; y < y1; y += 1) {
      seen += 1;
      if (!paleAt(x, y)) ink += 1;
    }
    return ink < seen * (tight ? 0.08 : 0.02);
  };
  let top = 0;
  while (top < sh - 1 && marginRow(top)) top += 1;
  let bottom = sh - 1;
  while (bottom > top && marginRow(bottom)) bottom -= 1;
  let left = 0;
  while (left < sw - 1 && marginCol(left)) left += 1;
  let right = sw - 1;
  while (right > left && marginCol(right)) right -= 1;
  const x = left / sw;
  const y = top / sh;
  const w = (right - left + 1) / sw;
  const h = (bottom - top + 1) / sh;
  if (w < 0.45 || h < 0.45) return null;
  return { x, y, w, h };
}

function readContent(image: HTMLImageElement): PictureBox["content"] | null {
  const raw = scanContent(image);
  if (!raw) return null;
  return printedBox(raw);
}

/** Fit a loaded picture into the deck's frame. A thin pale rim is the printed card. Only a wide scan margin is cropped. */
export function placeLoadedImage(image: HTMLImageElement, frameAspect: number, tight = false) {
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;
  if (!iw || !ih) return null;
  const imageAspect = iw / ih;
  let raw: PictureBox["content"] | null = null;
  try {
    raw = scanContent(image, tight);
  } catch {
    raw = null;
  }
  return placedFrame(imageAspect, raw, frameAspect);
}

/** The picture that should fill the frame. A printed border stays. A wide pale scan margin does not. */
export function placedFrame(imageAspect: number, raw: PictureBox["content"] | null, frameAspect: number) {
  const content = (raw && printedBox(raw)) ?? { x: 0, y: 0, w: 1, h: 1 };
  const picture = { imageAspect, content };
  const aspect = frameAspect > 0 ? frameAspect : contentAspect(picture);
  return {
    aspect: contentAspect(picture),
    ...fitPicture("contain", aspect, picture),
  };
}

/** One ratio for a deck, taken from its pictures. A wide pale scan margin is not part of the card. */
export function deckFaceAspect(pictures: PictureBox[]): number | null {
  const ratios = pictures.flatMap((picture) => {
    const ratio =
      picture.content.w < 0.94 || picture.content.h < 0.94 ? contentAspect(picture) : picture.imageAspect;
    return ratio > 0.28 && ratio < 2.4 ? [ratio] : [];
  });
  if (ratios.length === 0) return null;
  ratios.sort((a, b) => a - b);
  return ratios[Math.floor((ratios.length - 1) / 2)];
}

export function measurePicture(src: string): Promise<PictureBox | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const iw = image.naturalWidth;
      const ih = image.naturalHeight;
      if (!iw || !ih) {
        resolve(null);
        return;
      }
      const imageAspect = iw / ih;
      const full = { imageAspect, content: { x: 0, y: 0, w: 1, h: 1 } };
      try {
        const content = readContent(image);
        resolve(content ? { imageAspect, content } : full);
      } catch {
        resolve(full);
      }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
}
