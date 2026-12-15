"use client";

import { useMemo, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { CardInspection, useCardInspection, type CardDiagnostic } from "@/components/card-inspection";
import { edgeLook } from "@/lib/cards/edge";
import { facingFromSpin } from "@/lib/cards/inspection";
import { FACETS_PER_CORNER, cornerFacets, facePlanes, stockDepth } from "@/lib/cards/slab-geometry";

const PRESETS = [0, -45, 45, -89, 89, 90, 91, 135, 180, 269, 270, 271, 360];

const BACK_SRC = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="420" viewBox="0 0 240 420"><rect width="240" height="420" fill="#241c38"/><rect x="18" y="18" width="204" height="384" fill="none" stroke="#d7c4a1" stroke-width="6"/><text x="120" y="220" text-anchor="middle" fill="#f4efe6" font-size="42" font-family="serif">BACK</text></svg>`,
)}`;

function Field({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="grid gap-1 text-xs">
      <span className="flex justify-between">
        <span>{label}</span>
        <span>{Number(value.toFixed(2))}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

export function CardGeometryBench() {
  const idle = useCardInspection(false);
  const [yaw, setYaw] = useState(28);
  const [pitch, setPitch] = useState(-12);
  const [spin, setSpin] = useState(0);
  const [radius, setRadius] = useState(8);
  const [depth, setDepth] = useState(() => stockDepth(220));
  const [scale, setScale] = useState(220);
  const [scrub, setScrub] = useState(100);
  const [grain, setGrain] = useState(true);
  const [light, setLight] = useState(true);
  const [shade, setShade] = useState(true);
  const [wire, setWire] = useState(false);
  const look = edgeLook(84, 92, 70, 26);
  const planes = facePlanes(depth);
  const pieces = cornerFacets(radius).length + 4;
  const diagnostic = useMemo<CardDiagnostic>(
    () => ({ depth, grain, light, shade, wire }),
    [depth, grain, light, shade, wire],
  );
  const inspection = {
    ...idle,
    face: facingFromSpin(spin),
    yaw,
    pitch,
    spin,
    owned: false,
  };
  const lay = 180 * (1 - scrub / 100);

  return (
    <AppShell>
      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,280px)_1fr]">
        <div>
          <p className="text-xs tracking-[0.16em] uppercase text-subtle">Developer</p>
          <h1 className="font-display text-3xl">Card geometry</h1>
          <p className="mt-2 text-sm text-subtle">
            A closed card at the diagnostic thickness. Nothing here changes a deck or a journal.
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
            <div>Face <b>{inspection.face}</b></div>
            <div>Surfaces <b>{pieces}</b></div>
            <div>Depth <b>{planes.depth}px</b></div>
            <div>Face gap <b>{planes.faceGap.toFixed(2)}px</b></div>
            <div>Front Z <b>{planes.frontZ.toFixed(2)}</b></div>
            <div>Back Z <b>{planes.backZ.toFixed(2)}</b></div>
            <div>Facets/corner <b>{FACETS_PER_CORNER}</b></div>
            <div>Edge <b>{look.name}</b></div>
          </dl>
        </div>
        <div
          className="grid min-h-[28rem] place-items-center rounded-3xl"
          style={{ background: "radial-gradient(circle at 50% 40%, #8a6a48, #5c4632 70%)" }}
        >
          <div style={{ ["--lay-spin" as string]: lay, ["--card-width" as string]: `${scale}px`, ["--card-aspect" as string]: "2 / 3.4" }}>
            <CardInspection
              enabled
              inspection={inspection}
              backSrc={BACK_SRC}
              radius={radius}
              edge={84}
              edgeColor={92}
              edgeSat={70}
              edgeLight={26}
              diagnostic={diagnostic}
            >
              <div className="card-scene">
                <div className="card-flip is-flipped">
                  <div className="card-face card-face-back">INNER</div>
                  <div
                    className="card-face card-face-front"
                    style={{
                      background:
                        "repeating-conic-gradient(#c4a574 0% 25%, #1c1915 0% 50%) 0 0 / 28px 28px",
                      color: "#f6f1e8",
                    }}
                  >
                    <span className="absolute inset-x-0 top-[42%] text-center font-display text-3xl">FRONT</span>
                  </div>
                </div>
              </div>
            </CardInspection>
          </div>
        </div>
        <div className="grid gap-3 lg:col-span-2">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((preset) => (
              <button key={preset} type="button" className="rounded-full border px-3 py-1 text-xs" onClick={() => setSpin(preset)}>
                {preset}°
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Yaw" value={yaw} min={-48} max={48} step={1} onChange={setYaw} />
            <Field label="Pitch" value={pitch} min={-34} max={34} step={1} onChange={setPitch} />
            <Field label="Spin" value={spin} min={-360} max={360} step={1} onChange={setSpin} />
            <Field label="Draw progress" value={scrub} min={0} max={100} step={1} onChange={setScrub} />
            <Field label="Radius" value={radius} min={0} max={28} step={1} onChange={setRadius} />
            <Field label="Thickness" value={depth} min={0.4} max={36} step={0.1} onChange={setDepth} />
            <Field label="Scale" value={scale} min={140} max={320} step={2} onChange={setScale} />
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label><input type="checkbox" checked={grain} onChange={(event) => setGrain(event.target.checked)} /> Grain</label>
            <label><input type="checkbox" checked={light} onChange={(event) => setLight(event.target.checked)} /> Light</label>
            <label><input type="checkbox" checked={shade} onChange={(event) => setShade(event.target.checked)} /> Shade</label>
            <label><input type="checkbox" checked={wire} onChange={(event) => setWire(event.target.checked)} /> Wire</label>
            <button
              type="button"
              className="underline"
              onClick={() => {
                setYaw(0);
                setPitch(0);
                setSpin(0);
                setRadius(8);
                setDepth(stockDepth(220));
                setScale(220);
                setScrub(100);
                setGrain(true);
                setLight(true);
                setShade(true);
                setWire(false);
              }}
            >
              Reset
            </button>
          </div>
          <p className="text-xs text-subtle">
            Draw progress scrubs the lift turn only. The table uses one and a half times a real card's thickness. This slider does not change it.
          </p>
        </div>
      </div>
    </AppShell>
  );
}
