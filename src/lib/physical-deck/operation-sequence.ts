/**
 * What the Reading Table controls do. Zones only.
 * No card name, no pile order, and no stored history.
 */
export function operationSequence(spreadPositions: number): string[] {
  const positions = Number.isFinite(spreadPositions) ? Math.max(0, Math.floor(spreadPositions)) : 1;
  const waiting = positions >= 2;
  const notes = [
    waiting
      ? "Shuffle and cut change only the order of the draw pile. Cards already on the waiting stack, and cards already on the table, stay in those places."
      : "Shuffle and cut change only the order of the draw pile. A card already on the table stays there.",
    "Choosing a packet size, sliding along the deck to preview a cut, or dragging without holding does not change that order. A finished shuffle pass or a finished cut keeps the new order, and then the picture plays. Letting go stops further shuffles. An order already kept stays.",
    waiting
      ? "A draw takes the top card of the draw pile and places it face down on the table. A tap turns that card face up. A tap on the face-up card opens it and does not move the deck. Gathering returns it to the top of the draw pile."
      : "A draw takes the top card of the draw pile and shows it face up. The deck stays. A tap puts that card back on top of the deck. A still press opens the full card. Moving a finger turns the card in hand. Gathering returns it to the top of the draw pile.",
  ];
  if (waiting) {
    notes.push(
      "This spread keeps a waiting stack. Each draw moves only the top card of the draw pile onto that stack, face down. Before the spread is laid out, the side pile is that stack. Tapping it returns only the latest card to the top of the draw pile.",
      "When every card for the spread has been drawn, the first of those cards is placed on the table face down. Flipping it turns that card only. After that, a tap on the waiting stack places the next waiting card on its own position, face up. Dragging the stack only moves where it sits.",
    );
  }
  notes.push(
    "A long hold can let one card slip out of the draw pile. It stays face down. Tapping it draws that card.",
    "Gather cards returns cards that left the draw pile. It does not name them, and it does not open a separate history.",
  );
  return notes;
}
