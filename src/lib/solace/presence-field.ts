export const EXPRESSION_KEYS = ["warmth", "tension", "weight", "wonder", "stillness", "rhythm", "coherence", "emphasis"] as const;
export type ExpressionKey = (typeof EXPRESSION_KEYS)[number];
export type Expression = Record<ExpressionKey, number>;

export type PresenceMode = "idle" | "listening" | "considering" | "speaking" | "paused" | "error";

export type FieldPose = {
  openness: number;
  complexity: number;
  motion: number;
  density: number;
  asymmetry: number;
  softness: number;
  luminosity: number;
  expression: Expression;
};

export type FieldState = {
  phase: number;
  wave: number;
  pulse: number;
  pose: FieldPose;
  target: FieldPose;
};

export type FilamentPoint = { x: number; y: number; light: number };
export type Filament = { points: FilamentPoint[] };

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

export function expression(patch: Partial<Expression> = {}): Expression {
  return {
    warmth: 0.16,
    tension: 0.1,
    weight: 0.18,
    wonder: 0.14,
    stillness: 0.62,
    rhythm: 0.08,
    coherence: 0.74,
    emphasis: 0,
    ...patch,
  };
}

const LEXICON: Record<string, Partial<Expression>> = {
  love: { warmth: 0.72, stillness: 0.1 },
  gentle: { warmth: 0.5, stillness: 0.12 },
  tenderness: { warmth: 0.66, weight: 0.15 },
  kindness: { warmth: 0.48 },
  dear: { warmth: 0.4 },
  held: { warmth: 0.55, weight: 0.2 },
  peace: { warmth: 0.35, stillness: 0.4 },
  grief: { weight: 0.78, tension: 0.22, stillness: 0.18 },
  sorrow: { weight: 0.7, tension: 0.16 },
  mourning: { weight: 0.74, stillness: 0.2 },
  ache: { weight: 0.5, tension: 0.28 },
  lonely: { weight: 0.46, tension: 0.2 },
  loss: { weight: 0.62 },
  quiet: { stillness: 0.7, warmth: 0.08 },
  still: { stillness: 0.62 },
  hush: { stillness: 0.55 },
  rest: { stillness: 0.4, warmth: 0.1 },
  wonder: { wonder: 0.72 },
  perhaps: { wonder: 0.42, tension: 0.08 },
  maybe: { wonder: 0.36, tension: 0.1 },
  mystery: { wonder: 0.55 },
  threshold: { wonder: 0.48 },
  veil: { wonder: 0.4, stillness: 0.12 },
  dream: { wonder: 0.38, stillness: 0.1 },
  afraid: { tension: 0.55, weight: 0.2 },
  danger: { tension: 0.7 },
  boundary: { tension: 0.48, coherence: 0.15 },
  cannot: { tension: 0.42 },
  "won't": { tension: 0.5 },
  enough: { tension: 0.28 },
};

const NEGATIONS = new Set(["not", "no", "never", "without", "n't"]);
const CONTRAST = new Set(["but", "yet", "although", "though", "however", "while"]);

function tokens(text: string) {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z'\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function scoreClause(text: string, weight: number, into: Expression) {
  const words = tokens(text);
  words.forEach((word, index) => {
    const cue = LEXICON[word];
    if (!cue) return;
    const earlier = words.slice(Math.max(0, index - 3), index);
    const negated = earlier.some((item) => NEGATIONS.has(item) || item.endsWith("n't"));
    const scale = weight * (negated ? -0.55 : 1);
    for (const key of EXPRESSION_KEYS) {
      const amount = cue[key];
      if (!amount) continue;
      into[key] = clamp(into[key] + amount * scale);
    }
    if (negated) into.tension = clamp(into.tension + 0.12 * weight);
  });
  const questions = (text.match(/\?/g) ?? []).length;
  if (questions) into.wonder = clamp(into.wonder + Math.min(0.35, questions * 0.16) * weight);
  const marks = (text.match(/[!.;:—]/g) ?? []).length;
  if (marks) into.rhythm = clamp(into.rhythm + Math.min(0.4, marks * 0.08) * weight);
}

function withoutQuotes(text: string) {
  const quoted: string[] = [];
  const bare = text.replace(/["“]([^"”]+)["”]/g, (_all, inner: string) => {
    quoted.push(inner);
    return " ";
  });
  return { bare, quoted };
}

/** Several qualities can be present at once. One word does not choose a mood. */
export function readExpression(text: string): Expression {
  const next = expression();
  if (!text.trim()) return next;
  const { bare, quoted } = withoutQuotes(text);
  const clauses = bare.split(/\b(?:but|yet|although|though|however|while)\b/i);
  const contrast = clauses.length > 1;
  clauses.forEach((clause, index) => {
    const weight = contrast ? (index === clauses.length - 1 ? 0.72 : 0.48) : 1;
    scoreClause(clause, weight, next);
  });
  for (const quote of quoted) scoreClause(quote, 0.22, next);
  const words = tokens(bare);
  const contrasts = words.filter((word) => CONTRAST.has(word)).length;
  const joins = words.filter((word) => word === "and").length;
  next.coherence = clamp(0.74 + joins * 0.05 - contrasts * 0.12);
  if (words.length > 0 && words.length < 8) next.stillness = clamp(next.stillness + 0.08);
  return next;
}

export function blendExpression(base: Expression, next: Expression, amount: number): Expression {
  const t = clamp(amount);
  const mixed = expression();
  for (const key of EXPRESSION_KEYS) mixed[key] = clamp(base[key] + (next[key] - base[key]) * t);
  return mixed;
}

const MODE_POSE: Record<PresenceMode, Omit<FieldPose, "expression">> = {
  idle: { openness: 0.16, complexity: 0.18, motion: 0.035, density: 0.22, asymmetry: 0.04, softness: 0.72, luminosity: 0.16 },
  listening: { openness: 0.36, complexity: 0.3, motion: 0.1, density: 0.28, asymmetry: 0.06, softness: 0.64, luminosity: 0.36 },
  considering: { openness: 0.74, complexity: 0.82, motion: 0.38, density: 0.5, asymmetry: 0.16, softness: 0.52, luminosity: 0.58 },
  speaking: { openness: 0.68, complexity: 0.66, motion: 0.46, density: 0.46, asymmetry: 0.14, softness: 0.56, luminosity: 0.66 },
  paused: { openness: 0.3, complexity: 0.24, motion: 0.015, density: 0.2, asymmetry: 0.03, softness: 0.4, luminosity: 0.14 },
  error: { openness: 0.32, complexity: 0.36, motion: 0.04, density: 0.18, asymmetry: 0.42, softness: 0.22, luminosity: 0.24 },
};

export function poseFor(mode: PresenceMode, felt: Expression): FieldPose {
  const base = MODE_POSE[mode];
  const warmth = felt.warmth;
  const tension = felt.tension;
  const weight = felt.weight;
  const wonder = felt.wonder;
  const stillness = felt.stillness;
  const rhythm = felt.rhythm;
  const coherence = felt.coherence;
  return {
    openness: clamp(base.openness + wonder * 0.2 - tension * 0.06),
    complexity: clamp(base.complexity + wonder * 0.1 + (1 - coherence) * 0.08),
    motion: clamp(base.motion * (1 - stillness * 0.72) + rhythm * (mode === "speaking" ? 0.22 : 0.05)),
    density: clamp(base.density + weight * 0.26 + warmth * 0.08),
    asymmetry: clamp(base.asymmetry + tension * coherence * 0.34),
    softness: clamp(base.softness + warmth * 0.22 - tension * 0.18),
    luminosity: clamp(base.luminosity * (0.72 + warmth * 0.45) * (mode === "idle" ? 0.8 : 1)),
    expression: felt,
  };
}

function damp(current: number, target: number, dt: number, rate: number) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

export function createField(mode: PresenceMode = "idle", felt = expression()): FieldState {
  const pose = poseFor(mode, felt);
  return { phase: 0.4, wave: 0.15, pulse: 0, pose, target: pose };
}

export function retarget(state: FieldState, mode: PresenceMode, felt: Expression): FieldState {
  return { ...state, target: poseFor(mode, felt) };
}

export function stepField(state: FieldState, dt: number, reduced = false): FieldState {
  const span = Math.min(0.05, Math.max(0, dt));
  const weight = state.pose.expression.weight;
  const rate = (reduced ? 1.1 : 2.15) / (0.7 + weight);
  const pose: FieldPose = { ...state.pose, expression: state.pose.expression };
  (Object.keys(MODE_POSE.idle) as (keyof Omit<FieldPose, "expression">)[]).forEach((key) => {
    pose[key] = damp(state.pose[key], state.target[key], span, rate);
  });
  pose.expression = blendExpression(state.pose.expression, state.target.expression, 1 - Math.exp(-rate * span));
  const motion = reduced ? Math.min(pose.motion, 0.02) : pose.motion;
  const phase = state.phase + span * (0.18 + motion * 0.85);
  const wave = state.pulse > 0.05 ? state.wave : damp(state.wave, 0.18, span, 0.35);
  return {
    phase,
    wave,
    pulse: damp(state.pulse, 0, span, reduced ? 1.4 : 1.1 + (1 - weight) * 0.8),
    pose,
    target: state.target,
  };
}

/** Emphasis travels along the field. It does not restart the phase. */
export function carryEmphasis(state: FieldState, progress: number, amount: number): FieldState {
  const at = clamp(progress);
  return {
    ...state,
    wave: state.wave + (at - state.wave) * 0.45,
    pulse: clamp(Math.max(state.pulse, amount)),
    target: {
      ...state.target,
      expression: { ...state.target.expression, emphasis: amount, rhythm: clamp(state.target.expression.rhythm + amount * 0.18) },
    },
  };
}

function hash(seed: number) {
  const value = Math.sin(seed * 127.1) * 43758.5453;
  return value - Math.floor(value);
}

export function filaments(state: FieldState, count = 6, segments = 26): Filament[] {
  const { pose, phase, wave, pulse } = state;
  const drawn: Filament[] = [];
  const align = pose.expression.coherence;
  for (let index = 0; index < count; index += 1) {
    const points: FilamentPoint[] = [];
    const family = index / Math.max(1, count - 1);
    const sign = index % 2 === 0 ? 1 : -1;
    const seed = hash(index * 3.1 + 1.7);
    for (let step = 0; step <= segments; step += 1) {
      const t = step / segments;
      const arc = Math.sin(Math.PI * t);
      const shared = Math.sin(phase * 0.9 + t * (1.6 + pose.complexity * 2.4));
      const local = Math.sin(phase * (0.35 + family) + seed * 6.2 + t * 4.1);
      const braid = shared * align + local * (1 - align);
      const gather = (family - 0.5) * (0.22 + pose.openness * 0.72) * (0.32 + arc * 0.68);
      const drift = braid * (0.05 + pose.complexity * 0.1) * pose.softness * arc;
      const pinch = Math.exp(-((t - (0.42 + pose.asymmetry * 0.22)) ** 2) / 0.045) * pose.asymmetry * sign * 0.16;
      const x = (t - 0.5) * (0.52 + pose.openness * 0.5) + drift * (0.35 + pose.asymmetry) + pinch;
      const y = gather + braid * (0.035 + (1 - align) * 0.09) + pinch * 0.4;
      const along = Math.min(Math.abs(t - wave), 1 - Math.abs(t - wave));
      const traveling = pulse * Math.exp(-along * along * 28) * (0.5 + arc);
      const depth = 0.32 + arc * 0.45 + family * 0.2;
      const light = clamp(0.14 + pose.density * depth * 0.72 + traveling * (0.42 + pose.expression.emphasis) + pose.luminosity * 0.12);
      points.push({ x, y, light });
    }
    drawn.push({ points });
  }
  return drawn;
}

export function fieldSettled(state: FieldState) {
  const keys = Object.keys(MODE_POSE.idle) as (keyof Omit<FieldPose, "expression">)[];
  return keys.every((key) => Math.abs(state.pose[key] - state.target[key]) < 0.01) && state.pulse < 0.02;
}
