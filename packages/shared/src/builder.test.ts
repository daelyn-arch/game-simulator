import { describe, expect, it } from 'vitest';
import { buildBox, EXAMPLES, parseTable, sheetForFilename, SHEETS } from './builder';
import { buildState } from './manifest';

describe('parseTable', () => {
  it('reads CSV with quotes and tab-separated paste', () => {
    expect(parseTable('a,b\n"x, y","say ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
    expect(parseTable('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseTable('"multi\nline",z')).toEqual([['multi\nline', 'z']]);
  });
});

describe('buildBox', () => {
  it('builds the example sheets into a valid 6-seat table', () => {
    const r = buildBox('Example', EXAMPLES);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const m = r.box.manifest;
    expect(m.seats).toHaveLength(6);
    const state = buildState(m, (() => { let n = 0; return () => `i${++n}`; })(), Math.random);
    const objs = Object.values(state.objects);
    // 5 player pieces x 6 seats on player boards + 1 shared bag on the map
    const bags = objs.filter((o) => o.kind === 'bag');
    expect(bags).toHaveLength(31);
    expect(bags.filter((o) => o.board)).toHaveLength(30);
    const zones = objs.filter((o) => o.kind === 'zone');
    expect(zones).toHaveLength(6);
    expect(new Set(zones.map((z) => z.board))).toEqual(new Set(m.seats.map((s) => s.id)));
    // Only the map, decks, role cards, shared supply and dice are on the main table.
    expect(objs.filter((o) => !o.board && o.kind === 'counter')).toHaveLength(1);
    expect(objs.filter((o) => o.kind === 'tile')).toHaveLength(19);
    // Orders are role cards: 6 face-up cards that remember where they came from.
    const roles = objs.filter((o) => o.kind === 'card') as { faceUp: boolean; origin?: unknown }[];
    expect(roles).toHaveLength(6);
    expect(roles.every((c) => c.faceUp && c.origin)).toBe(true);
    expect(objs.filter((o) => o.kind === 'deck')).toHaveLength(2);
    expect(objs.filter((o) => o.kind === 'die')).toHaveLength(10);
    expect(m.seats.every((s) => s.home)).toBe(true);
    // Every generated image referenced exists.
    for (const t of Object.values(m.templates)) if ('image' in t && t.image) expect(r.box.files[t.image]).toBeDefined();
  });

  it('uses 6 default seats and spirals tiles when there is no map', () => {
    const r = buildBox('x', { tiles: 'id,name\na,A\nb,B\nc,C' });
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.box.manifest.seats).toHaveLength(6);
    expect(r.box.manifest.setup.filter((s) => s.type === 'piece')).toHaveLength(3);
  });

  it('reports readable errors with row numbers', () => {
    const r = buildBox('x', {
      tiles: 'id,name,colour\na,A,#fff',
      map: 'tile,q,r\nnope,0,0\na,x,0',
      pieces: 'id,name\nfoo,Foo\nfoo,Again',
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const all = r.errors.join('\n');
    expect(all).toMatch(/Tiles: unknown column "colour"/);
    expect(all).toMatch(/Map row 2: unknown tile "nope"/);
    expect(all).toMatch(/Map row 3: "q" should be a number/);
    expect(all).toMatch(/Pieces row 3: duplicate piece id "foo"/);
  });

  it('recognises sheet names from exported file names', () => {
    expect(sheetForFilename('My Game - pieces.csv')).toBe('pieces');
    expect(sheetForFilename('My Game - Deck options.csv')).toBe('deck_options');
    expect(sheetForFilename('decks.csv')).toBe('decks');
    expect(sheetForFilename('My Game - Cards.csv')).toBe('decks');
    expect(sheetForFilename('notes.csv')).toBeNull();
    expect(SHEETS).toHaveLength(8);
  });
});
