import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { DeckRest } from "@/components/reading-table";
import { SpreadLay } from "@/components/spread-table";
import {
  applyDrawWaiting,
  applyFlip,
  applyStage,
  bootPhysical,
  physicalPause,
  physicalState,
  resetPhysicalForTests,
  setPhysicalLookupForTests,
  setPhysicalTransportForTests,
  settlePhysicalForTests,
} from "@/lib/physical-deck/runtime";
import { drawNext, flipFirst, stageSpread, startSession, type DrawnCard, type SpreadDefinition } from "@/lib/spreads/engine";
import { factorySpreads, useSpreads } from "@/lib/spreads/store";
import "@/styles.css";

const backSrc = "/card-back.jpg";
let deckSerial = 880;

function arm() {
  setPhysicalLookupForTests(async () => ({ status: "absent", snapshot: null, spread: null }));
  setPhysicalTransportForTests(async () => ({ status: "saved", revision: 0 }));
}

function card(id: number): DrawnCard {
  return {
    deckId: deckSerial,
    deckName: "Hit",
    cardId: id,
    cardName: `Card ${id}`,
    upright: "steady",
    reversed: "turned",
    imageUrl: "/cards/ace-of-cups.jpg",
    keywords: "",
    suit: "stone",
    rank: "one",
  };
}

function forgetStackPlaces() {
  const keys: string[] = [];
  for (let index = 0; index < sessionStorage.length; index += 1) {
    const key = sessionStorage.key(index);
    if (key?.startsWith("solace-reading-stack:")) keys.push(key);
  }
  for (const key of keys) sessionStorage.removeItem(key);
}

async function openCase(spread: SpreadDefinition) {
  if (spread.positions.length < 2) throw new Error(`${spread.name} has no waiting stack.`);
  forgetStackPlaces();
  const ids = spread.positions.map((_, index) => index + 101);
  resetPhysicalForTests();
  arm();
  deckSerial += 1;
  bootPhysical("hit", deckSerial, ids);
  await settlePhysicalForTests();
  const opened = physicalState();
  if (!opened || opened.mode !== "ready") {
    throw new Error(physicalPause() || `The deck was not ready (${opened?.mode ?? "missing"}).`);
  }
  const pile = [...opened.drawPile];
  if (pile.length !== ids.length) throw new Error("The deck did not keep every card.");
  for (let index = 0; index < pile.length; index += 1) applyDrawWaiting();
  applyStage();
  applyFlip();
  let session = startSession(spread);
  pile.forEach((id, index) => {
    session = drawNext(session, `draw-${spread.id}-${index}`, card(id));
  });
  session = stageSpread(session, `stage-${spread.id}`);
  session = flipFirst(session, session.version, `flip-${spread.id}`);
  useSpreads.getState().adopt(session);
}

function StackHit() {
  const session = useSpreads((state) => state.session);
  const [guides, setGuides] = useState(false);
  const [booted, setBooted] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        if (useSpreads.persist?.rehydrate) await useSpreads.persist.rehydrate();
        useSpreads.getState().discard();
      } catch {
        /* The factory spreads remain if this browser has no saved library. */
      }
      if (gone) return;
      const host = window as unknown as {
        __hitSpreads?: { id: string; name: string; cards: number }[];
        __openCase?: (id: string, guidesOn: boolean) => Promise<void>;
      };
      const spreads = factorySpreads();
      host.__hitSpreads = spreads.map((spread) => ({ id: spread.id, name: spread.name, cards: spread.positions.length }));
      host.__openCase = async (id, guidesOn) => {
        const spread = spreads.find((item) => item.id === id);
        if (!spread) throw new Error(`Unknown spread ${id}`);
        try {
          await openCase(spread);
          setGuides(guidesOn);
          setError("");
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          setError(message);
          throw err;
        }
      };
      setBooted(true);
    })();
    return () => {
      gone = true;
    };
  }, []);
  const laid = session != null && (session.status === "revealing" || session.status === "complete");
  return (
    <>
      <p data-hit-booted={booted ? "yes" : "no"} data-hit-error={error} className="sr-only">{error}</p>
      {laid && session ? (
        <div
          className="marble-slab relative is-opening"
          data-slab=""
          data-reading={session.status}
          data-guides={guides ? "on" : "off"}
          data-spread={session.spread.id}
          style={{ minHeight: "max(72vh, min(86vh, 800px))", height: "auto" }}
        >
          <div className="pointer-events-none absolute inset-0 z-0" />
          <div className="table-overhead pointer-events-none absolute inset-0 z-[1]" aria-hidden />
          <span className="zone-cue-table" />
          <div className="pointer-events-none absolute inset-0 z-10" />
          <SpreadLay
            key={session.id}
            session={session}
            guides={guides}
            backSrc={backSrc}
            shape={{ width: "140px", aspect: 0.62, radius: 6 }}
          />
          <DeckRest laid />
        </div>
      ) : null}
    </>
  );
}

const root = document.getElementById("root");
const host = window as unknown as { __stackHitRoot?: ReturnType<typeof createRoot> };
if (root) {
  host.__stackHitRoot ??= createRoot(root);
  host.__stackHitRoot.render(<StackHit />);
}
