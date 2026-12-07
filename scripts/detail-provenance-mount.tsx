import { useState } from "react";
import { createRoot } from "react-dom/client";
import { CardMeaningBlocks, UserNoteField } from "../src/components/card-detail-text.tsx";

function Note() {
  const [value, setValue] = useState("A note kept on the card.");
  return <UserNoteField id="detail-note" value={value} onChange={setValue} />;
}

const trusted = [{ id: "trusted-synthetic-source-41", explicit: "verified-source" as const }];
const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <main data-detail-fixture="synthetic">
      <section data-case="verified">
        <CardMeaningBlocks
          text="Checked wording."
          claim={{ evidenceId: "trusted-synthetic-source-41", explicit: "verified-source" }}
          trusted={trusted}
        />
      </section>
      <section data-case="ambiguous">
        <CardMeaningBlocks
          text={"Source: https://example.invalid/waite\n\nA title is not a check."}
          claim={{
            title: "The Pictorial Key",
            url: "https://example.invalid/waite",
            imported: true,
            legacy: true,
            aiText: true,
            explicit: "verified-source",
            evidenceId: "trusted-synthetic-source-41",
          }}
          trusted={trusted}
        />
      </section>
      <section data-case="generated">
        <CardMeaningBlocks text={"Stored line.\n\n[PERSONALIZED CONTEXT — The Dance]\nGenerated line. This is the source."} />
      </section>
      <section data-case="missing">
        <CardMeaningBlocks text="" empty="No text is recorded." />
      </section>
      <Note />
    </main>,
  );
}
