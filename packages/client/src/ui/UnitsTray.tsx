import type { BagObj, TableView } from '@tabletop/shared';
import { client } from '../net/store';

/** Your supply (bags on your player board), for placing units on the map. */
export function UnitsTray({
  view,
  seat,
  placing,
  onPick,
}: {
  view: TableView;
  seat: string | null;
  placing: string | null;
  onPick: (bagId: string | null) => void;
}) {
  if (!seat) return <div className="muted hand-empty">Take a seat to use your supply.</div>;
  const bags = Object.values(view.objects).filter((o): o is BagObj => o.kind === 'bag' && o.board === seat);
  if (bags.length === 0) return <div className="muted hand-empty">Your player board has no supply bags.</div>;
  const color = client.seatColor(seat) ?? '#888';
  return (
    <>
      {bags
        .sort((a, b) => a.x - b.x || a.y - b.y)
        .sort((a, b) => a.y - b.y)
        .map((b) => {
          const tpl = view.templates[b.template];
          const img = client.assetUrl(tpl && 'image' in tpl ? tpl.image : undefined);
          const empty = b.remaining !== null && b.remaining <= 0;
          return (
            <button
              key={b.id}
              className={`unit-chip${placing === b.id ? ' active' : ''}`}
              data-testid="unit-chip"
              disabled={empty}
              onClick={() => onPick(placing === b.id ? null : b.id)}
              title={`${b.label ?? 'Piece'} — tap, then tap the map to place`}
            >
              <span className="unit-icon" style={{ background: color }}>
                {img ? <img src={img} alt="" /> : null}
              </span>
              <span className="unit-name">{b.label ?? 'Piece'}</span>
              <span className="muted small">{b.remaining === null ? '∞' : b.remaining}</span>
            </button>
          );
        })}
    </>
  );
}
