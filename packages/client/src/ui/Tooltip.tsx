import type { TableView } from '@tabletop/shared';
import { client } from '../net/store';

const HINTS: Record<string, string> = {
  deck: 'Double-click to draw · right-click for more',
  card: 'Double-click to flip · drag to your hand or onto a deck',
  die: 'Double-click or R to roll',
  bag: 'Drag out to take one · drop pieces on it to return them',
  tile: 'Q/E to rotate · double-click to turn',
  counter: 'Click − / + to change',
};

export function Tooltip({ view, hover }: { view: TableView; hover: { id: string; x: number; y: number } }) {
  const o = view.objects[hover.id];
  if (!o) return null;
  let title = o.label ?? '';
  let body = '';
  if (o.kind === 'card') {
    const def = o.faceUp ? view.cards[o.cardId] : undefined;
    title = def?.name ?? (o.faceUp ? 'Card' : 'Face-down card');
    body = def?.text ?? '';
  } else if (o.kind === 'deck') {
    title = `${o.name} — ${o.count} card${o.count === 1 ? '' : 's'}`;
  } else if (o.kind === 'die') {
    title = `${o.label ?? `d${o.faces}`}: ${o.value}`;
  } else if (o.kind === 'bag') {
    title = `${o.label ?? 'Bag'} (${o.remaining === null ? 'unlimited' : `${o.remaining} left`})`;
  } else if (o.kind === 'counter') {
    title = `${o.label ?? 'Counter'}: ${o.value}`;
  } else if (o.kind === 'token' && o.count > 1) {
    title = `${o.label ?? 'Token'} ×${o.count}`;
  }
  if (!title) title = o.kind[0].toUpperCase() + o.kind.slice(1);
  const owner = o.owner ? view.seats.find((s) => s.id === o.owner) : undefined;
  return (
    <div className="tooltip" style={{ left: hover.x + 16, top: hover.y + 16 }}>
      <div className="tooltip-title">
        {title}
        {o.locked ? <span className="muted"> · locked</span> : null}
      </div>
      {owner ? (
        <div className="muted">
          <span className="dot" style={{ background: client.seatColor(owner.id) }} /> {owner.name}
        </div>
      ) : null}
      {body ? <div className="tooltip-body">{body}</div> : null}
      {HINTS[o.kind] ? <div className="tooltip-hint">{HINTS[o.kind]}</div> : null}
    </div>
  );
}
