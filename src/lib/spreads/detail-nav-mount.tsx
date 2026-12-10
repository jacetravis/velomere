import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { SpreadDetailDialog } from "@/components/spread-table";
import { drawNext, flipFirst, revealNextFromStack, stageSpread, startSession, type DrawnCard, type Session } from "@/lib/spreads/engine";
import { factorySpreads, useSpreads } from "@/lib/spreads/store";
import "@/styles.css";

const ART = [
  "/cards/the-fool.jpg",
  "/cards/the-magician.jpg",
  "/cards/the-high-priestess.jpg",
  "/cards/the-empress.jpg",
  "/cards/the-emperor.jpg",
  "/cards/the-hierophant.jpg",
  "/cards/the-lovers.jpg",
];

type OpenDetail = { revealed: number; order: number };

function drawn(n: number): DrawnCard {
  return {
    deckId: 3,
    deckName: "Oak",
    cardId: n,
    cardName: `Oak Face ${n}`,
    upright: n === 1
      ? Array.from({ length: 24 }, (_, index) => `Upright line ${index} stays with the first card.`).join("\n")
      : `Upright text ${n}`,
    reversed: `Reversed text ${n}`,
    imageUrl: ART[n - 1] ?? null,
    keywords: `keyword ${n}`,
    suit: "cups",
    rank: String(n),
  };
}

function laidSession(revealed: number): Session {
  const spread = factorySpreads().find((item) => item.id === "under-the-oak-seven");
  if (!spread) throw new Error("The seven-card spread is missing.");
  let session = startSession(spread);
  spread.positions.forEach((_, index) => {
    session = drawNext(session, `draw-${revealed}-${index}`, drawn(index + 1));
  });
  session = stageSpread(session, `stage-${revealed}`);
  session = flipFirst(session, session.version, `flip-${revealed}`);
  for (let order = 2; order <= revealed; order += 1) {
    session = revealNextFromStack(session, order, session.version, `reveal-${revealed}-${order}`);
  }
  return {
    ...session,
    assignments: session.assignments.map((item) => (item.positionOrder === 2 ? { ...item, physicalAngle: 180 } : item)),
  };
}

function DetailNavMount() {
  const session = useSpreads((state) => state.session);
  const [order, setOrder] = useState<number | null>(null);
  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        if (useSpreads.persist?.rehydrate) await useSpreads.persist.rehydrate();
        useSpreads.getState().discard();
      } catch {
        /* A fresh test browser has nothing saved. */
      }
      if (gone) return;
      const host = window as unknown as {
        __detailReady?: boolean;
        __openDetail?: (input: OpenDetail) => void;
        __showDetail?: (order: number) => void;
        __detailState?: () => unknown;
      };
      host.__detailReady = true;
      host.__openDetail = ({ revealed, order: next }) => {
        useSpreads.getState().adopt(laidSession(revealed));
        setOrder(next);
      };
      host.__showDetail = (next: number) => setOrder(next);
      host.__detailState = () => {
        const current = useSpreads.getState().session;
        return {
          version: current?.version ?? null,
          status: current?.status ?? null,
          next: current?.nextOrderToDeliver ?? null,
          notes: { ...(current?.cardNotes ?? {}) },
          cards: (current?.assignments ?? []).map((item) => ({
            order: item.positionOrder,
            face: item.face,
            location: item.location,
            angle: item.physicalAngle,
            name: item.cardName,
          })),
        };
      };
    })();
    return () => {
      gone = true;
    };
  }, []);
  return (
    <>
      <p data-detail-ready={session ? "live" : "idle"} className="sr-only">Card detail</p>
      <SpreadDetailDialog session={session} order={order} onOrder={setOrder} />
    </>
  );
}

const root = document.getElementById("root");
const host = window as unknown as { __detailNavRoot?: ReturnType<typeof createRoot> };
if (root) {
  host.__detailNavRoot ??= createRoot(root);
  host.__detailNavRoot.render(<DetailNavMount />);
}
