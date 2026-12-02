import { useCallback, useEffect, useRef, useState } from 'react';
import { TableRenderer } from '../table/renderer';
import { client, useClient } from '../net/store';
import { hotkey, menuFor, type MenuItem } from './commands';
import { HandTray } from './HandTray';
import { SidePanel } from './SidePanel';
import { ContextMenu } from './ContextMenu';
import { Tooltip } from './Tooltip';
import { Minimap } from './Minimap';
import { PeekModal, PreviewModal } from './Modals';
import { ActionBar } from './ActionBar';

export function Game() {
  const view = useClient((s) => s.view)!;
  const hostRef = useRef<HTMLDivElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<TableRenderer | null>(null);
  const [renderer, setRenderer] = useState<TableRenderer | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [cameraTick, setCameraTick] = useState(0);
  const [selection, setSelection] = useState<string[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const boxName = view.boxName;

  // Create the canvas renderer once.
  useEffect(() => {
    const r = new TableRenderer({
      act: (a) => client.act(a),
      onSelect: setSelection,
      onContextMenu: (ids, x, y) => {
        const v = client.state.view;
        if (!v) return;
        setHover(null);
        setMenu({ x, y, items: menuFor(ids, v, setPreview) });
      },
      onHover: (id, x, y) => setHover(id ? { id, x, y } : null),
      onCamera: () => setCameraTick((t) => t + 1),
      isOverHand: (x, y) => {
        const rect = handRef.current?.getBoundingClientRect();
        return !!rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
      },
      assetUrl: (p) => client.assetUrl(p),
      seatColor: (s) => client.seatColor(s),
      canAct: () => !!client.me?.seat,
    });
    rendererRef.current = r;
    r.init(hostRef.current!).then(() => setRenderer(r));
    const offPing = client.onPing((p) => r.ping(p.x, p.y, p.color));
    (window as unknown as { __tabletop: Record<string, unknown> }).__tabletop.renderer = r;
    return () => {
      offPing();
      r.destroy();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.update(view);
  }, [view, renderer]);

  // Refit the camera when a new box is loaded.
  useEffect(() => {
    rendererRef.current?.refitOnNextUpdate();
    if (rendererRef.current && client.state.view) rendererRef.current.update(client.state.view);
  }, [boxName]);

  const targets = useCallback(() => {
    const r = rendererRef.current;
    if (!r) return [];
    const h = r.hovered;
    if (h && !r.selection.has(h)) return [h];
    return [...r.selection];
  }, []);

  // Keyboard shortcuts.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select')) return;
      const r = rendererRef.current;
      const v = client.state.view;
      if (!r || !v) return;
      if (e.key.toLowerCase() === 'z' && !e.ctrlKey && !e.metaKey) {
        const t = targets()[0];
        if (t) setPreview(t);
        return;
      }
      const used = hotkey(e, targets(), v, {
        ping: () => {
          const p = r.pointerWorld;
          client.send({ t: 'ping', x: p.x, y: p.y });
        },
        fit: () => r.fit(),
        clear: () => {
          r.setSelection([]);
          setMenu(null);
          setPreview(null);
        },
      });
      if (used) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'z') setPreview(null);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [targets]);

  return (
    <div className="game">
      <div className="table-wrap">
        <div
          ref={hostRef}
          className="table-host"
          data-testid="table"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('application/x-tabletop-card')) e.preventDefault();
          }}
          onDrop={(e) => {
            const cardId = e.dataTransfer.getData('application/x-tabletop-card');
            const r = rendererRef.current;
            if (!cardId || !r) return;
            e.preventDefault();
            const deck = r.deckAt(e.clientX, e.clientY);
            if (deck) client.act({ type: 'handToDeck', cardId, deckId: deck, position: 'top' });
            else {
              const p = r.clientToWorld(e.clientX, e.clientY);
              client.act({ type: 'fromHand', cardId, x: Math.round(p.x), y: Math.round(p.y), faceUp: !e.altKey });
            }
          }}
        />
        {renderer ? <Minimap renderer={renderer} view={view} tick={cameraTick} /> : null}
        <div className="zoom-controls">
          <button title="Zoom in" onClick={() => rendererRef.current?.zoomBy(1.25)}>+</button>
          <button title="Zoom out" onClick={() => rendererRef.current?.zoomBy(0.8)}>−</button>
          <button title="Fit everything (0)" onClick={() => rendererRef.current?.fit()}>⤢</button>
        </div>
        <button className="menu-toggle" aria-label="Open panel" onClick={() => setPanelOpen(true)}>
          ☰
        </button>
        {selection.length > 1 ? <div className="selection-pill">{selection.length} selected</div> : null}
        {!menu ? (
          <ActionBar
            view={view}
            selection={selection}
            onPreview={setPreview}
            onMore={(items, x, y) => setMenu({ x, y, items })}
          />
        ) : null}
        {Object.keys(view.objects).length === 0 ? (
          <div className="empty-table">
            <p>The table is empty.</p>
            <p className="muted">
              {client.me?.host ? 'Load the demo box or import your own from the panel on the right.' : 'Waiting for the host to load a game box.'}
            </p>
          </div>
        ) : null}
        <HandTray
          ref={handRef}
          view={view}
          onPreviewCard={(id) => setPreview(`hand:${id}`)}
          viewCenter={() => {
            const r = rendererRef.current;
            if (!r) return { x: 0, y: 0 };
            const p = r.screenToWorld(r.screenSize.w / 2, r.screenSize.h / 2);
            return { x: Math.round(p.x), y: Math.round(p.y) };
          }}
        />
      </div>
      <SidePanel view={view} onFit={() => rendererRef.current?.fit()} open={panelOpen} onClose={() => setPanelOpen(false)} />
      {hover && !menu ? <Tooltip view={view} hover={hover} /> : null}
      {menu ? <ContextMenu {...menu} onClose={() => setMenu(null)} /> : null}
      {preview ? <PreviewModal view={view} target={preview} onClose={() => setPreview(null)} /> : null}
      <PeekModal />
    </div>
  );
}
