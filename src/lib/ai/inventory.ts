/** Live model calls in this application. Deterministic work is listed separately and is not gated. */
export const AI_ENDPOINTS = ["askSolace", "previewEncounterStyle", "studyCard"] as const;

export type AiCapability = {
  id: string;
  name: string;
  uses: string;
  data: string;
};

export const AI_CAPABILITIES: AiCapability[] = [
  {
    id: "solace-chat",
    name: "Conversation with Solace",
    uses: "A chat completion on xAI when you send or regenerate a message.",
    data: "The message thread, any reading or note you chose to share, and journal text only from journals you already allowed. If you turn on reference cards, a reply may also name one installed card to show. It does not draw. Opening the conversation does not send a message, and it does not read the page you are on.",
  },
  {
    id: "card-conversation",
    name: "Saving an Encounter card with Solace",
    uses: "The same chat completion, with that card’s stored text in the request.",
    data: "The card packet and what you write. It does not rewrite the canonical Velomere wording.",
  },
  {
    id: "study-catalog",
    name: "Study with Solace",
    uses: "A vision response for one card at a time, and web search only when you ask for research.",
    data: "That card’s picture and its stored name, suit, and meanings. Research queries may include the deck or card title. It does not read journals, other decks, or hidden cards.",
  },
  {
    id: "companion-art",
    name: "Companion artwork",
    uses: "An image model when you ask to stylize an Encounter card.",
    data: "The frozen geometric image and the card’s meaning text. Geometry stays. Nothing replaces a picture until you approve it.",
  },
];

export const UNAFFECTED_WHEN_AI_OFF = [
  "Shuffling, cutting, drawing, and the physical deck",
  "Card meanings, learning links, and the Velomere guide",
  "Procedural geometry and the local Solace field (it is math on this device, not a model)",
  "Journals, spreads, imports, exports, and backups",
  "Explain Symbols, which reads a stored score and does not call a model",
];

export const PROVENANCE_NOTE =
  "Turning AI off stops new model requests. It does not erase conversations you already saved, and it does not relabel artwork that was already made with a model. Those records keep the provenance they had.";

/** A disable on this device blocks new requests here immediately. Another device still allowed by the account can send until the revocation is stored. A request already accepted by the provider cannot be recalled. */
export const REVOCATION_LIMIT =
  "Turning AI off stops new requests from this device at once. If the account copy cannot be reached, another signed-in device may still be allowed until that copy updates. A request the provider already accepted cannot be pulled back.";
