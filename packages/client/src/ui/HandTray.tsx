import { forwardRef, useState } from 'react';
import type { TableView } from '@tabletop/shared';
import { client, useClient } from '../net/store';
import { CardFace } from './CardFace';
import { UnitsTray } from './UnitsTray';
import { ContextMenu } from './ContextMenu';
import type { MenuItem } from './commands';

interface Props {
  view: TableView;
  onPreviewCard: (cardId: string) => void;
  /** World position at the centre of the current view. */
  viewCenter: () => { x: number; y: number };
  placing: string | null;
  onPickUnit: (bagId: string | null) => void;
}

export const HandTray = forwardRef<HTMLDivElement, Props>(function HandTray({ view, onPreviewCard, viewCenter, placing, onPickUnit }, ref) {
  const seat = useClient((s) => s.players.find((p) => p.id === s.playerId)?.seat ?? null);
  const covered = useClient((s) => s.handCovered);
  const seatName = view.seats.find((x) => x.id === seat)?.name;
  const hasSupply = !!seat && Object.values(view.objects).some((o) => o.kind === 'bag' && o.board === seat);
  const [tab, setTab] = useState<'hand' | 'units'>('hand');
  const showUnits = tab === 'units' && hasSupply;
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const color = client.seatColor(seat);
  const cardWidth = window.matchMedia('(max-width: 800px)').matches ? 62 : 90;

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
        {hasSupply ? (
          <div className="tray-tabs" role="tablist">
            <button role="tab" aria-selected={!showUnits} className={!showUnits ? 'active' : ''} onClick={() => setTab('hand')}>
              Hand <span className="muted">· {view.hand.length}</span>
            </button>
            <button role="tab" data-testid="units-tab" aria-selected={showUnits} className={showUnits ? 'active' : ''} onClick={() => setTab('units')}>
              Units
            </button>
            <span className="muted small tray-hint">Drop pieces here to return them</span>
          </div>
        ) : seat ? (
          <>
            Your hand <span className="muted">· {view.hand.length}</span>
          </>
        ) : (
          <span className="muted">Take a seat to hold cards</span>
        )}
      </div>
      {showUnits ? (
        <div className="hand-cards units">
          <UnitsTray view={view} seat={seat} placing={placing} onPick={onPickUnit} />
        </div>
      ) : covered ? (
        <button className="hand-cover" data-testid="reveal-hand" onClick={() => client.revealHand()}>
          Hand hidden — pass the device to {seatName}, then tap to show their {view.hand.length} card{view.hand.length === 1 ? '' : 's'}
        </button>
      ) : (
      <div className="hand-cards">
        {view.hand.length === 0 && seat ? (
          <div className="muted hand-empty">Drag cards here, or double-tap a deck to draw.</div>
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
            onClick={(e) => setMenu({ x: e.clientX, y: e.clientY - 10, items: menuFor(id) })}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, items: menuFor(id) });
            }}
            title="Tap for options, or drag onto the table to play (hold Alt for face down)."
          >
            <CardFace def={view.cards[id]} width={cardWidth} />
          </div>
        ))}
      </div>
      )}
      {menu ? <ContextMenu {...menu} onClose={() => setMenu(null)} /> : null}
    </div>
  );
});
