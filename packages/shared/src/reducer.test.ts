import { describe, expect, it } from 'vitest';
import type { Action } from './actions';
import { applyAction, type ActionContext } from './reducer';
import { buildState, parseManifest } from './manifest';
import { redact } from './redact';
import type { CardObj, DeckObj, DieObj, TableState } from './types';

function ids() {
  let n = 0;
  return () => `id${++n}`;
}

const manifestJson = {
  name: 'Test box',
  seats: [
    { id: 'a', name: 'A', color: '#ff0000' },
    { id: 'b', name: 'B', color: '#0000ff' },
  ],
  grid: { size: 50 },
  templates: {
    hex: { kind: 'tile', shape: 'hex', size: 50 },
    pawn: { kind: 'token', size: 30 },
    d6: { kind: 'die', faces: 6 },
    vp: { kind: 'counter' },
  },
  decks: {
    main: {
      name: 'Main',
      back: 'back.png',
      cards: [
        { name: 'One', text: 'first' },
        { name: 'Two' },
        { name: 'Three', count: 3 },
      ],
    },
  },
  setup: [
    { type: 'piece', template: 'hex', q: 0, r: 0 },
    { type: 'piece', template: 'pawn', x: 10, y: 10, owner: 'a' },
    { type: 'piece', template: 'd6', x: 100, y: 0 },
    { type: 'piece', template: 'vp', x: 200, y: 0 },
    { type: 'deck', deck: 'main', x: 0, y: 300, shuffled: false },
    { type: 'bag', template: 'pawn', x: 400, y: 0, remaining: 2, owner: 'b' },
  ],
};

function setup() {
  const parsed = parseManifest(manifestJson);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const newId = ids();
  let rngState = 1;
  const rng = () => {
    rngState = (rngState * 16807) % 2147483647;
    return rngState / 2147483647;
  };
  const state = buildState(parsed.manifest, newId, rng);
  let seq = 0;
  const ctx = (seat: string | null = 'a'): ActionContext => ({
    seat,
    actorName: seat ?? 'spectator',
    activeSeats: ['a', 'b'],
    rng,
    newId,
    seq: ++seq,
    now: 0,
  });
  return { state, ctx };
}

function find<K extends string>(state: TableState, kind: K) {
  return Object.values(state.objects).filter((o) => o.kind === kind) as Extract<
    TableState['objects'][string],
    { kind: K }
  >[];
}

function apply(state: TableState, action: Action, ctx: ActionContext): TableState {
  const r = applyAction(state, action, ctx);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe('manifest', () => {
  it('builds a table from a manifest', () => {
    const { state } = setup();
    expect(Object.keys(state.objects)).toHaveLength(6);
    const deck = find(state, 'deck')[0] as DeckObj;
    expect(deck.cards).toHaveLength(5);
    expect(state.cards[deck.cards[0]].name).toBe('One');
    expect(state.hands).toEqual({ a: [], b: [] });
  });

  it('rejects bad manifests with readable errors', () => {
    const r = parseManifest({
      ...manifestJson,
      setup: [{ type: 'piece', template: 'nope', x: 0, y: 0 }],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/unknown template "nope"/);
    const r2 = parseManifest({ name: 'x', seats: [] });
    expect(r2.ok).toBe(false);
    const r3 = parseManifest({ ...manifestJson, seats: [{ id: 'a', name: 'A', color: 'red' }] });
    expect(r3.ok).toBe(false);
  });
});

describe('reducer', () => {
  it('does not mutate the input state', () => {
    const { state, ctx } = setup();
    const before = JSON.stringify(state);
    const pawn = find(state, 'token')[0];
    apply(state, { type: 'move', moves: [{ id: pawn.id, x: 5, y: 5 }] }, ctx());
    expect(JSON.stringify(state)).toBe(before);
  });

  it('moves pieces and snaps tiles to the grid', () => {
    const { state, ctx } = setup();
    const tile = find(state, 'tile')[0];
    const s = apply(state, { type: 'move', moves: [{ id: tile.id, x: 90, y: 4 }] }, ctx());
    const moved = s.objects[tile.id];
    // Nearest pointy hex centre to (90,4) with size 50 is q=1,r=0 -> x = 50*sqrt(3).
    expect(moved.x).toBeCloseTo(50 * Math.sqrt(3));
    expect(moved.y).toBeCloseTo(0);
    expect(s.log.at(-1)?.text).toMatch(/moved/);
  });

  it('refuses to move locked pieces and spectator actions', () => {
    const { state, ctx } = setup();
    const pawn = find(state, 'token')[0];
    const locked = apply(state, { type: 'lock', ids: [pawn.id], locked: true }, ctx());
    expect(applyAction(locked, { type: 'move', moves: [{ id: pawn.id, x: 0, y: 0 }] }, ctx()).ok).toBe(false);
    expect(applyAction(state, { type: 'roll', ids: [] }, ctx(null)).ok).toBe(false);
  });

  it('rotates, rolls and sets dice', () => {
    const { state, ctx } = setup();
    const die = find(state, 'die')[0] as DieObj;
    let s = apply(state, { type: 'roll', ids: [die.id] }, ctx());
    const v = (s.objects[die.id] as DieObj).value;
    expect(v).toBeGreaterThanOrEqual(1);
    expect(v).toBeLessThanOrEqual(6);
    s = apply(s, { type: 'setDie', id: die.id, value: 4 }, ctx());
    expect((s.objects[die.id] as DieObj).value).toBe(4);
    expect(applyAction(s, { type: 'setDie', id: die.id, value: 7 }, ctx()).ok).toBe(false);
    const tile = find(s, 'tile')[0];
    s = apply(s, { type: 'rotate', ids: [tile.id], delta: -60 }, ctx());
    expect(s.objects[tile.id].rotation).toBe(300);
    s = apply(s, { type: 'rotate', ids: [tile.id], delta: 120 }, ctx());
    expect(s.objects[tile.id].rotation).toBe(60);
  });

  it('draws to hand, plays from hand and returns to a deck', () => {
    const { state, ctx } = setup();
    const deck = find(state, 'deck')[0] as DeckObj;
    let s = apply(state, { type: 'draw', deckId: deck.id, n: 2, to: 'hand' }, ctx('a'));
    expect(s.hands.a).toHaveLength(2);
    expect((s.objects[deck.id] as DeckObj).cards).toHaveLength(3);

    const cardId = s.hands.a[0];
    s = apply(s, { type: 'fromHand', cardId, x: 1, y: 2, faceUp: true }, ctx('a'));
    expect(s.hands.a).toHaveLength(1);
    const played = find(s, 'card')[0] as CardObj;
    expect(played.cardId).toBe(cardId);
    expect(s.log.at(-1)?.text).toMatch(/played One/);

    // B cannot play A's card.
    expect(applyAction(s, { type: 'fromHand', cardId: s.hands.a[0], x: 0, y: 0, faceUp: true }, ctx('b')).ok).toBe(false);

    s = apply(s, { type: 'toDeck', ids: [played.id], deckId: deck.id, position: 'bottom' }, ctx('a'));
    expect((s.objects[deck.id] as DeckObj).cards.at(-1)).toBe(cardId);
    expect(find(s, 'card')).toHaveLength(0);
  });

  it('deals to each seated player and draws to the table', () => {
    const { state, ctx } = setup();
    const deck = find(state, 'deck')[0] as DeckObj;
    let s = apply(state, { type: 'deal', deckId: deck.id, n: 2 }, ctx());
    expect(s.hands.a).toHaveLength(2);
    expect(s.hands.b).toHaveLength(2);
    s = apply(s, { type: 'draw', deckId: deck.id, n: 1, to: 'table' }, ctx());
    expect(find(s, 'card')).toHaveLength(1);
    expect(applyAction(s, { type: 'draw', deckId: deck.id, n: 1, to: 'table' }, ctx()).ok).toBe(false);
  });

  it('flips cards and decks, gathers cards into a pile', () => {
    const { state, ctx } = setup();
    const deck = find(state, 'deck')[0] as DeckObj;
    let s = apply(state, { type: 'flip', ids: [deck.id] }, ctx());
    const flipped = s.objects[deck.id] as DeckObj;
    expect(flipped.faceUp).toBe(true);
    expect(flipped.cards[0]).toBe(deck.cards.at(-1));
    s = apply(s, { type: 'draw', deckId: deck.id, n: 3, to: 'table' }, ctx());
    const cards = find(s, 'card');
    expect(cards.every((c) => c.faceUp)).toBe(true);
    s = apply(s, { type: 'flip', ids: [cards[0].id] }, ctx());
    expect((s.objects[cards[0].id] as CardObj).faceUp).toBe(false);
    s = apply(s, { type: 'makeDeck', ids: cards.map((c) => c.id) }, ctx());
    expect(find(s, 'card')).toHaveLength(0);
    expect(find(s, 'deck')).toHaveLength(2);
  });

  it('shuffle re-keys cards so they cannot be tracked', () => {
    const { state, ctx } = setup();
    const deck = find(state, 'deck')[0] as DeckObj;
    const s = apply(state, { type: 'shuffle', deckId: deck.id }, ctx());
    const after = (s.objects[deck.id] as DeckObj).cards;
    expect(after).toHaveLength(5);
    for (const id of after) expect(deck.cards).not.toContain(id);
    expect(after.map((id) => s.cards[id].name).sort()).toEqual(
      deck.cards.map((id) => state.cards[id].name).sort(),
    );
    expect(Object.keys(s.cards)).toHaveLength(5);
  });

  it('spawns from and returns to bags with limited supply', () => {
    const { state, ctx } = setup();
    const bag = find(state, 'bag')[0];
    let s = apply(state, { type: 'spawnFromBag', bagId: bag.id, x: 0, y: 0 }, ctx());
    s = apply(s, { type: 'spawnFromBag', bagId: bag.id, x: 0, y: 0 }, ctx());
    expect(applyAction(s, { type: 'spawnFromBag', bagId: bag.id, x: 0, y: 0 }, ctx()).ok).toBe(false);
    const spawned = find(s, 'token').filter((t) => t.owner === 'b');
    expect(spawned).toHaveLength(2);
    s = apply(s, { type: 'toBag', ids: [spawned[0].id], bagId: bag.id }, ctx());
    expect(s.objects[bag.id].kind === 'bag' && (s.objects[bag.id] as { remaining: number }).remaining).toBe(1);
  });

  it('sets counters, stack counts, owners and deletes', () => {
    const { state, ctx } = setup();
    const counter = find(state, 'counter')[0];
    const pawn = find(state, 'token')[0];
    let s = apply(state, { type: 'counterSet', id: counter.id, value: 7 }, ctx());
    expect((s.objects[counter.id] as { value: number }).value).toBe(7);
    s = apply(s, { type: 'tokenCount', id: pawn.id, count: 5 }, ctx());
    expect((s.objects[pawn.id] as { count: number }).count).toBe(5);
    s = apply(s, { type: 'setOwner', ids: [pawn.id], owner: 'b' }, ctx());
    expect(s.objects[pawn.id].owner).toBe('b');
    expect(applyAction(s, { type: 'setOwner', ids: [pawn.id], owner: 'zz' }, ctx()).ok).toBe(false);
    s = apply(s, { type: 'delete', ids: [pawn.id] }, ctx());
    expect(s.objects[pawn.id]).toBeUndefined();
  });
});

describe('player boards and role cards', () => {
  it('spawns pieces onto a board or the map and remembers their template', () => {
    const { state, ctx } = setup();
    const bag = find(state, 'bag')[0];
    let s = apply(state, { type: 'spawnFromBag', bagId: bag.id, x: 5, y: 5, board: 'b' }, ctx());
    const onBoard = find(s, 'token').find((t) => t.board === 'b')!;
    expect(onBoard.template).toBe('pawn');
    s = apply(s, { type: 'spawnFromBag', bagId: bag.id, x: 5, y: 5 }, ctx());
    expect(find(s, 'token').filter((t) => !t.board && t.owner === 'b')).toHaveLength(1);
    expect(applyAction(s, { type: 'spawnFromBag', bagId: bag.id, x: 0, y: 0, board: 'zz' }, ctx()).ok).toBe(false);
  });

  it('claims a role card beside the home system and returns it', () => {
    const { state, ctx } = setup();
    state.seats[0].home = { q: 0, r: -2 };
    let s = apply(state, { type: 'draw', deckId: find(state, 'deck')[0].id, n: 2, to: 'table', x: 0, y: 500 }, ctx());
    const [c1, c2] = find(s, 'card') as CardObj[];
    s = apply(s, { type: 'claimCard', id: c1.id }, ctx('a'));
    s = apply(s, { type: 'claimCard', id: c2.id }, ctx('a'));
    const a1 = s.objects[c1.id] as CardObj;
    const a2 = s.objects[c2.id] as CardObj;
    expect(a1.owner).toBe('a');
    expect(a1.faceUp).toBe(true);
    // Home is above the centre (q=0,r=-2 -> y=-150), so the card goes further up.
    expect(a1.y).toBeLessThan(-150);
    expect(a2.x).not.toBe(a1.x);
    s = apply(s, { type: 'returnCard', id: c1.id }, ctx('b'));
    const back = s.objects[c1.id] as CardObj;
    expect(back.owner).toBeUndefined();
    expect([back.x, back.y]).toEqual([c1.x, c1.y]);
  });
});

describe('redaction', () => {
  it('never leaks deck order, face-down cards or other hands', () => {
    const { state, ctx } = setup();
    const deck = find(state, 'deck')[0] as DeckObj;
    let s = apply(state, { type: 'draw', deckId: deck.id, n: 2, to: 'hand' }, ctx('a'));
    s = apply(s, { type: 'draw', deckId: deck.id, n: 1, to: 'table' }, ctx('a')); // face down
    const handA = s.hands.a;
    const remaining = (s.objects[deck.id] as DeckObj).cards;
    const faceDown = find(s, 'card')[0] as CardObj;

    const viewB = redact(s, 'b');
    const json = JSON.stringify(viewB);
    for (const id of [...handA, ...remaining, faceDown.cardId]) expect(json).not.toContain(id);
    expect(viewB.hand).toEqual([]);
    expect(viewB.handCounts).toEqual({ a: 2, b: 0 });
    expect('cards' in viewB.objects[deck.id]).toBe(false);
    expect((viewB.objects[deck.id] as { count: number }).count).toBe(2);
    expect(Object.keys(viewB.cards)).toHaveLength(0);

    const viewA = redact(s, 'a');
    expect(viewA.hand).toEqual(handA);
    expect(Object.keys(viewA.cards).sort()).toEqual([...handA].sort());

    const spectator = redact(s, null);
    expect(spectator.hand).toEqual([]);
    expect(Object.keys(spectator.cards)).toHaveLength(0);
  });

  it('shows the top of a face-up deck and face-up cards', () => {
    const { state, ctx } = setup();
    const deck = find(state, 'deck')[0] as DeckObj;
    let s = apply(state, { type: 'flip', ids: [deck.id] }, ctx());
    const top = (s.objects[deck.id] as DeckObj).cards[0];
    const v = redact(s, 'b');
    expect((v.objects[deck.id] as { top?: string }).top).toBe(top);
    expect(Object.keys(v.cards)).toEqual([top]);
    s = apply(s, { type: 'draw', deckId: deck.id, n: 1, to: 'table' }, ctx());
    const card = find(s, 'card')[0] as CardObj;
    expect(redact(s, 'b').cards[card.cardId]).toBeDefined();
  });
});
