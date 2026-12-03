/** Shared Obsidian geometry. One height drives the lens, the microphone, and the control row. */

export const HOUSING_OVERHANG = 4;
/** Composer outset past the dock border box: the cap overhang, minus the 1px border. */
export const HOUSING_VISUAL_OVERHANG = HOUSING_OVERHANG - 1;
/** Sidewall thickness. With the front cap, the exposed edge is 6px before shadows. */
export const EDGE_WALL = 2;
export const DEVICE_H = 44;
export const DEVICE_GAP = 6;
export const LAUNCHER_SIZE = DEVICE_H;
/** The lens sits flush with the device end, so parked and open share one center. */
export const LAUNCHER_OVERLAY = 0;
export const SOCKET_GAP = 4;
export const SOCKET_SIZE = LAUNCHER_SIZE + SOCKET_GAP * 2;

export function deviceGeometry() {
  const h = DEVICE_H;
  return {
    h,
    gap: DEVICE_GAP,
    lens: h,
    mic: h,
    recess: 30,
    seat: h / 2,
    pad: h + DEVICE_GAP,
    aperture: 4,
    overhang: HOUSING_OVERHANG,
  };
}

/** Mic, field, and lens share one horizontal centerline. */
export function controlLine(input: {
  panel: { left: number; bottom: number; width: number };
  edge: "left" | "right";
}) {
  const g = deviceGeometry();
  const y = input.panel.bottom - g.h / 2;
  const lensX = input.edge === "right"
    ? input.panel.left + input.panel.width - g.h / 2
    : input.panel.left + g.h / 2;
  const micX = input.edge === "right"
    ? input.panel.left + g.h / 2
    : input.panel.left + input.panel.width - g.h / 2;
  return { y, lensX, micX, recessY: y };
}

export function deviceVars(): Record<string, string> {
  const g = deviceGeometry();
  return {
    "--device-h": `${g.h}px`,
    "--device-gap": `${g.gap}px`,
    "--device-seat": `${g.seat}px`,
    "--device-pad": `${g.pad}px`,
    "--device-recess": `${g.recess}px`,
    "--device-aperture": `${g.aperture}px`,
    "--housing-overhang": `${g.overhang}px`,
  };
}

export function socketFrame() {
  const center = HOUSING_OVERHANG + LAUNCHER_OVERLAY + LAUNCHER_SIZE / 2;
  return {
    size: SOCKET_SIZE,
    inset: center - SOCKET_SIZE / 2,
    bottom: LAUNCHER_OVERLAY + LAUNCHER_SIZE / 2 - SOCKET_SIZE / 2,
    overhang: HOUSING_OVERHANG,
    gap: SOCKET_GAP,
  };
}

/** Slide a settled housing sideways until its outer edge meets the viewport. Width and height stay put. */
export function flushMountedLeft(input: {
  panel: { left: number; width: number };
  edge: "left" | "right";
  viewportWidth: number;
  overhang?: number;
}): number {
  const overhang = input.overhang ?? HOUSING_VISUAL_OVERHANG;
  const shift = input.edge === "right"
    ? input.viewportWidth - (input.panel.left + input.panel.width + overhang)
    : overhang - input.panel.left;
  return input.panel.left + shift;
}

/** The open lens box stays flush with the rendered dock. Housing CSS then seats it in the socket. */
export function renderedLensBox(input: {
  panel: { left: number; top: number; width: number; height: number };
  edge: "left" | "right";
  anchor: { width: number; height: number };
}): { x: number; y: number } {
  return {
    x: input.edge === "right"
      ? input.panel.left + input.panel.width - input.anchor.width
      : input.panel.left,
    y: input.panel.top + input.panel.height - input.anchor.height,
  };
}

/** Place the rim on the live bubble center, in viewport coordinates. */
export function socketOnScreen(bubble: { x: number; y: number; size: number }, gap = SOCKET_GAP) {
  const size = bubble.size + gap * 2;
  return {
    size,
    left: bubble.x + bubble.size / 2 - size / 2,
    top: bubble.y + bubble.size / 2 - size / 2,
  };
}
export function socketAgainstBubble(input: {
  bubble: { x: number; y: number; size: number };
  housing: { x: number; bottom: number };
  gap?: number;
}) {
  const gap = input.gap ?? SOCKET_GAP;
  const size = input.bubble.size + gap * 2;
  const centerX = input.bubble.x + input.bubble.size / 2;
  const centerY = input.bubble.y + input.bubble.size / 2;
  return {
    size,
    left: centerX - input.housing.x - size / 2,
    bottom: input.housing.bottom - centerY - size / 2,
  };
}

/** The optical slot matches the glass edges. The socket is the same distance from either housing end. */
export function projectionFrames(edge: "left" | "right", housingWidth: number) {
  const socket = socketFrame();
  const glassWidth = Math.max(0, housingWidth - socket.overhang * 2);
  return {
    edge,
    glass: { x: socket.overhang, width: glassWidth },
    aperture: { x: socket.overhang, width: glassWidth },
    socket: {
      x: edge === "left" ? socket.inset : housingWidth - socket.inset - socket.size,
      size: socket.size,
      bottom: socket.bottom,
    },
  };
}
