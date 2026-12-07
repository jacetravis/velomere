import { useState } from "react";
import { createRoot } from "react-dom/client";
import { DeckImportChoice } from "../src/components/deck-import-choice.tsx";

function Page() {
  const [log, setLog] = useState<string[]>([]);
  return (
    <main data-import-fixture="synthetic">
      <p data-log="">{log.join(" ")}</p>
      <section data-case="exact">
        <DeckImportChoice
          autoFocus={false}
          verdict={{ kind: "exact", deckId: 4, deckName: "Lantern", locked: false, keepBoth: "available" }}
          onSkip={() => setLog((items) => [...items, "skip"])}
          onRetry={() => setLog((items) => [...items, "retry"])}
          onKeepBoth={() => setLog((items) => [...items, "keep"])}
        />
      </section>
      <section data-case="different">
        <DeckImportChoice
          autoFocus={false}
          verdict={{ kind: "same-name-different", deckId: 4, deckName: "Lantern", locked: true }}
          onSkip={() => setLog((items) => [...items, "different-skip"])}
        />
      </section>
      <section data-case="ambiguous">
        <DeckImportChoice autoFocus={false} verdict={{ kind: "ambiguous", cause: "unreadable" }} onSkip={() => setLog((items) => [...items, "ambiguous-skip"])} />
      </section>
    </main>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Page />);
