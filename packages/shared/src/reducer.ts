import type { Action } from './actions';
import { hexToPixel, snapToGrid } from './geometry';
import type {
  BagObj,
  CardObj,
  DeckObj,
  TableObject,
  TableState,
} from './types';

export interface ActionContext {
  /** Seat of the acting player; null for spectators. */
  seat: string | null;
  actorName: string;
  /** Seats currently occupied by a player (used by deal). */
  activeSeats: string[];
  rng: () => number;
  newId: () => string;
  seq: number;
  now: number;
}

export type ApplyResult =
  | { ok: true; state: TableState; log: string | null }
  | { ok: false; error: string };

const MAX_LOG = 200;

class ActionError extends Error {}

function fail(msg: string): never {
  throw new ActionError(msg);
}

function obj(state: TableState, id: string): TableObject {
  const o = state.objects[id];
  if (!o) fail(`No such object: ${id}`);
  return o;
}

function ofKind<K extends TableObject['kind']>(
  state: TableState,
  id: string,
  kind: K,
): Extract<TableObject, { kind: K }> {
  const o = obj(state, id);
  if (o.kind !== kind) fail(`Object ${id} is not a ${kind}`);
  return o as Extract<TableObject, { kind: K }>;
}

function requireSeat(ctx: ActionContext): string {
  if (!ctx.seat) fail('Take a seat first');
  return ctx.seat;
}

function hand(state: TableState, seat: string): string[] {
  return (state.hands[seat] ??= []);
}

export function describe(state: TableState, o: TableObject): string {
  if (o.label) return o.label;
  switch (o.kind) {
    case 'card': {
      const def = state.cards[o.cardId];
      return o.faceUp && def?.name ? def.name : 'a card';
    }
    case 'deck':
      return o.name;
    case 'die':
      return `d${o.faces}`;
    default:
      return o.kind;
  }
}

function names(state: TableState, ids: string[]): string {
  const ns = ids.map((id) => (state.objects[id] ? describe(state, state.objects[id]) : id));
  if (ns.length <= 3) return ns.join(', ');
  return `${ns.slice(0, 3).join(', ')} and ${ns.length - 3} more`;
}

function shuffleInPlace<T>(arr: T[], rng: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function bringToTop(state: TableState, o: TableObject): void {
  o.z = state.nextZ++;
}

function placeCard(
  state: TableState,
  ctx: ActionContext,
  cardId: string,
  x: number,
  y: number,
  faceUp: boolean,
  size: { w: number; h: number },
): CardObj {
  const def = state.cards[cardId];
  const card: CardObj = {
    id: ctx.newId(),
    kind: 'card',
    cardId,
    faceUp,
    back: def?.back ?? '',
    w: size.w,
    h: size.h,
    x,
    y,
    rotation: 0,
    z: state.nextZ++,
    locked: false,
  };
  state.objects[card.id] = card;
  return card;
}

/** Default card size used for cards played from hand with no other reference. */
function cardSizeFor(state: TableState, cardId: string): { w: number; h: number } {
  for (const o of Object.values(state.objects)) {
    if (o.kind === 'deck' && o.back === state.cards[cardId]?.back) return { w: o.w, h: o.h };
  }
  return { w: 100, h: 140 };
}

/** Give cards fresh ids so nobody can track a card through a shuffle. */
function rekey(state: TableState, ctx: ActionContext, ids: string[]): string[] {
  return ids.map((old) => {
    const fresh = ctx.newId();
    state.cards[fresh] = state.cards[old];
    delete state.cards[old];
    return fresh;
  });
}

function insertIntoDeck(deck: DeckObj, cardIds: string[], position: 'top' | 'bottom'): void {
  if (position === 'top') deck.cards.unshift(...cardIds);
  else deck.cards.push(...cardIds);
}

function run(state: TableState, a: Action, ctx: ActionContext): string | null {
  const who = ctx.actorName;
  switch (a.type) {
    case 'move': {
      if (a.moves.length === 0) return null;
      for (const m of a.moves) {
        const o = obj(state, m.id);
        if (o.locked) fail(`${describe(state, o)} is locked`);
        let { x, y } = m;
        if (o.kind === 'tile' && o.snap && state.grid) ({ x, y } = snapToGrid(state.grid, x, y));
        if (!Number.isFinite(x) || !Number.isFinite(y)) fail('Bad position');
        o.x = x;
        o.y = y;
        bringToTop(state, o);
      }
      return `${who} moved ${names(state, a.moves.map((m) => m.id))}`;
    }
    case 'rotate': {
      for (const id of a.ids) {
        const o = obj(state, id);
        if (o.locked) fail(`${describe(state, o)} is locked`);
        o.rotation = (((o.rotation + a.delta) % 360) + 360) % 360;
      }
      return `${who} rotated ${names(state, a.ids)}`;
    }
    case 'flip': {
      for (const id of a.ids) {
        const o = obj(state, id);
        if (o.kind === 'card') o.faceUp = !o.faceUp;
        else if (o.kind === 'deck') {
          o.faceUp = !o.faceUp;
          o.cards.reverse();
        } else fail(`Cannot flip ${describe(state, o)}`);
      }
      return `${who} flipped ${names(state, a.ids)}`;
    }
    case 'lock': {
      for (const id of a.ids) obj(state, id).locked = a.locked;
      return `${who} ${a.locked ? 'locked' : 'unlocked'} ${names(state, a.ids)}`;
    }
    case 'draw': {
      const deck = ofKind(state, a.deckId, 'deck');
      const n = Math.max(0, Math.floor(a.n));
      if (n === 0) return null;
      if (deck.cards.length === 0) fail(`${deck.name} is empty`);
      const drawn = deck.cards.splice(0, n);
      if (a.to === 'hand') {
        const seat = requireSeat(ctx);
        hand(state, seat).push(...drawn);
        return `${who} drew ${drawn.length} from ${deck.name}`;
      }
      const bx = a.x ?? deck.x + deck.w + 20;
      const by = a.y ?? deck.y;
      drawn.forEach((cid, i) =>
        placeCard(state, ctx, cid, bx + i * 24, by, deck.faceUp, { w: deck.w, h: deck.h }),
      );
      return `${who} dealt ${drawn.length} from ${deck.name} to the table`;
    }
    case 'deal': {
      const deck = ofKind(state, a.deckId, 'deck');
      const seats = ctx.activeSeats.length ? ctx.activeSeats : state.seats.map((s) => s.id);
      if (seats.length === 0) fail('Nobody is seated');
      const n = Math.max(0, Math.floor(a.n));
      for (let i = 0; i < n; i++) {
        for (const s of seats) {
          const c = deck.cards.shift();
          if (c === undefined) break;
          hand(state, s).push(c);
        }
      }
      return `${who} dealt ${n} from ${deck.name} to each player`;
    }
    case 'shuffle': {
      const deck = ofKind(state, a.deckId, 'deck');
      shuffleInPlace(deck.cards, ctx.rng);
      deck.cards = rekey(state, ctx, deck.cards);
      return `${who} shuffled ${deck.name}`;
    }
    case 'roll': {
      const results: string[] = [];
      for (const id of a.ids) {
        const d = ofKind(state, id, 'die');
        d.value = 1 + Math.floor(ctx.rng() * d.faces);
        d.rotation = Math.floor(ctx.rng() * 40) - 20;
        results.push(String(d.value));
      }
      return `${who} rolled ${a.ids.length}d: ${results.join(', ')}`;
    }
    case 'setDie': {
      const d = ofKind(state, a.id, 'die');
      const v = Math.floor(a.value);
      if (v < 1 || v > d.faces) fail('Value out of range');
      d.value = v;
      return `${who} set ${describe(state, d)} to ${v}`;
    }
    case 'toHand': {
      const seat = requireSeat(ctx);
      for (const id of a.ids) {
        const c = ofKind(state, id, 'card');
        if (c.locked) fail('That card is locked');
        hand(state, seat).push(c.cardId);
        delete state.objects[id];
      }
      return `${who} took ${a.ids.length} card${a.ids.length === 1 ? '' : 's'} into hand`;
    }
    case 'fromHand': {
      const seat = requireSeat(ctx);
      const h = hand(state, seat);
      const idx = h.indexOf(a.cardId);
      if (idx < 0) fail('That card is not in your hand');
      h.splice(idx, 1);
      placeCard(state, ctx, a.cardId, a.x, a.y, a.faceUp, cardSizeFor(state, a.cardId));
      const def = state.cards[a.cardId];
      return a.faceUp
        ? `${who} played ${def?.name ?? 'a card'}`
        : `${who} played a card face down`;
    }
    case 'toDeck': {
      const deck = ofKind(state, a.deckId, 'deck');
      const ids: string[] = [];
      for (const id of a.ids) {
        const c = ofKind(state, id, 'card');
        ids.push(c.cardId);
        delete state.objects[id];
      }
      insertIntoDeck(deck, ids, a.position);
      return `${who} put ${ids.length} card${ids.length === 1 ? '' : 's'} on the ${a.position} of ${deck.name}`;
    }
    case 'handToDeck': {
      const seat = requireSeat(ctx);
      const deck = ofKind(state, a.deckId, 'deck');
      const h = hand(state, seat);
      const idx = h.indexOf(a.cardId);
      if (idx < 0) fail('That card is not in your hand');
      h.splice(idx, 1);
      insertIntoDeck(deck, [a.cardId], a.position);
      return `${who} put a card from hand on the ${a.position} of ${deck.name}`;
    }
    case 'makeDeck': {
      const cards = a.ids.map((id) => ofKind(state, id, 'card'));
      if (cards.length === 0) fail('No cards selected');
      const first = cards[0];
      const deck: DeckObj = {
        id: ctx.newId(),
        kind: 'deck',
        name: 'Pile',
        cards: cards.map((c) => c.cardId),
        back: first.back,
        faceUp: first.faceUp,
        w: first.w,
        h: first.h,
        x: first.x,
        y: first.y,
        rotation: 0,
        z: state.nextZ++,
        locked: false,
      };
      for (const c of cards) delete state.objects[c.id];
      state.objects[deck.id] = deck;
      return `${who} gathered ${cards.length} cards into a pile`;
    }
    case 'spawnFromBag': {
      const bag = ofKind(state, a.bagId, 'bag');
      if (bag.remaining !== null && bag.remaining <= 0) fail(`${describe(state, bag)} is empty`);
      const tpl = state.templates[bag.template];
      if (!tpl) fail(`Unknown template ${bag.template}`);
      const o = instantiate(tpl, ctx.newId(), a.x, a.y, state.nextZ++);
      if (bag.owner) o.owner = bag.owner;
      o.template = bag.template;
      if (a.board) {
        if (!state.seats.some((s) => s.id === a.board)) fail('Unknown board');
        o.board = a.board;
      }
      state.objects[o.id] = o;
      if (bag.remaining !== null) bag.remaining--;
      return `${who} took ${describe(state, o)} from ${describe(state, bag)}`;
    }
    case 'claimCard': {
      const seat = requireSeat(ctx);
      const c = ofKind(state, a.id, 'card');
      if (c.board) fail('Only cards on the map can be taken');
      if (!c.origin) c.origin = { x: c.x, y: c.y };
      const taken = Object.values(state.objects).filter(
        (o) => o.kind === 'card' && o.owner === seat && o.origin && o.id !== c.id && !o.board,
      ).length;
      const slot = roleSlot(state, seat, taken, c.h);
      c.x = slot.x;
      c.y = slot.y;
      c.rotation = 0;
      c.owner = seat;
      c.faceUp = true;
      bringToTop(state, c);
      return `${who} took ${describe(state, c)}`;
    }
    case 'returnCard': {
      const c = ofKind(state, a.id, 'card');
      if (!c.origin) fail('This card has nowhere to return to');
      c.x = c.origin.x;
      c.y = c.origin.y;
      c.rotation = 0;
      c.faceUp = true;
      delete c.owner;
      bringToTop(state, c);
      return `${who} returned ${describe(state, c)}`;
    }
    case 'toBag': {
      const bag = ofKind(state, a.bagId, 'bag');
      for (const id of a.ids) {
        const o = obj(state, id);
        if (o.kind === 'card' || o.kind === 'deck' || o.kind === 'bag')
          fail(`${describe(state, o)} cannot go in a bag`);
        delete state.objects[id];
        if (bag.remaining !== null) bag.remaining++;
      }
      return `${who} returned ${a.ids.length} piece${a.ids.length === 1 ? '' : 's'} to ${describe(state, bag)}`;
    }
    case 'delete': {
      const label = names(state, a.ids);
      for (const id of a.ids) {
        const o = obj(state, id);
        if (o.locked) fail(`${describe(state, o)} is locked`);
        if (o.kind === 'card') delete state.cards[o.cardId];
        if (o.kind === 'deck') for (const c of o.cards) delete state.cards[c];
        delete state.objects[id];
      }
      return `${who} removed ${label}`;
    }
    case 'counterSet': {
      const c = ofKind(state, a.id, 'counter');
      if (!Number.isFinite(a.value)) fail('Bad value');
      const before = c.value;
      c.value = Math.trunc(a.value);
      return `${who} changed ${describe(state, c)} ${before} → ${c.value}`;
    }
    case 'tokenCount': {
      const t = ofKind(state, a.id, 'token');
      t.count = Math.max(1, Math.min(999, Math.floor(a.count)));
      return `${who} set ${describe(state, t)} stack to ${t.count}`;
    }
    case 'setOwner': {
      if (a.owner && !state.seats.some((s) => s.id === a.owner)) fail('Unknown seat');
      for (const id of a.ids) {
        const o = obj(state, id);
        if (a.owner) o.owner = a.owner;
        else delete o.owner;
      }
      return `${who} changed owner of ${names(state, a.ids)}`;
    }
    default: {
      const never: never = a;
      fail(`Unknown action ${(never as { type: string }).type}`);
    }
  }
}

/**
 * Where a seat's n-th claimed role card goes: just outside its home system,
 * on the side facing away from the map centre.
 */
export function roleSlot(state: TableState, seatId: string, index: number, cardH = 98): { x: number; y: number } {
  const seatIdx = Math.max(0, state.seats.findIndex((s) => s.id === seatId));
  const seat = state.seats[seatIdx];
  const size = state.grid?.size ?? 70;
  let hx: number;
  let hy: number;
  if (seat?.home && state.grid) ({ x: hx, y: hy } = hexToPixel(state.grid, seat.home));
  else {
    // No home system given: spread seats evenly around the map.
    const angle = -Math.PI / 2 + (seatIdx / Math.max(1, state.seats.length)) * Math.PI * 2;
    hx = Math.cos(angle) * size * 5;
    hy = Math.sin(angle) * size * 5;
  }
  const ox = state.grid?.originX ?? 0;
  const oy = state.grid?.originY ?? 0;
  let dx = hx - ox;
  let dy = hy - oy;
  const len = Math.hypot(dx, dy);
  if (len < 1) [dx, dy] = [0, -1];
  else [dx, dy] = [dx / len, dy / len];
  const dist = size + cardH * 0.6;
  // Additional cards fan out sideways.
  const side = (index % 2 === 0 ? 1 : -1) * Math.ceil(index / 2) * (cardH * 0.55);
  return { x: Math.round(hx + dx * dist - dy * side), y: Math.round(hy + dy * dist + dx * side) };
}

export function instantiate(
  tpl: TableState['templates'][string],
  id: string,
  x: number,
  y: number,
  z: number,
): TableObject {
  const base = { id, x, y, z, rotation: 0, locked: false };
  switch (tpl.kind) {
    case 'token':
      return { shape: 'circle', size: 40, count: 1, ...tpl, ...base, kind: 'token' };
    case 'tile':
      return { shape: 'hex', size: 100, snap: true, ...tpl, ...base, kind: 'tile' };
    case 'die':
      return { faces: 6, value: 1, size: 40, ...tpl, ...base, kind: 'die' };
    case 'counter':
      return { value: 0, ...tpl, ...base, kind: 'counter' };
  }
}

/**
 * Apply an action to a state. The input state is never mutated; a new state is
 * returned on success.
 */
export function applyAction(state: TableState, action: Action, ctx: ActionContext): ApplyResult {
  // Spectators may look but not touch.
  if (!ctx.seat) return { ok: false, error: 'Spectators cannot change the table — take a seat first' };
  const next = structuredClone(state);
  try {
    const log = run(next, action, ctx);
    if (log) {
      next.log.push({ seq: ctx.seq, time: ctx.now, text: log });
      if (next.log.length > MAX_LOG) next.log.splice(0, next.log.length - MAX_LOG);
    }
    return { ok: true, state: next, log };
  } catch (e) {
    if (e instanceof ActionError) return { ok: false, error: e.message };
    throw e;
  }
}

export function emptyState(): TableState {
  return {
    boxName: null,
    grid: null,
    seats: [],
    objects: {},
    cards: {},
    templates: {},
    hands: {},
    nextZ: 1,
    log: [],
  };
}

export type { BagObj };
