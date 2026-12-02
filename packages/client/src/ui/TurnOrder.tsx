import type { CardObj, TableView } from '@tabletop/shared';
import { client } from '../net/store';

/**
 * Turn order from the role cards players have taken: lowest card number goes first.
 * Shown along the top of the map.
 */
export function TurnOrder({ view, onFocus }: { view: TableView; onFocus: (x: number, y: number) => void }) {
  const held = new Map<string, CardObj[]>();
  for (const o of Object.values(view.objects)) {
    if (o.kind !== 'card' || !o.owner || o.board || !o.origin || !o.faceUp) continue;
    held.set(o.owner, [...(held.get(o.owner) ?? []), o]);
  }
  if (held.size === 0) return null;
  const order = (c: CardObj) => view.cards[c.cardId]?.order ?? Infinity;
  const rows = [...held.entries()]
    .map(([seat, cards]) => ({ seat, cards: cards.sort((a, b) => order(a) - order(b)) }))
    .sort((a, b) => order(a.cards[0]) - order(b.cards[0]));
  return (
    <div className="turn-order" data-testid="turn-order" aria-label="Turn order">
      {rows.map(({ seat, cards }, i) => {
        const s = view.seats.find((x) => x.id === seat);
        return (
          <button key={seat} className="turn-chip" style={{ borderColor: client.seatColor(seat) }} onClick={() => onFocus(cards[0].x, cards[0].y)}>
            <span className="turn-pos">{i + 1}</span>
            <span className="dot" style={{ background: client.seatColor(seat) }} />
            <span className="turn-seat">{s?.name ?? seat}</span>
            <span className="muted">{cards.map((c) => view.cards[c.cardId]?.name ?? '?').join(', ')}</span>
          </button>
        );
      })}
    </div>
  );
}
