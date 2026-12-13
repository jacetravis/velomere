import type { Tutorial } from "./types";

const lantern = "The cards in a guide are examples. They are not your deck, and they are not a reading.";

export const TUTORIALS: Tutorial[] = [
  {
    id: "welcome",
    version: 1,
    kind: "welcome",
    title: "Welcome to The Threshold of Solace",
    description: "A short introduction to the space. It can be skipped, and it can be opened again from Settings.",
    slides: [
      {
        title: "Your space",
        demo: "room",
        body: "This is a private room for tarot, reflection, and keeping what you notice. Nothing here tells you what must happen.",
      },
      {
        title: "Your deck",
        demo: "deck-order",
        body: "The deck on the table is a real order of cards. A shuffle or a cut changes that order. The picture of the shuffle is how the change looks.",
        aside: "The app remembers each card. The animation shows the movement. The order that remains is what you draw from.",
      },
      {
        title: "Your table",
        demo: "table",
        body: "Hold to shuffle. Touch where you want the packets to break. Cut, then draw into a one-card pull or a spread.",
      },
      {
        title: "Your collection",
        demo: "collection",
        body: "Decks can be browsed, imported, and given their own backs and tables. A Velomere deck is not the same thing as a deck you brought in.",
      },
      {
        title: "The Velomere",
        demo: "encounter",
        body: "An encounter sets two Velomere cards in relation. What appears is an interpretation of that meeting, not a fact about your future.",
      },
      {
        title: "Your journal",
        demo: "journal",
        body: "Readings, dreams, rituals, and conversations can be kept. A reflection is yours. It does not replace the card’s own meaning.",
      },
      {
        title: "Solace",
        demo: "solace",
        requiresAi: true,
        body: "Solace is an optional companion for talking through a reading or a thought. She is not an authority, and you do not have to use her.",
      },
      {
        title: "Your pace",
        demo: "pace",
        body: "Every major page has a guide, marked by a circle with a question. Open one when you want it. Nothing is locked until you do.",
      },
    ],
  },
  {
    id: "table",
    version: 1,
    kind: "page",
    title: "The Reading Table",
    description: "How a shuffle, a cut, and a draw use the deck that is actually here.",
    advancedId: "table-depth",
    slides: [
      {
        title: "The resting deck",
        demo: "deck-order",
        body: "The squared deck is the order you will draw from. It stays until you shuffle, cut, or draw.",
      },
      {
        title: "Hold to shuffle",
        demo: "shuffle",
        body: "Press and hold the control. Where you first touch chooses how the packets are grouped. Release, and the movement already begun finishes.",
        aside: "Dragging without holding scrolls the page. The hold is what shuffles.",
      },
      {
        title: "The styles",
        demo: "styles",
        body: "Table Preferences offers Original, Overhand, Riffle & Bridge, Hindu, Table Wash, and Three-Packet Cut. Each one moves the same cards in a different way.",
      },
      {
        title: "The cut",
        demo: "cut",
        body: "Slide along the deck to choose the place. The card that leaves comes off the bottom of the lifted half and settles on the other half. Turned lift is the usual cut.",
      },
      {
        title: "Draw",
        demo: "draw",
        body: "A draw shows the next card face up, and the deck stays. Tap the card to put it back. A still press opens the full card. Moving a finger turns it in your hand. Gathering sends cards back to the deck. Turning a card does not decide an outcome.",
      },
      {
        title: "Preferences",
        demo: "prefs",
        body: "Settings keeps the hand, reversals, shuffle, cut, and deck history. Deck scale on the table lasts for this visit until you save it. None of this adds or removes cards.",
      },
      {
        title: "When you are done",
        demo: "clear",
        body: "Gather cards brings them back onto the deck. When cards were out, one wash follows. If deck history is off, the deck is sorted to card order before that wash. Saved readings, journals, decks, art, and settings stay. The mark at the upper right of the table returns the view without moving the cards.",
      },
    ],
  },
  {
    id: "table-depth",
    version: 1,
    kind: "advanced",
    title: "What the table is doing",
    description: "The difference between the deck’s order and the picture of a shuffle.",
    slides: [
      {
        title: "Identities, not extras",
        demo: "order-advanced",
        body: "A shuffle records movements of the cards you already have. The faces you see traveling are a picture of those movements.",
      },
      {
        title: "The edge is a picture",
        demo: "edge",
        body: "A thick edge is drawn with a few sheets so it stays light. Those sheets are not extra cards, and they are not a second deck.",
      },
      {
        title: "The order remains",
        demo: "deck-order",
        body: "When the movement ends, the draw pile is the order those movements produced. That order is what the next card comes from.",
      },
    ],
  },
  {
    id: "decks",
    version: 1,
    kind: "page",
    title: "Deck Collection",
    description: "Finding, opening, and keeping decks.",
    slides: [
      {
        title: "The shelves",
        demo: "collection",
        body: "Decks are grouped. Open a group to see what is inside, and close it again when you are done looking.",
      },
      {
        title: "Open a deck",
        demo: "deck-card",
        body: "Choose a deck to see its cards. The one you use on the table is the active deck. Opening a guide does not change it.",
      },
      {
        title: "Bring a deck in",
        demo: "import",
        body: "You can start a fresh deck or import a supported deck file from that deck’s own page. An import does not rewrite your other decks.",
      },
      {
        title: "Three kinds",
        demo: "kinds",
        body: "A traditional or imported deck keeps the meanings it arrived with. A Velomere deck can enter encounters. A journal deck holds what you have kept.",
      },
      {
        title: "Backs and tables",
        demo: "backs",
        body: "Where a deck allows it, its back and table picture can be its own. Velomere’s back stays on Velomere. Another deck’s picture does not replace the room theme.",
      },
    ],
  },
  {
    id: "deck",
    version: 1,
    kind: "page",
    title: "This deck",
    description: "Reading one deck without changing the order on the table.",
    slides: [
      {
        title: "The cards",
        demo: "deck-card",
        body: "Browse the cards in this deck. Opening one shows its name, keywords, and the meaning written for it.",
      },
      {
        title: "Upright and shadow",
        demo: "orient",
        body: "Where a card has both, upright and shadow are two directions of the same card. Shadow is not a punishment, and upright is not a promise.",
      },
      {
        title: "What this deck can do",
        demo: "kinds",
        body: "If this is a Velomere deck, encounters and original geometry are part of it. An imported or static deck keeps its own art and does not grow new procedural cards.",
      },
      {
        title: "Artwork",
        demo: "art",
        body: "Where companion artwork exists, you can look at it beside the original geometry. The geometry that was generated stays as it was. A companion picture does not replace it.",
      },
    ],
  },
  {
    id: "spreads",
    version: 1,
    kind: "page",
    title: "Spreads",
    description: "Layouts you can take to the table.",
    slides: [
      {
        title: "A layout",
        demo: "spreads",
        body: "A spread is a set of positions. Each position says how a card’s meaning is being asked to apply. It does not change the card.",
      },
      {
        title: "Yours and the ones already here",
        demo: "collection",
        body: "Some spreads came with the room. Others are ones you saved. Opening one does not put it on the table until you choose it.",
      },
      {
        title: "Use it at the table",
        demo: "table",
        body: "Select a spread for the Reading Table from Table Preferences, or from the spread itself when that action is offered.",
      },
      {
        title: "Make one",
        demo: "spread-edit",
        body: "Create or edit a spread when you want different positions. The guide on the editor shows how a position is placed.",
      },
    ],
  },
  {
    id: "spread",
    version: 1,
    kind: "page",
    title: "This spread",
    description: "What a single layout is for.",
    slides: [
      {
        title: "Positions",
        demo: "spreads",
        body: "Each mark is a place a card will land. Its name is the question that place is asking.",
      },
      {
        title: "Order",
        demo: "draw",
        body: "Cards leave the deck in the position order. The first position receives the first card you draw for the spread.",
      },
      {
        title: "On the table",
        demo: "table",
        body: "Choosing this spread for a reading uses it there. Looking at it here does not start a reading.",
      },
    ],
  },
  {
    id: "spread-editor",
    version: 1,
    kind: "page",
    title: "Spread editor",
    description: "An example layout. Nothing you do in the guide is saved.",
    slides: [
      {
        title: "Add a position",
        demo: "spread-edit",
        body: "Add position creates the next place in the draw order. The number on the card is that place.",
      },
      {
        title: "Place it",
        demo: "place",
        body: "Tap a position, then tap the table to set it down. You can also type its place. On a reading, the layout opens to the edges and every card keeps one scale.",
      },
      {
        title: "Turn it",
        demo: "rotate",
        body: "A position can sit at 0°, 90°, 180°, or 270°. A note can belong to that angle. Turning the position does not reverse the card by itself.",
      },
      {
        title: "Name the ask",
        demo: "name",
        body: "Give the position a name, and say how the card’s meaning applies there. That sentence is the position’s job.",
      },
      {
        title: "Save",
        demo: "save",
        body: "Save keeps the spread with your layouts. This guide uses an example only. Closing it leaves your saved spreads untouched.",
      },
    ],
  },
  {
    id: "encounters",
    version: 1,
    kind: "page",
    title: "Velomere encounters",
    description: "A meeting between cards, and the interpretation that can come from it.",
    slides: [
      {
        title: "A meeting",
        demo: "encounter",
        body: "An encounter is two eligible Velomere cards brought into relation. The result is a reading of that relation. It is not a predetermined truth.",
      },
      {
        title: "Choose the cards",
        demo: "deck-card",
        body: "Start from Velomere cards. A traditional imported deck does not enter this table.",
      },
      {
        title: "What meets",
        demo: "join",
        body: "Upright looks toward. Shadow looks away. The geometry shows where their language meets and where it stays open.",
      },
      {
        title: "Meaning and picture",
        demo: "art",
        body: "You can look at the resulting meaning and the picture that belongs to it. The canonical meaning of each source card stays itself.",
      },
      {
        title: "Going further",
        demo: "recurse",
        body: "Where the table allows it, a result can meet another card. Each step is another interpretation. Saving uses the workflow already on the page.",
      },
    ],
  },
  {
    id: "personal",
    version: 1,
    kind: "page",
    title: "Personal Velomere",
    description: "Cards and encounters you have kept.",
    slides: [
      {
        title: "What you kept",
        demo: "collection",
        body: "This is the shelf of personal cards and saved encounters. Browsing it does not start a new encounter.",
      },
      {
        title: "Open one",
        demo: "art",
        body: "Open a saved encounter to see its picture, its words, and the original geometry. The geometry that was made does not get redrawn by looking.",
      },
      {
        title: "Companion pictures",
        demo: "styles",
        body: "Where styles are offered, a companion picture sits beside the original. It does not replace the geometry, and a locked picture stays locked.",
      },
    ],
  },
  {
    id: "collection",
    version: 1,
    kind: "page",
    title: "This collection",
    description: "One saved group of encounter artwork.",
    slides: [
      {
        title: "The group",
        demo: "collection",
        body: "A collection gathers saved encounters. Opening it shows what you already kept.",
      },
      {
        title: "Artwork",
        demo: "art",
        body: "Look at the pictures and, where it is offered, the original geometry. The original stays immutable.",
      },
      {
        title: "Leave the shelf",
        demo: "kinds",
        body: "Removing a collection from the Decks page, when that action is offered, does not erase canonical cards or the personal Velomere deck.",
      },
    ],
  },
  {
    id: "journal",
    version: 1,
    kind: "page",
    title: "Journal",
    description: "A place for what you want to keep. The examples are fiction.",
    slides: [
      {
        title: "Four shelves",
        demo: "journal",
        body: "Card holds readings. Dream, Ritual, and Solace hold those other notes. Each shelf is only what you put there.",
      },
      {
        title: "A new entry",
        demo: "write",
        body: "Create an entry from the shelf you are on. The lines in this guide are an example called The Lantern. They are not your journal.",
      },
      {
        title: "Return",
        demo: "revisit",
        body: "Open an older entry to read it again. Organizing it does not change the deck that produced a reading.",
      },
      {
        title: "Meaning and reflection",
        demo: "orient",
        body: "The card’s written meaning stays the card’s. What you add is a personal reflection. One does not overwrite the other.",
      },
      {
        title: "A copy of the room",
        demo: "save",
        body: "A backup of journals, decks, and table settings is made from Settings, under Import & Export. This guide does not export anything.",
      },
    ],
  },
  {
    id: "solace",
    version: 1,
    kind: "page",
    requiresAi: true,
    title: "Solace",
    description: "An optional conversation. She does not decide for you.",
    slides: [
      {
        title: "Begin",
        demo: "solace",
        body: "Start a conversation when you want to think out loud. You can also leave Solace closed.",
      },
      {
        title: "What she can sit with",
        demo: "thread",
        body: "A reading, an encounter, or a reflection can be the subject. Solace responds. She does not replace the card, the journal, or another person.",
      },
      {
        title: "The thread",
        demo: "revisit",
        body: "The thread stays with you until you save it. Saving a personal card does not save the conversation, and saving the conversation is a separate act.",
      },
      {
        title: "Beside the page",
        demo: "thread",
        requiresAi: true,
        body: "A small Solace control sits at the lower right of other pages. Open it to keep this same conversation beside the table, a deck, or a journal. It does not start a second chat, and it does not read the page on its own.",
      },
      {
        title: "Close and return",
        demo: "solace",
        requiresAi: true,
        body: "Minimize keeps the thread. Expand opens this page without placing a card or sending a message. Listening starts only when you choose Speak, and it stops when the window closes.",
      },
      {
        title: "A card from a conversation",
        demo: "adopt",
        body: "If a workflow offers a questionnaire and a way to keep a card, that path is separate from the chat. The guide on that page explains it. Nothing is sent by opening this guide.",
      },
    ],
  },
  {
    id: "adoption",
    version: 1,
    kind: "page",
    title: "Keeping a card",
    description: "How a card leaves a conversation and becomes something you can keep.",
    slides: [
      {
        title: "Two meanings",
        demo: "orient",
        body: "You can look at the original meaning and, when there is a picture, the card itself. The conversation is not the same thing as the card.",
      },
      {
        title: "The questions",
        demo: "write",
        body: "The page asks you to name what you are keeping. Those words are yours. They do not rewrite the source card.",
      },
      {
        title: "Where it goes",
        demo: "save",
        body: "Saving puts it in a collection you can read on the table. A saved encounter card does not re-enter an encounter. This guide does not save one.",
      },
    ],
  },
  {
    id: "guide",
    version: 1,
    kind: "page",
    title: "Velomere Guide",
    description: "The book beside the table. The guide does not replace it.",
    slides: [
      {
        title: "The language",
        demo: "guide",
        body: "The Guide is where the Velomere’s own terms live: the Major Arcana, the suits, and the court. Use those words as they are written there.",
      },
      {
        title: "A card",
        demo: "deck-card",
        body: "Open a card in the Guide to read its canonical meaning. That text is the reference. A journal note is not part of it.",
      },
      {
        title: "Beside the work",
        demo: "table",
        body: "Leave the Guide open in mind while you use the table, an encounter, or Solace. The Guide explains. It does not draw the card for you.",
      },
    ],
  },
  {
    id: "settings",
    version: 1,
    kind: "page",
    title: "Settings",
    description: "The room, the table, and this guide.",
    slides: [
      {
        title: "The room",
        demo: "room",
        body: "Room chooses the theme of the whole app, and the table under the cards. A deck with its own table picture keeps that picture.",
      },
      {
        title: "Hands",
        demo: "prefs",
        body: "Table Preferences sets the Velomere hand apart from the Reading Table hand. Cut and shuffle choices live with the table, not in this list.",
      },
      {
        title: "Voice",
        demo: "solace",
        requiresAi: true,
        body: "Solace Voice is how a reply is read aloud, and how fast. It does not change what she says.",
      },
      {
        title: "Copies",
        demo: "save",
        body: "Import & Export is where a table backup is made. A deck file is imported on that deck’s page. A Velomere Archive is a different file. Restoring a backup overwrites.",
      },
      {
        title: "These guides",
        demo: "pace",
        body: "Tutorials, on this page, replays the welcome, opens any page guide, and can hide the small suggestions. Resetting them forgets only the guides, not your decks or journal.",
      },
    ],
  },
  {
    id: "bench",
    version: 1,
    kind: "advanced",
    title: "Rootline bench",
    description: "A diagnostic table. It is not part of an ordinary reading.",
    slides: [
      {
        title: "Why it is here",
        demo: "bench",
        body: "The bench draws one Velomere stream so you can see how a meeting is built. Nothing is drawn until you choose a host and render.",
      },
      {
        title: "Host and guest",
        demo: "encounter",
        body: "One card is one stream. Two cards start apart. Upright looks toward. Shadow looks away.",
      },
      {
        title: "What a path requires",
        demo: "join",
        body: "A path moves only when both passages attest a term. An earned meeting joins at the top. An unresolved meeting stays open.",
      },
      {
        title: "It does not keep a reading",
        demo: "save",
        body: "Rendering here is a check. Saved decks stay as they were. This guide does not render anything.",
      },
    ],
  },
  {
    id: "arrival",
    version: 1,
    kind: "page",
    title: "Before you enter",
    description: "What signing in is for.",
    slides: [
      {
        title: "The room is yours",
        demo: "room",
        body: "Signing in keeps your decks, settings, and journals with your account. Other people cannot open or change them.",
      },
      {
        title: "Two ways in",
        demo: "arrival",
        body: "Gmail uses your Google account. Grok uses the X account you sign in to Grok with. Either one is only the key to this room.",
      },
      {
        title: "Nothing is read yet",
        demo: "pace",
        body: "You do not need a reading to enter. When you are inside, the guides on each page will wait until you ask.",
      },
    ],
  },
];

const byId = new Map(TUTORIALS.map((tutorial) => [tutorial.id, tutorial]));

export function tutorialById(id: string | null | undefined): Tutorial | null {
  if (!id) return null;
  return byId.get(id) ?? null;
}

export function pageTutorials() {
  return TUTORIALS.filter((tutorial) => tutorial.kind === "page");
}

export function advancedTutorials() {
  return TUTORIALS.filter((tutorial) => tutorial.kind === "advanced");
}

export const EXAMPLE_NOTE = lantern;
