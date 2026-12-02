export type AtmospherePrefs = {
  enabled: boolean;
  softness: number;
  dim: number;
  readAlong: boolean;
};

const KEY = "solace-atmosphere";

export const ATMOSPHERE_DEFAULT: AtmospherePrefs = {
  enabled: true,
  softness: 2.5,
  dim: 0.28,
  readAlong: false,
};

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function atmospherePrefs(): AtmospherePrefs {
  if (typeof window === "undefined") return { ...ATMOSPHERE_DEFAULT };
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "null") as Partial<AtmospherePrefs> | null;
    if (!raw || typeof raw !== "object") return { ...ATMOSPHERE_DEFAULT };
    return {
      enabled: raw.enabled !== false,
      softness: clamp(Number(raw.softness), 0, 6),
      dim: clamp(Number(raw.dim), 0, 0.55),
      readAlong: raw.readAlong === true,
    };
  } catch {
    return { ...ATMOSPHERE_DEFAULT };
  }
}

export function rememberAtmosphere(value: AtmospherePrefs) {
  const next = {
    enabled: value.enabled === true,
    softness: clamp(value.softness, 0, 6),
    dim: clamp(value.dim, 0, 0.55),
    readAlong: value.readAlong === true,
  };
  window.localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event("solace-atmosphere"));
}

export function sameAtmosphere(left: AtmospherePrefs, right: AtmospherePrefs) {
  return left.enabled === right.enabled && left.softness === right.softness && left.dim === right.dim && left.readAlong === right.readAlong;
}
