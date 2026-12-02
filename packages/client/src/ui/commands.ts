import type { Action, ObjectView, TableView } from '@tabletop/shared';
import { client } from '../net/store';

export interface MenuItem {
  label: string;
  hint?: string;
  run: () => void;
  danger?: boolean;
}

function ask(label: string, def: number): number | null {
  const v = window.prompt(label, String(def));
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const act = (a: Action) => client.act(a);

/** Rotation step: 60° for hex tiles, 90° otherwise. */
export function rotationStep(view: TableView, ids: string[]): number {
  return ids.every((id) => view.objects[id]?.kind === 'tile') && view.grid ? 60 : 90;
}

export function menuFor(ids: string[], view: TableView, onPreview: (id: string) => void): MenuItem[] {
  const objs = ids.map((id) => view.objects[id]).filter(Boolean) as ObjectView[];
  if (objs.length === 0) return [];
  const kinds = new Set(objs.map((o) => o.kind));
  const only = kinds.size === 1 ? objs[0].kind : null;
  const single = objs.length === 1 ? objs[0] : null;
  const items: MenuItem[] = [];
  const anyLocked = objs.some((o) => o.locked);
  const step = rotationStep(view, ids);

  if (single?.kind === 'deck') {
    const d = single;
    items.push(
      { label: 'Draw 1 to hand', hint: 'D / double-click', run: () => act({ type: 'draw', deckId: d.id, n: 1, to: 'hand' }) },
      {
        label: 'Draw N to hand…',
        run: () => {
          const n = ask('How many cards?', 2);
          if (n) act({ type: 'draw', deckId: d.id, n, to: 'hand' });
        },
      },
      { label: 'Deal 1 to the table', run: () => act({ type: 'draw', deckId: d.id, n: 1, to: 'table' }) },
      {
        label: 'Deal N to each player…',
        run: () => {
          const n = ask('Cards per player?', 1);
          if (n) act({ type: 'deal', deckId: d.id, n });
        },
      },
      { label: 'Shuffle', hint: 'S', run: () => act({ type: 'shuffle', deckId: d.id }) },
      {
        label: 'Peek at top N (private)…',
        run: () => {
          const n = ask('Look at how many?', 1);
          if (n) client.send({ t: 'peek', deckId: d.id, n });
        },
      },
      { label: d.faceUp ? 'Turn face down' : 'Turn face up', hint: 'F', run: () => act({ type: 'flip', ids: [d.id] }) },
    );
  }
  if (single?.kind === 'card' && single.origin && !single.board) {
    const mySeat = client.me?.seat;
    if (single.owner !== mySeat) items.push({ label: 'Take (place by my home system)', run: () => act({ type: 'claimCard', id: single.id }) });
    if (single.owner) items.push({ label: 'Return to the row', run: () => act({ type: 'returnCard', id: single.id }) });
  }
  if (only === 'card') {
    items.push(
      { label: 'Flip', hint: 'F', run: () => act({ type: 'flip', ids }) },
      { label: 'Take into hand', hint: 'H', run: () => act({ type: 'toHand', ids }) },
    );
    if (objs.length > 1) items.push({ label: 'Gather into a pile', hint: 'G', run: () => act({ type: 'makeDeck', ids }) });
    const decks = Object.values(view.objects).filter((o) => o.kind === 'deck');
    for (const d of decks.slice(0, 6)) {
      items.push({ label: `Put on bottom of ${d.name}`, run: () => act({ type: 'toDeck', ids, deckId: d.id, position: 'bottom' }) });
    }
  }
  if (kinds.has('die')) {
    const dice = objs.filter((o) => o.kind === 'die').map((o) => o.id);
    items.push({ label: dice.length > 1 ? `Roll ${dice.length} dice` : 'Roll', hint: 'R', run: () => act({ type: 'roll', ids: dice }) });
    if (single?.kind === 'die') {
      const d = single;
      items.push({
        label: 'Set value…',
        run: () => {
          const v = ask(`Value (1–${d.faces})`, d.value);
          if (v) act({ type: 'setDie', id: d.id, value: v });
        },
      });
    }
  }
  if (single?.kind === 'counter') {
    const c = single;
    items.push(
      { label: '+1', run: () => act({ type: 'counterSet', id: c.id, value: c.value + 1 }) },
      { label: '−1', run: () => act({ type: 'counterSet', id: c.id, value: c.value - 1 }) },
      {
        label: 'Set value…',
        run: () => {
          const v = ask('New value', c.value);
          if (v !== null) act({ type: 'counterSet', id: c.id, value: v });
        },
      },
    );
  }
  if (single?.kind === 'token') {
    const t = single;
    items.push({
      label: 'Set stack size…',
      run: () => {
        const v = ask('How many in this stack?', t.count);
        if (v) act({ type: 'tokenCount', id: t.id, count: v });
      },
    });
  }
  if (single?.kind === 'bag') {
    const b = single;
    items.push({ label: 'Take one', hint: 'drag / double-click', run: () => act({ type: 'spawnFromBag', bagId: b.id, x: b.x + b.size, y: b.y }) });
  }
  if (!kinds.has('bag') && !kinds.has('zone')) {
    items.push(
      { label: `Rotate left ${step}°`, hint: 'Q', run: () => act({ type: 'rotate', ids, delta: -step }) },
      { label: `Rotate right ${step}°`, hint: 'E', run: () => act({ type: 'rotate', ids, delta: step }) },
    );
  }
  if (single && (single.kind === 'card' || single.kind === 'tile' || (single.kind === 'deck' && single.faceUp)))
    items.push({ label: 'Preview', hint: 'hold Z', run: () => onPreview(single.id) });
  if (view.seats.length && (only === 'token' || only === 'die' || only === 'counter' || only === 'card' || only === 'tile')) {
    for (const s of view.seats) {
      if (objs.every((o) => o.owner === s.id)) continue;
      items.push({ label: `Owner: ${s.name}`, run: () => act({ type: 'setOwner', ids, owner: s.id }) });
    }
    if (objs.some((o) => o.owner)) items.push({ label: 'Owner: nobody', run: () => act({ type: 'setOwner', ids, owner: null }) });
  }
  items.push({ label: anyLocked ? 'Unlock' : 'Lock in place', hint: 'L', run: () => act({ type: 'lock', ids, locked: !anyLocked }) });
  if (!anyLocked) items.push({ label: 'Delete', hint: 'Del', danger: true, run: () => act({ type: 'delete', ids }) });
  return items;
}

/** Keyboard shortcut handling. Returns true if the key was used. */
export function hotkey(
  e: KeyboardEvent,
  targets: string[],
  view: TableView,
  extra: { ping: () => void; fit: () => void; clear: () => void },
): boolean {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') {
    client.send({ t: 'undo' });
    return true;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (k === 'p') return extra.ping(), true;
  if (k === '0') return extra.fit(), true;
  if (k === 'escape') return extra.clear(), true;
  const objs = targets.map((id) => view.objects[id]).filter(Boolean) as ObjectView[];
  if (objs.length === 0) return false;
  const ids = objs.map((o) => o.id);
  const of = (kind: ObjectView['kind']) => objs.filter((o) => o.kind === kind).map((o) => o.id);
  switch (k) {
    case 'f': {
      const f = objs.filter((o) => o.kind === 'card' || o.kind === 'deck').map((o) => o.id);
      if (f.length) act({ type: 'flip', ids: f });
      return true;
    }
    case 'q':
    case 'e':
      act({ type: 'rotate', ids: ids.filter((id) => !view.objects[id].locked), delta: (k === 'q' ? -1 : 1) * rotationStep(view, ids) });
      return true;
    case 'r':
      if (of('die').length) act({ type: 'roll', ids: of('die') });
      return true;
    case 's':
      for (const d of of('deck')) act({ type: 'shuffle', deckId: d });
      return true;
    case 'd':
      for (const d of of('deck')) act({ type: 'draw', deckId: d, n: 1, to: 'hand' });
      return true;
    case 'h':
      if (of('card').length) act({ type: 'toHand', ids: of('card') });
      return true;
    case 'g':
      if (of('card').length > 1) act({ type: 'makeDeck', ids: of('card') });
      return true;
    case 'l':
      act({ type: 'lock', ids, locked: !objs.some((o) => o.locked) });
      return true;
    case 'delete':
    case 'backspace': {
      const del = objs.filter((o) => !o.locked && o.kind !== 'bag').map((o) => o.id);
      if (del.length) act({ type: 'delete', ids: del });
      return true;
    }
  }
  return false;
}
