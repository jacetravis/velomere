import { applyGather, physicalSpread, physicalState, setPhysicalReading } from "@/lib/physical-deck/runtime";
import type { Session } from "@/lib/spreads/engine";
import { useSpreads } from "@/lib/spreads/store";

function cardsAreOut(session: Session | null) {
  if (session && session.drawnCount > 0) return true;
  const physical = physicalState();
  if (!physical) return false;
  return physical.mode !== "ready"
    || physical.slippedCard != null
    || physical.waitingStack.length > 0
    || physical.drawHistory.length > 0
    || Object.keys(physical.table).length > 0;
}

/**
 * Point the table at a deck's saved spread.
 * An untouched multi-card reading was keeping the old layout after the dropdown moved.
 * Cards already out stay until the save asks to replace them.
 */
export function installDeckSpread(id: string, force = false) {
  const spreads = useSpreads.getState();
  if (!spreads.effective(id)) return;
  const session = spreads.session;
  const recorded = physicalSpread();
  const sessionMismatch = !!session && session.spread.id !== id;
  const recordMismatch = !!recorded && recorded.id !== id;
  if ((sessionMismatch || recordMismatch) && cardsAreOut(session) && !force) {
    if (session && spreads.activeSpreadId !== session.spread.id) spreads.setActive(session.spread.id);
    return;
  }
  if (!sessionMismatch && !recordMismatch) {
    if (spreads.activeSpreadId !== id) spreads.setActive(id);
    return;
  }
  if (physicalState()) {
    try {
      setPhysicalReading(null);
      applyGather();
    } catch {
      return;
    }
  }
  const next = useSpreads.getState();
  if (next.session && next.session.spread.id !== id) next.discard();
  if (useSpreads.getState().activeSpreadId !== id) useSpreads.getState().setActive(id);
}
