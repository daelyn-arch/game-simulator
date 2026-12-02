import { useEffect, useRef, useState } from 'react';
import type { TableView } from '@tabletop/shared';
import { TableRenderer } from '../table/renderer';
import { client } from '../net/store';
import { menuFor, type MenuItem } from './commands';
import { ContextMenu } from './ContextMenu';
import { ActionBar } from './ActionBar';

/** One player's board, drawn on its own canvas. */
function BoardCanvas({ view, seat, onMenu, onSelect }: { view: TableView; seat: string; onMenu: (ids: string[], x: number, y: number) => void; onSelect: (ids: string[]) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rRef = useRef<TableRenderer | null>(null);

  useEffect(() => {
    const r = new TableRenderer(
      {
        act: (a) => client.act(a),
        onSelect,
        onContextMenu: onMenu,
        onHover: () => {},
        onCamera: () => {},
        isOverHand: () => false,
        assetUrl: (p) => client.assetUrl(p),
        seatColor: (s) => client.seatColor(s),
        canAct: () => !!client.me?.seat,
      },
      seat,
    );
    rRef.current = r;
    r.init(hostRef.current!).then(() => client.state.view && r.update(client.state.view));
    return () => {
      r.destroy();
      rRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seat]);

  useEffect(() => {
    rRef.current?.update(view);
  }, [view]);

  return <div ref={hostRef} className="board-canvas" data-testid="board-canvas" />;
}

/**
 * Full-screen player boards: your supply, counters and anything else that
 * lives off the map. Tabs switch between players.
 */
export function BoardView({ view, onClose }: { view: TableView; onClose: () => void }) {
  const mySeat = client.me?.seat ?? null;
  const seatsWithBoards = view.seats.filter((s) => Object.values(view.objects).some((o) => o.board === s.id));
  const [seat, setSeat] = useState<string | null>(mySeat && seatsWithBoards.some((s) => s.id === mySeat) ? mySeat : (seatsWithBoards[0]?.id ?? null));
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [selection, setSelection] = useState<string[]>([]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !menu && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [menu, onClose]);

  return (
    <div className="board-view" data-testid="board-view">
      <div className="board-tabs">
        <div className="board-tab-list" role="tablist">
          {seatsWithBoards.map((s) => (
            <button
              key={s.id}
              role="tab"
              aria-selected={seat === s.id}
              className={`board-tab${seat === s.id ? ' active' : ''}`}
              style={{ borderColor: seat === s.id ? s.color : undefined }}
              onClick={() => {
                setSelection([]);
                setSeat(s.id);
              }}
            >
              <span className="dot" style={{ background: s.color }} />
              {s.name}
              {s.id === mySeat ? <span className="muted small"> (you)</span> : null}
            </button>
          ))}
        </div>
        <button className="board-close" onClick={onClose} aria-label="Back to the map">
          Map ✕
        </button>
      </div>
      {seat ? (
        <div className="board-body">
          <BoardCanvas
            key={seat}
            view={view}
            seat={seat}
            onSelect={setSelection}
            onMenu={(ids, x, y) => setMenu({ x, y, items: menuFor(ids, view, () => {}) })}
          />
          {!menu ? <ActionBar view={view} selection={selection} onPreview={() => {}} onMore={(items, x, y) => setMenu({ x, y, items })} /> : null}
          {seat !== mySeat ? <div className="board-note muted small">Viewing {view.seats.find((s) => s.id === seat)?.name}'s board</div> : null}
        </div>
      ) : (
        <div className="empty-table">
          <p>No player boards in this box.</p>
          <p className="muted">Boxes made with the Box Builder put each player's supply and counters on a board.</p>
        </div>
      )}
      {menu ? <ContextMenu {...menu} onClose={() => setMenu(null)} /> : null}
    </div>
  );
}
