import { forwardRef, useState } from 'react';
import type { TableView } from '@tabletop/shared';
import { client, useClient } from '../net/store';
import { CardFace } from './CardFace';
import { ContextMenu } from './ContextMenu';
import type { MenuItem } from './commands';

interface Props {
  view: TableView;
  onPreviewCard: (cardId: string) => void;
  /** World position at the centre of the current view. */
  viewCenter: () => { x: number; y: number };
}

export const HandTray = forwardRef<HTMLDivElement, Props>(function HandTray({ view, onPreviewCard, viewCenter }, ref) {
  const seat = useClient((s) => s.players.find((p) => p.id === s.playerId)?.seat ?? null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const color = client.seatColor(seat);

  const menuFor = (cardId: string): MenuItem[] => {
    const decks = Object.values(view.objects).filter((o) => o.kind === 'deck');
    const center = viewCenter;
    return [
      { label: 'Play face up (centre of view)', run: () => client.act({ type: 'fromHand', cardId, ...center(), faceUp: true }) },
      { label: 'Play face down (centre of view)', run: () => client.act({ type: 'fromHand', cardId, ...center(), faceUp: false }) },
      { label: 'Preview', run: () => onPreviewCard(cardId) },
      ...decks.flatMap((d) => [
        { label: `Put on top of ${d.name}`, run: () => client.act({ type: 'handToDeck', cardId, deckId: d.id, position: 'top' as const }) },
        { label: `Put on bottom of ${d.name}`, run: () => client.act({ type: 'handToDeck', cardId, deckId: d.id, position: 'bottom' as const }) },
      ]),
    ];
  };

  return (
    <div ref={ref} className="hand-tray" data-testid="hand" style={{ borderColor: color }}>
      <div className="hand-label">
        {seat ? (
          <>
            Your hand <span className="muted">· {view.hand.length}</span>
          </>
        ) : (
          <span className="muted">Take a seat to hold cards</span>
        )}
      </div>
      <div className="hand-cards">
        {view.hand.length === 0 && seat ? (
          <div className="muted hand-empty">Drag cards here, or double-click a deck to draw.</div>
        ) : null}
        {view.hand.map((id) => (
          <div
            key={id}
            className="hand-card"
            data-testid="hand-card"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-tabletop-card', id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDoubleClick={() => onPreviewCard(id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, items: menuFor(id) });
            }}
            title="Drag onto the table to play (hold Alt for face down). Right-click for more."
          >
            <CardFace def={view.cards[id]} width={90} />
          </div>
        ))}
      </div>
      {menu ? <ContextMenu {...menu} onClose={() => setMenu(null)} /> : null}
    </div>
  );
});
