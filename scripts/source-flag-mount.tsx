import { createRoot } from "react-dom/client";
import { SourceProvenanceNote } from "../src/components/card-detail-text.tsx";

const guestA = `guest_${"ab".repeat(16)}`;
const guestB = `guest_${"cd".repeat(16)}`;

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
      <Case name="up" ownerId={guestA} deckId="72" cardId="7" role="upright" face="up" />
      <Case name="reversed" ownerId={guestA} deckId="72" cardId="7" role="reversed" face="up" />
      <Case name="other" ownerId={guestA} deckId="72" cardId="8" role="upright" face="up" />
      <Case name="guest" ownerId={guestB} deckId="72" cardId="7" role="upright" face="up" />
      <Case name="down" ownerId={guestA} deckId="72" cardId="7" role="upright" face="down" />
      <Case name="missing" deckId="72" cardId="7" role="upright" face="up" />
    </main>,
  );
}
