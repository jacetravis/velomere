import { zoneCue, type ZoneKind } from "@/lib/physical-deck/zone-cues";

/** A non-tabbable text and shape mark. The control that owns the zone keeps the accessible name. */
export function ZoneCue({ kind, count }: { kind: ZoneKind; count: number }) {
  const cue = zoneCue(kind, count);
  return (
    <span className={`zone-cue zone-cue--${cue.shape}`} aria-hidden="true">
      <span className="zone-cue__mark" />
      <span className="zone-cue__title">{cue.title}</span>
      <span className="zone-cue__count sr-only">{cue.countLabel}</span>
    </span>
  );
}
