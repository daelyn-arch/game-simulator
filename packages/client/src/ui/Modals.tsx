import type { TableView } from '@tabletop/shared';
import { client, useClient } from '../net/store';
import { CardFace } from './CardFace';

function Backdrop({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="modal" onPointerDown={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

/** Large view of a card or tile. `target` is an object id, or `hand:<cardId>`. */
export function PreviewModal({ view, target, onClose }: { view: TableView; target: string; onClose: () => void }) {
  let content: React.ReactNode = null;
  if (target.startsWith('hand:')) {
    content = <CardFace def={view.cards[target.slice(5)]} width={280} />;
  } else {
    const o = view.objects[target];
    if (o?.kind === 'card') content = <CardFace def={o.faceUp ? view.cards[o.cardId] : undefined} back={o.back} faceDown={!o.faceUp} width={280} />;
    else if (o?.kind === 'deck') content = o.faceUp && o.top ? <CardFace def={view.cards[o.top]} width={280} /> : <CardFace back={o.back} faceDown width={280} />;
    else if (o?.kind === 'tile') {
      const url = client.assetUrl(o.image);
      content = url ? (
        <img src={url} alt={o.label ?? 'Tile'} style={{ width: 360, transform: `rotate(${o.rotation}deg)` }} />
      ) : (
        <div className="tile-preview" style={{ background: o.color ?? '#33384a' }}>{o.label ?? 'Tile'}</div>
      );
    } else if (o) content = <div className="tile-preview">{o.label ?? o.kind}</div>;
  }
  if (!content) return null;
  return (
    <Backdrop onClose={onClose}>
      <div className="preview">{content}</div>
    </Backdrop>
  );
}

export function PeekModal() {
  const peek = useClient((s) => s.peek);
  if (!peek) return null;
  return (
    <Backdrop onClose={() => client.closePeek()}>
      <h3>Top of {peek.deckName}</h3>
      <p className="muted">Only you can see these. The first card is the top of the deck.</p>
      <div className="peek-row">
        {peek.cards.map((c, i) => (
          <CardFace key={i} def={c} width={150} />
        ))}
      </div>
      <button onClick={() => client.closePeek()}>Done</button>
    </Backdrop>
  );
}
