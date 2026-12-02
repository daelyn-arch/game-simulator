import type { TableView } from '@tabletop/shared';
import { menuFor, type MenuItem } from './commands';

/**
 * Quick actions for the current selection. Essential on touch screens, where
 * there is no right-click or keyboard; handy on desktop too.
 */
export function ActionBar({
  view,
  selection,
  onPreview,
  onMore,
}: {
  view: TableView;
  selection: string[];
  onPreview: (id: string) => void;
  onMore: (items: MenuItem[], x: number, y: number) => void;
}) {
  const ids = selection.filter((id) => view.objects[id]);
  if (ids.length === 0) return null;
  const items = menuFor(ids, view, onPreview);
  const quick = items.filter((i) => !i.danger && !i.label.startsWith('Owner:')).slice(0, 4);
  return (
    <div className="action-bar" data-testid="action-bar">
      {quick.map((it, i) => (
        <button key={i} onClick={it.run}>
          {it.label.replace(/…$/, '')}
        </button>
      ))}
      <button
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onMore(items, r.left, r.top - 8);
        }}
      >
        More…
      </button>
    </div>
  );
}
