import { createRoot } from "react-dom/client";
import { SourceProvenanceNote } from "../src/components/card-detail-text.tsx";
import { reviewedContentVersion, type ReviewedSourceEvidence } from "../src/lib/cards/source-provenance.ts";

const text = "Checked wording.";
const version = reviewedContentVersion(text);
const trusted: readonly ReviewedSourceEvidence[] = [
  {
    id: "trusted-synthetic-source-42",
    deckId: "72",
    cardId: "7",
    role: "upright",
    text,
    contentVersion: version,
    edition: "Reviewed edition",
    locator: "p. 14",
    url: "https://example.invalid/reviewed",
  },
];

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <main data-source-fixture="synthetic">
      <section data-case="missing">
        <SourceProvenanceNote recorded={{}} />
      </section>
      <section data-case="recorded">
        <SourceProvenanceNote
          linkLabel="Recorded link"
          recorded={{
            deckId: "72",
            cardId: "7",
            role: "upright",
            text: "Checked wording.",
            edition: "1909",
            locator: "plate 3",
            url: "https://example.invalid/waite",
            evidenceId: "trusted-synthetic-source-42",
            claim: "A saved claim is not a review.",
          }}
        />
      </section>
      <section data-case="unsafe">
        <SourceProvenanceNote recorded={{ url: "javascript:alert(1)", edition: "1909" }} />
      </section>
      <section data-case="verified">
        <SourceProvenanceNote
          linkLabel="Recorded link"
          trusted={trusted}
          recorded={{
            deckId: "72",
            cardId: "7",
            role: "upright",
            text: "Checked wording.",
            contentVersion: version,
            edition: "1909",
            url: "https://example.invalid/waite",
            evidenceId: "copied-id-not-the-proof",
            claim: "A saved claim is not a review.",
          }}
        />
      </section>
      <section data-case="copied">
        <SourceProvenanceNote
          linkLabel="Recorded link"
          trusted={trusted}
          recorded={{
            deckId: "73",
            cardId: "7",
            role: "upright",
            text: "Checked wording.",
            contentVersion: "wording-v1",
            evidenceId: "trusted-synthetic-source-42",
            url: "https://example.invalid/waite",
          }}
        />
      </section>
      <section data-case="canonical">
        <SourceProvenanceNote
          recorded={{
            deckId: "72",
            cardId: "7",
            role: "upright",
            text: "Checked wording.",
            url: "https://example.invalid/canon",
            evidenceId: "trusted-synthetic-source-42",
            canonicalStatus: "Canonical wording. New visual mark.",
          }}
        />
      </section>
    </main>,
  );
}
