import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MenuItem } from './commands';

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  // A long-press opens the menu under the finger; ignore the tap that lifting it produces.
  const openedAt = useRef(performance.now());

  // Keep the menu on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)),
      y: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)),
    });
  }, [x, y]);

  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);

  if (items.length === 0) return null;
  return (
    <div ref={ref} className="context-menu" role="menu" style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) => (
        <button
          key={i}
          role="menuitem"
          className={it.danger ? 'danger' : undefined}
          onClick={() => {
            if (performance.now() - openedAt.current < 400) return;
            onClose();
            it.run();
          }}
        >
          <span>{it.label}</span>
          {it.hint ? <kbd>{it.hint}</kbd> : null}
        </button>
      ))}
    </div>
  );
}
