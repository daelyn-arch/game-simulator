import { z } from 'zod';
import { hexToPixel } from './geometry';
import { emptyState, instantiate } from './reducer';
import type { BagObj, CardDef, CardObj, DeckObj, GridSpec, ObjectTemplate, TableState, ZoneObj } from './types';

// ---------- Schema ----------

const color = z.string().regex(/^#[0-9a-fA-F]{3,8}$/, 'colour must be a hex string like #ff8800');
const image = z.string().min(1);
const id = z.string().regex(/^[A-Za-z0-9_.-]+$/, 'ids may contain letters, digits, _ . -');

const common = {
  /** Seat id whose player board this goes on (instead of the map). */
  board: z.string().optional(),
  label: z.string().optional(),
  owner: z.string().optional(),
  rotation: z.number().optional(),
  locked: z.boolean().optional(),
};

const tokenTpl = z.object({
  kind: z.literal('token'),
  shape: z.enum(['circle', 'square']).optional(),
  size: z.number().positive().optional(),
  image: image.optional(),
  color: color.optional(),
  count: z.number().int().positive().optional(),
  ...common,
});
const tileTpl = z.object({
  kind: z.literal('tile'),
  shape: z.enum(['hex', 'square']).optional(),
  size: z.number().positive().optional(),
  image: image.optional(),
  color: color.optional(),
  snap: z.boolean().optional(),
  ...common,
});
const dieTpl = z.object({
  kind: z.literal('die'),
  faces: z.number().int().min(2).max(100).optional(),
  value: z.number().int().optional(),
  size: z.number().positive().optional(),
  color: color.optional(),
  ...common,
});
const counterTpl = z.object({
  kind: z.literal('counter'),
  value: z.number().int().optional(),
  color: color.optional(),
  ...common,
});

export const templateSchema = z.discriminatedUnion('kind', [tokenTpl, tileTpl, dieTpl, counterTpl]);

const cardSchema = z.object({
  name: z.string().optional(),
  text: z.string().optional(),
  front: image.optional(),
  color: color.optional(),
  count: z.number().int().positive().max(200).optional(),
  /** Turn-order number shown in the turn-order strip. */
  order: z.number().optional(),
});

const deckSchema = z.object({
  name: z.string(),
  back: image.optional(),
  w: z.number().positive().optional(),
  h: z.number().positive().optional(),
  cards: z.array(cardSchema).min(1),
});

const pos = {
  x: z.number().optional(),
  y: z.number().optional(),
  /** Hex grid coordinates; used instead of x/y when the box has a grid. */
  q: z.number().int().optional(),
  r: z.number().int().optional(),
};

const setupSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('piece'), template: id, ...pos, ...common, count: z.number().int().positive().optional(), value: z.number().int().optional() }),
  z.object({
    type: z.literal('deck'),
    deck: id,
    ...pos,
    faceUp: z.boolean().optional(),
    shuffled: z.boolean().optional(),
    label: z.string().optional(),
    locked: z.boolean().optional(),
    /** Lay the cards out individually in rows instead of stacking them (e.g. role cards, objectives). */
    spread: z.boolean().optional(),
    /** Cards per row when spread (default 8). */
    perRow: z.number().int().positive().optional(),
    /** Spread cards can be taken: they move beside the taker's home system. */
    roles: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('bag'),
    template: id,
    ...pos,
    ...common,
    remaining: z.number().int().nonnegative().nullable().optional(),
    size: z.number().positive().optional(),
    color: color.optional(),
    image: image.optional(),
  }),
  z.object({
    type: z.literal('zone'),
    ...pos,
    ...common,
    w: z.number().positive(),
    h: z.number().positive(),
    color: color.optional(),
    image: image.optional(),
  }),
]);

export const manifestSchema = z
  .object({
    name: z.string().min(1),
    seats: z
      .array(z.object({ id, name: z.string(), color, home: z.object({ q: z.number().int(), r: z.number().int() }).optional() }))
      .min(1)
      .max(12),
    grid: z
      .object({
        size: z.number().positive(),
        orientation: z.enum(['pointy', 'flat']).default('pointy'),
        originX: z.number().default(0),
        originY: z.number().default(0),
      })
      .optional(),
    templates: z.record(id, templateSchema).default({}),
    decks: z.record(id, deckSchema).default({}),
    setup: z.array(setupSchema).default([]),
  })
  .superRefine((m, ctx) => {
    const seatIds = new Set(m.seats.map((s) => s.id));
    if (seatIds.size !== m.seats.length) ctx.addIssue({ code: 'custom', message: 'duplicate seat ids' });
    m.setup.forEach((s, i) => {
      const path = ['setup', i];
      if ('template' in s && !m.templates[s.template])
        ctx.addIssue({ code: 'custom', path, message: `unknown template "${s.template}"` });
      if (s.type === 'deck' && !m.decks[s.deck])
        ctx.addIssue({ code: 'custom', path, message: `unknown deck "${s.deck}"` });
      if ('owner' in s && s.owner && !seatIds.has(s.owner))
        ctx.addIssue({ code: 'custom', path, message: `unknown owner seat "${s.owner}"` });
      if ('board' in s && s.board && !seatIds.has(s.board))
        ctx.addIssue({ code: 'custom', path, message: `unknown board seat "${s.board}"` });
      const hasXY = s.x !== undefined && s.y !== undefined;
      const hasQR = s.q !== undefined && s.r !== undefined;
      if (!hasXY && !hasQR) ctx.addIssue({ code: 'custom', path, message: 'needs x/y or q/r' });
      if (hasQR && !hasXY && !m.grid)
        ctx.addIssue({ code: 'custom', path, message: 'q/r positions need a grid' });
    });
  });

export type Manifest = z.infer<typeof manifestSchema>;

export function parseManifest(json: unknown): { ok: true; manifest: Manifest } | { ok: false; errors: string[] } {
  const r = manifestSchema.safeParse(json);
  if (r.success) return { ok: true, manifest: r.data };
  return {
    ok: false,
    errors: r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
  };
}

// ---------- Build a table from a manifest ----------

export function buildState(m: Manifest, newId: () => string, rng: () => number): TableState {
  const state = emptyState();
  state.boxName = m.name;
  state.seats = m.seats;
  for (const s of m.seats) state.hands[s.id] = [];
  const grid: GridSpec | null = m.grid ? { type: 'hex', ...m.grid } : null;
  state.grid = grid;
  state.templates = m.templates as Record<string, ObjectTemplate>;

  const where = (s: { x?: number; y?: number; q?: number; r?: number }) => {
    if (s.x !== undefined && s.y !== undefined) return { x: s.x, y: s.y };
    return hexToPixel(grid!, { q: s.q!, r: s.r! });
  };

  for (const s of m.setup) {
    const { x, y } = where(s);
    const z = state.nextZ++;
    switch (s.type) {
      case 'piece': {
        const tpl = m.templates[s.template] as ObjectTemplate;
        const o = instantiate(tpl, newId(), x, y, z);
        if (s.label !== undefined) o.label = s.label;
        if (s.owner !== undefined) o.owner = s.owner;
        if (s.rotation !== undefined) o.rotation = s.rotation;
        if (s.locked !== undefined) o.locked = s.locked;
        if (s.board) o.board = s.board;
        o.template = s.template;
        if (s.count !== undefined && o.kind === 'token') o.count = s.count;
        if (s.value !== undefined && (o.kind === 'counter' || o.kind === 'die')) o.value = s.value;
        state.objects[o.id] = o;
        break;
      }
      case 'deck': {
        const d = m.decks[s.deck];
        const ids: string[] = [];
        for (const c of d.cards) {
          for (let n = 0; n < (c.count ?? 1); n++) {
            const cid = newId();
            const def: CardDef = { back: d.back ?? '' };
            if (c.name !== undefined) def.name = c.name;
            if (c.text !== undefined) def.text = c.text;
            if (c.front !== undefined) def.front = c.front;
            if (c.color !== undefined) def.color = c.color;
            if (c.order !== undefined) def.order = c.order;
            state.cards[cid] = def;
            ids.push(cid);
          }
        }
        if (s.shuffled ?? true) {
          for (let i = ids.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [ids[i], ids[j]] = [ids[j], ids[i]];
          }
        }
        const w = d.w ?? 100;
        const h = d.h ?? 140;
        if (s.spread) {
          const perRow = s.perRow ?? 8;
          ids.forEach((cid, i) => {
            const card: CardObj = {
              id: newId(),
              kind: 'card',
              cardId: cid,
              faceUp: s.faceUp ?? true,
              back: d.back ?? '',
              w,
              h,
              x: x + (i % perRow) * (w + 12),
              y: y + Math.floor(i / perRow) * (h + 12),
              z: state.nextZ++,
              rotation: 0,
              locked: s.locked ?? false,
            };
            if (s.roles) card.origin = { x: card.x, y: card.y };
            state.objects[card.id] = card;
          });
          break;
        }
        const deck: DeckObj = {
          id: newId(),
          kind: 'deck',
          name: s.label ?? d.name,
          cards: ids,
          back: d.back ?? '',
          faceUp: s.faceUp ?? false,
          w,
          h,
          x,
          y,
          z,
          rotation: 0,
          locked: s.locked ?? false,
        };
        state.objects[deck.id] = deck;
        break;
      }
      case 'bag': {
        const bag: BagObj = {
          id: newId(),
          kind: 'bag',
          template: s.template,
          remaining: s.remaining ?? null,
          size: s.size ?? 70,
          x,
          y,
          z,
          rotation: s.rotation ?? 0,
          locked: s.locked ?? true,
        };
        if (s.color) bag.color = s.color;
        if (s.image) bag.image = s.image;
        if (s.label) bag.label = s.label;
        if (s.owner) bag.owner = s.owner;
        if (s.board) bag.board = s.board;
        state.objects[bag.id] = bag;
        break;
      }
      case 'zone': {
        const zone: ZoneObj = {
          id: newId(),
          kind: 'zone',
          w: s.w,
          h: s.h,
          x,
          y,
          // Zones always sit underneath everything else.
          z: -1000 + z,
          rotation: s.rotation ?? 0,
          locked: s.locked ?? true,
        };
        if (s.color) zone.color = s.color;
        if (s.image) zone.image = s.image;
        if (s.label) zone.label = s.label;
        if (s.owner) zone.owner = s.owner;
        if (s.board) zone.board = s.board;
        state.objects[zone.id] = zone;
        break;
      }
    }
  }
  return state;
}

/** Collect every image path a manifest references (for checking a box is complete). */
export function referencedImages(m: Manifest): string[] {
  const out = new Set<string>();
  const add = (s?: string) => {
    if (s && !/^(https?:|data:)/.test(s)) out.add(s);
  };
  for (const t of Object.values(m.templates)) if ('image' in t) add(t.image);
  for (const d of Object.values(m.decks)) {
    add(d.back);
    for (const c of d.cards) add(c.front);
  }
  for (const s of m.setup) if ('image' in s) add(s.image);
  return [...out];
}
