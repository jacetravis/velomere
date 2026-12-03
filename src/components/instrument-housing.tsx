import type { InstrumentId } from "@/lib/solace/instruments";

/** Decorative body for a room instrument. The real controls stay outside this layer. */
export function InstrumentHousing({ id }: { id: Exclude<InstrumentId, "obsidian"> }) {
  return (
    <div className={`instrument instrument--${id}`} data-instrument={id} aria-hidden="true">
      <span className="instrument__wall instrument__wall--left" />
      <span className="instrument__wall instrument__wall--right" />
      <div className="instrument__shell">
        <span className="instrument__body" />
        <span className="instrument__shoulder" />
        <span className="instrument__aperture" />
        <span className="instrument__core" />
        <span className="instrument__bed" />
        <span className="instrument__seat" />
        {id === "folio" ? <span className="instrument__fold" /> : null}
        {id === "emberforge" ? <span className="instrument__spine" /> : null}
        {id === "meridian" ? <span className="instrument__ticks" /> : null}
        {id === "verdigris" ? <span className="instrument__pane" /> : null}
        {id === "liminal" ? <span className="instrument__lintel" /> : null}
      </div>
    </div>
  );
}
