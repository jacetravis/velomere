"use client";

import { useState } from "react";
import { EXAMPLE_NOTE } from "@/lib/tutorials/catalog";

/** A presentation-only picture. It has no deck, journal, or network. */
export function DemoStage({ demo, playKey, reduced }: { demo: string; playKey: number; reduced: boolean }) {
  const handsOn = demo === "spread-edit" || demo === "place" || demo === "rotate" || demo === "name";
  return (
    <div
      key={playKey}
      className={reduced ? "tutorial-stage is-still" : "tutorial-stage"}
      data-demo={demo}
      aria-hidden={handsOn ? undefined : true}
    >
      {handsOn ? <ClothPlay /> : <Stage demo={demo} />}
      <p className="tutorial-stage-note">{EXAMPLE_NOTE}</p>
    </div>
  );
}

function ClothPlay() {
  const [spots, setSpots] = useState([{ x: 22, y: 28, turn: 0 }]);
  const [selected, setSelected] = useState(0);
  return (
    <div
      className="tutorial-cloth is-live"
      onPointerDown={(event) => {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        const x = Math.min(84, Math.max(8, ((event.clientX - rect.left) / rect.width) * 100));
        const y = Math.min(70, Math.max(8, ((event.clientY - rect.top) / rect.height) * 100));
        setSpots((list) => list.map((spot, index) => (index === selected ? { ...spot, x, y } : spot)));
      }}
    >
      {spots.map((spot, index) => (
        <i
          key={index}
          className={index === selected ? "is-picked" : undefined}
          style={{ left: `${spot.x}%`, top: `${spot.y}%`, transform: `rotate(${spot.turn}deg)` }}
          onPointerDown={(event) => {
            event.stopPropagation();
            setSelected(index);
          }}
        >
          {index + 1}
        </i>
      ))}
      <button
        type="button"
        className="tutorial-mini"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => {
          setSpots((list) => [...list, { x: 50, y: 46, turn: 0 }]);
          setSelected(spots.length);
        }}
      >
        Add
      </button>
      <button
        type="button"
        className="tutorial-mini turn"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => setSpots((list) => list.map((spot, index) => (index === selected ? { ...spot, turn: (spot.turn + 90) % 360 } : spot)))}
      >
        Turn
      </button>
    </div>
  );
}

function Card({ className = "" }: { className?: string }) {
  return <i className={`tutorial-card ${className}`} />;
}

function Stage({ demo }: { demo: string }) {
  if (demo === "shuffle" || demo === "styles") {
    return (
      <>
        <Card className="base" />
        <Card className="packet" />
        <Card className="packet late" />
        <span className="tutorial-chip">Hold</span>
      </>
    );
  }
  if (demo === "cut") {
    return (
      <>
        <Card className="base" />
        <Card className="lift" />
      </>
    );
  }
  if (demo === "draw" || demo === "clear") {
    return (
      <>
        <Card className="base" />
        <i className="tutorial-face">
          <b>The Lantern</b>
          <span>a kept example</span>
        </i>
      </>
    );
  }
  if (demo === "encounter" || demo === "join" || demo === "recurse") {
    return (
      <>
        <Card className="left" />
        <Card className="right" />
        <i className="tutorial-spark" />
        <i className="tutorial-born">A meeting</i>
      </>
    );
  }
  if (demo === "journal" || demo === "write" || demo === "revisit" || demo === "thread") {
    return (
      <div className="tutorial-page">
        <b>The Lantern</b>
        <span />
        <span />
        <span />
        <em>an example, not a journal</em>
      </div>
    );
  }
  if (demo === "solace") {
    return (
      <div className="tutorial-talk">
        <p>What did the card leave with you?</p>
        <p className="reply">Only what you already noticed.</p>
      </div>
    );
  }
  if (demo === "spreads") {
    return (
      <div className="tutorial-cloth">
        <i>1</i>
        <i>2</i>
        <i>3</i>
      </div>
    );
  }
  if (demo === "guide") {
    return (
      <ul className="tutorial-index">
        <li>Major Arcana</li>
        <li>Wands</li>
        <li>Cups</li>
        <li>Swords</li>
        <li>Pentacles</li>
      </ul>
    );
  }
  if (demo === "orient" || demo === "kinds" || demo === "art" || demo === "backs") {
    return (
      <>
        <Card className="base" />
        <i className="tutorial-face second">
          <b>{demo === "orient" ? "Shadow" : demo === "kinds" ? "Velomere" : "Geometry"}</b>
          <span>{demo === "kinds" ? "not an imported deck" : "unchanged"}</span>
        </i>
      </>
    );
  }
  if (demo === "bench") {
    return (
      <div className="tutorial-page">
        <b>Host</b>
        <span />
        <em>nothing draws until you render</em>
      </div>
    );
  }
  if (demo === "arrival") {
    return (
      <div className="tutorial-talk">
        <p>The room waits.</p>
        <p className="reply">The key is only the key.</p>
      </div>
    );
  }
  if (demo === "save" || demo === "import" || demo === "adopt") {
    return (
      <div className="tutorial-page">
        <b>{demo === "import" ? "Bring in" : "Keep"}</b>
        <span />
        <em>the guide does not write</em>
      </div>
    );
  }
  if (demo === "prefs" || demo === "pace" || demo === "room" || demo === "edge" || demo === "order-advanced" || demo === "deck-order" || demo === "table" || demo === "collection" || demo === "deck-card") {
    return (
      <>
        <Card className="base" />
        <Card className="lift quiet" />
        <span className="tutorial-chip">{labelFor(demo)}</span>
      </>
    );
  }
  return (
    <>
      <Card className="base" />
      <Card className="lift quiet" />
    </>
  );
}

function labelFor(demo: string) {
  if (demo === "prefs") return "Hand";
  if (demo === "pace") return "Guide";
  if (demo === "room") return "Room";
  if (demo === "edge") return "Edge";
  if (demo === "collection") return "Decks";
  if (demo === "deck-card") return "Card";
  if (demo === "table") return "Table";
  return "Order";
}
