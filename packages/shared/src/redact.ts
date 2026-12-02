import type { CardDef, DeckView, ObjectView, TableState, TableView } from './types';

/**
 * Build the view of the table that one viewer is allowed to see.
 * - Deck contents and order are never sent, only a count (and the top card if the deck is face up).
 * - Face-down cards on the table carry no front information.
 * - Other players' hands are reduced to counts.
 */
export function redact(state: TableState, viewerSeat: string | null): TableView {
  const cards: Record<string, CardDef> = {};
  const reveal = (id: string) => {
    const def = state.cards[id];
    if (def) cards[id] = def;
  };

  const objects: Record<string, ObjectView> = {};
  for (const [id, o] of Object.entries(state.objects)) {
    if (o.kind === 'deck') {
      const { cards: deckCards, ...rest } = o;
      const view: DeckView = { ...rest, count: deckCards.length };
      if (o.faceUp && deckCards.length > 0) {
        view.top = deckCards[0];
        reveal(deckCards[0]);
      }
      objects[id] = view;
    } else if (o.kind === 'card') {
      if (o.faceUp) {
        reveal(o.cardId);
        objects[id] = o;
      } else {
        // Hide which card this is: the id stays per-object but the card id is blanked.
        objects[id] = { ...o, cardId: '' };
      }
    } else {
      objects[id] = o;
    }
  }

  const hand = viewerSeat ? [...(state.hands[viewerSeat] ?? [])] : [];
  hand.forEach(reveal);

  const handCounts: Record<string, number> = {};
  for (const s of state.seats) handCounts[s.id] = state.hands[s.id]?.length ?? 0;

  return {
    boxName: state.boxName,
    grid: state.grid,
    seats: state.seats,
    objects,
    cards,
    templates: state.templates,
    hand,
    handCounts,
    log: state.log.slice(-100),
  };
}
