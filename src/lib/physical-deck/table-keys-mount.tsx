import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { PhysicalCard } from "@/components/tarot-card";
import { DeckCutButton, DeckStack, DrawnFace } from "@/components/reading-table";
import { SpreadLay } from "@/components/spread-table";
import {
  applyCut,
  applyDrawSingle,
  applyDrawWaiting,
  applyPutBack,
  applyStage,
  bootPhysical,
  physicalState,
  resetPhysicalForTests,
  setPhysicalLookupForTests,
  setPhysicalTransportForTests,
  settlePhysicalForTests,
} from "@/lib/physical-deck/runtime";
import { drawNext, stageSpread, startSession, type DrawnCard, type SpreadDefinition } from "@/lib/spreads/engine";
import { useSpreads } from "@/lib/spreads/store";
import "@/styles.css";

const GUEST = `guest_${"ab".repeat(16)}`;
const NAMES: Record<number, string> = { 101: "Ash", 118: "Birch" };

const SPREAD: SpreadDefinition = {
  id: "keys-two",
  name: "Two keys",
  description: "A synthetic two-card spread.",
  openingQuestion: "",
  revision: 1,
  categoryId: "my-spreads",
  tile: "",
  positions: [
    {
      id: "near",
      order: 1,
      name: "Near",
      question: "",
      meaningApplication: "",
      x: 0.32,
      y: 0.46,
      rotationDeg: 0,
      zIndex: 1,
      angleNotes: { "0": "", "90": "", "180": "", "270": "" },
    },
    {
      id: "far",
      order: 2,
      name: "Far",
      question: "",
      meaningApplication: "",
      x: 0.68,
      y: 0.46,
      rotationDeg: 0,
      zIndex: 2,
      angleNotes: { "0": "", "90": "", "180": "", "270": "" },
    },
  ],
};

function arm() {
  setPhysicalLookupForTests(async () => ({ status: "absent", snapshot: null, spread: null }));
  setPhysicalTransportForTests(async () => ({ status: "saved", revision: 0 }));
}

async function boot(deckId: number, ids: number[]) {
  arm();
  localStorage.removeItem(`solace-physical-v1:${GUEST}:${deckId}`);
  bootPhysical(GUEST, deckId, ids);
  await settlePhysicalForTests();
}

function drawnCard(id: number): DrawnCard {
  const name = NAMES[id] ?? "Card";
  return {
    deckId: 402,
    deckName: "Keys",
    cardId: id,
    cardName: name,
    upright: "steady",
    reversed: "turned",
    imageUrl: null,
    keywords: "",
    suit: "stone",
    rank: "one",
  };
}

function statusLine() {
  const state = physicalState();
  const session = useSpreads.getState().session;
  if (!state) return "boot";
  const face = (order: number) => session?.assignments.find((item) => item.positionOrder === order)?.face ?? "-";
  return [
    state.revision,
    state.mode,
    state.drawPile.join(","),
    state.operations.length,
    face(1),
    face(2),
    state.waitingStack.length,
  ].join("|");
}

function TableKeys() {
  const [size, setSize] = useState<1 | 2>(2);
  const [live, setLive] = useState(false);
  const [spreadOpen, setSpreadOpen] = useState(false);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const session = useSpreads((state) => state.session);
  void tick;
  const state = physicalState();

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        if (useSpreads.persist?.rehydrate) await useSpreads.persist.rehydrate();
        useSpreads.getState().discard();
        resetPhysicalForTests();
        await boot(402, [101, 118]);
        if (!gone) setLive(true);
      } catch (err) {
        if (!gone) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      gone = true;
    };
  }, []);

  const run = (work: () => void) => {
    try {
      work();
      setError("");
      setTick((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const showOne = () => {
    void (async () => {
      try {
        useSpreads.getState().discard();
        resetPhysicalForTests();
        setSpreadOpen(false);
        setSize(1);
        setLive(false);
        await boot(401, [101]);
        setError("");
        setLive(true);
        setTick((value) => value + 1);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();
  };

  const openSpread = () => {
    run(() => {
      const pile = physicalState()?.drawPile ?? [];
      if (pile.length < 2) throw new Error("The deck is not ready to lay out.");
      const [first, second] = pile;
      applyDrawWaiting();
      applyDrawWaiting();
      applyStage();
      let next = startSession(SPREAD);
      next = drawNext(next, "keys-draw-1", drawnCard(first!));
      next = drawNext(next, "keys-draw-2", drawnCard(second!));
      next = stageSpread(next, "keys-stage");
      useSpreads.getState().adopt(next);
      setSpreadOpen(true);
    });
  };

  const laid = spreadOpen && session != null && session.status !== "collecting" && session.status !== "collected";

  return (
    <>
      <button type="button" onClick={showOne}>Show one card</button>
      <div data-fixture={size === 1 ? "one" : "two"} data-live={live ? "yes" : "no"}>
        {live && state && laid && session ? (
          <div style={{ position: "relative", height: 520 }}>
            <SpreadLay
              session={session}
              guides={false}
              backSrc="/card-back.jpg"
              shape={{ width: "140px", aspect: 0.6, radius: 5 }}
            />
          </div>
        ) : null}
        {live && state && !laid ? (
          <div>
            {state.mode === "single" && state.table.single ? (
              <DrawnFace
                onReturn={() => run(() => applyPutBack())}
                onHold={() => {}}
              >
                <PhysicalCard
                  flipped
                  card={{
                    name: NAMES[state.table.single.cardId] ?? "Card",
                    suit: "stone",
                    rank: "one",
                    imageUrl: null,
                    keywords: "",
                  }}
                  orientation="upright"
                  backSrc="/card-back.jpg"
                  frame={{ radius: 5 }}
                  style={{ width: "168px", aspectRatio: "0.6" }}
                />
              </DrawnFace>
            ) : (
              <>
                <DeckStack
                  phase="ready"
                  preview={null}
                  beat={null}
                  motion={null}
                  count={state.drawPile.length}
                  origin={0}
                  edge={100}
                  edgeColor={0}
                  edgeSat={0}
                  edgeLight={26}
                  thickness={75}
                  radius={5}
                  frame={{ width: "168px", aspect: 0.6 }}
                  backSrc="/card-back.jpg"
                  backStyle={{}}
                  hand="right"
                  onPreview={() => {}}
                  onCut={(ratio) => run(() => {
                    const pile = physicalState()?.drawPile ?? [];
                    applyCut(pile, ratio);
                  })}
                  onTap={() => run(() => applyDrawSingle(0))}
                  successor={() => document.querySelector<HTMLElement>("[data-return-card]")}
                />
                <DeckCutButton
                  count={state.drawPile.length}
                  onCut={(ratio) => run(() => {
                    const pile = physicalState()?.drawPile ?? [];
                    applyCut(pile, ratio);
                  })}
                />
              </>
            )}
            {size === 2 && state.mode === "ready" ? (
              <button type="button" onClick={openSpread}>Open the two-card spread</button>
            ) : null}
          </div>
        ) : null}
      </div>
      <p data-physical="">{error ? `error:${error}` : live && state ? statusLine() : "boot"}</p>
    </>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<TableKeys />);
