import { createRoot } from "react-dom/client";
import { SourceProvenanceNote } from "../src/components/card-detail-text.tsx";

const accountA = "dev-user";
const accountB = "reader-22";

function Case({
  name,
  ownerId,
  deckId,
  cardId,
  role,
  face,
}: {
  name: string;
  ownerId?: string | null;
  deckId: string;
  cardId: string;
  role?: "upright" | "reversed" | null;
  face: "up" | "down";
}) {
  return (
    <section data-case={name}>
      <SourceProvenanceNote face={face} ownerId={ownerId} recorded={{ deckId, cardId, role }} />
    </section>
  );
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <main data-flag-fixture="synthetic">
      <Case name="up" ownerId={accountA} deckId="72" cardId="7" role="upright" face="up" />
      <Case name="reversed" ownerId={accountA} deckId="72" cardId="7" role="reversed" face="up" />
      <Case name="other" ownerId={accountA} deckId="72" cardId="8" role="upright" face="up" />
      <Case name="guest" ownerId={accountB} deckId="72" cardId="7" role="upright" face="up" />
      <Case name="down" ownerId={accountA} deckId="72" cardId="7" role="upright" face="down" />
      <Case name="missing" deckId="72" cardId="7" role="upright" face="up" />
    </main>,
  );
}
