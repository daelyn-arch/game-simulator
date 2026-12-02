// Box Builder: turns simple spreadsheets (CSV or tab-separated text pasted from
// Google Sheets / Excel) into a game box manifest plus generated placeholder art.
import { parseManifest, type Manifest } from './manifest';

export type SheetName = 'seats' | 'tiles' | 'map' | 'pieces' | 'counters' | 'decks' | 'deck_options' | 'dice';

export interface SheetSpec {
  name: SheetName;
  title: string;
  help: string;
  columns: { key: string; required?: boolean; help: string }[];
}

export const SHEETS: SheetSpec[] = [
  {
    name: 'seats',
    title: 'Seats',
    help: 'One row per player seat. Leave empty for 6 default seats.',
    columns: [
      { key: 'id', required: true, help: 'Short id, e.g. red' },
      { key: 'name', help: 'Shown in the seat list' },
      { key: 'color', required: true, help: 'Hex colour, e.g. #e53935' },
      { key: 'home_q', help: 'Home system hex column (role cards sit beside it)' },
      { key: 'home_r', help: 'Home system hex row' },
    ],
  },
  {
    name: 'tiles',
    title: 'Tiles',
    help: 'Map tiles (hexes). Placeholder art shows the name and notes.',
    columns: [
      { key: 'id', required: true, help: 'Unique id used by the map sheet' },
      { key: 'name', help: 'Big label on the tile' },
      { key: 'color', help: 'Hex colour (default slate)' },
      { key: 'notes', help: 'Small text on the tile, e.g. planets and values' },
      { key: 'image', help: 'Optional image path/URL to use instead of placeholder art' },
    ],
  },
  {
    name: 'map',
    title: 'Map',
    help: 'Where tiles start, in hex coordinates (0,0 is the centre). Leave empty to lay out every tile in a spiral.',
    columns: [
      { key: 'tile', required: true, help: 'Tile id' },
      { key: 'q', required: true, help: 'Hex column' },
      { key: 'r', required: true, help: 'Hex row' },
      { key: 'rotation', help: 'Degrees (multiples of 60)' },
      { key: 'locked', help: 'yes/no (default no)' },
    ],
  },
  {
    name: 'pieces',
    title: 'Pieces',
    help: 'Units and tokens. "player" pieces get a supply bag on every player board, tinted with the player colour.',
    columns: [
      { key: 'id', required: true, help: 'Unique id' },
      { key: 'name', help: 'Full name (tooltip)' },
      { key: 'code', help: 'Short text printed on the piece, e.g. SC' },
      { key: 'shape', help: 'circle or square (default circle)' },
      { key: 'size', help: 'Diameter in table pixels (default 36)' },
      { key: 'supply', help: 'How many per bag; blank = unlimited' },
      { key: 'scope', help: 'player (default) or shared' },
      { key: 'color', help: 'Colour for shared pieces' },
    ],
  },
  {
    name: 'counters',
    title: 'Counters',
    help: 'Numbers with +/− buttons (points, resources…). "player" counters appear on every player board.',
    columns: [
      { key: 'id', required: true, help: 'Unique id' },
      { key: 'name', help: 'Label' },
      { key: 'start', help: 'Starting value (default 0)' },
      { key: 'scope', help: 'player (default) or shared' },
    ],
  },
  {
    name: 'decks',
    title: 'Cards',
    help: 'One row per card. Cards with the same deck name go in the same deck.',
    columns: [
      { key: 'deck', required: true, help: 'Deck name' },
      { key: 'name', required: true, help: 'Card title' },
      { key: 'text', help: 'Card text' },
      { key: 'count', help: 'Copies (default 1)' },
      { key: 'color', help: 'Card background colour' },
      { key: 'image', help: 'Optional front image path/URL' },
      { key: 'order', help: 'Turn-order number (role cards; lowest goes first)' },
    ],
  },
  {
    name: 'deck_options',
    title: 'Deck options',
    help: 'Optional settings per deck.',
    columns: [
      { key: 'deck', required: true, help: 'Deck name (as in the Cards sheet)' },
      { key: 'back_color', help: 'Colour of the generated card back' },
      { key: 'layout', help: 'deck (default), spread = face up in a row, or roles = face-up cards players take to their home system' },
      { key: 'shuffled', help: 'yes (default) / no' },
      { key: 'face_up', help: 'yes / no (default no for decks, yes for spread)' },
    ],
  },
  {
    name: 'dice',
    title: 'Dice',
    help: 'Dice placed in the common area.',
    columns: [
      { key: 'faces', required: true, help: 'Sides, e.g. 10' },
      { key: 'count', help: 'How many (default 1)' },
      { key: 'color', help: 'Die colour' },
    ],
  },
];

/** Example rows in an original setting, so people can see the format. */
export const EXAMPLES: Record<SheetName, string> = {
  seats: `id,name,color,home_q,home_r
red,Red,#e53935,0,-2
blue,Blue,#1e88e5,2,-2
green,Green,#43a047,2,0
yellow,Yellow,#fdd835,0,2
purple,Purple,#8e24aa,-2,2
black,Black,#546e7a,-2,0`,
  tiles: `id,name,color,notes
hub,The Hub,#c9a227,Ore 3 / Food 3
home,Home World,#455a64,Ore 3 / Food 2
belt,Asteroid Belt,#5d4037,Hazard: no stopping
twin,Twin Moons,#2e7d32,Ore 1 / Food 2 + Ore 2 / Food 0
gas,Gas Giant,#6a1b9a,Ore 0 / Food 3
void,Empty Space,#263238,`,
  map: `tile,q,r,rotation,locked
hub,0,0,0,yes
twin,1,-1,0,
gas,1,0,0,
belt,0,1,0,
void,-1,1,0,
gas,-1,0,0,
twin,0,-1,0,
home,-2,0,0,yes
void,-2,1,0,
home,-2,2,0,yes
belt,-1,-1,0,
gas,-1,2,0,
home,0,-2,0,yes
home,0,2,0,yes
twin,1,-2,0,
void,1,1,0,
home,2,-2,0,yes
belt,2,-1,0,
home,2,0,0,yes`,
  pieces: `id,name,code,shape,size,supply,scope,color
scout,Scout,SC,circle,30,8,player,
frigate,Frigate,FR,circle,36,8,player,
hauler,Hauler,HL,circle,40,4,player,
outpost,Outpost,OP,square,32,5,player,
control,Control marker,◆,circle,24,16,player,
damage,Damage marker,!,square,22,,shared,#d32f2f`,
  counters: `id,name,start,scope
points,Points,0,player
credits,Credits,2,player
round,Round,1,shared`,
  decks: `deck,name,text,count,color,order
Events,Supply Drop,Gain 2 credits.,3,#37474f
Events,Ion Storm,No movement through hazards this round.,2,#4a148c
Events,Quiet Sector,Nothing happens.,2,#263238
Orders,1 Rally,Move up to 3 ships to one system.,1,#1b5e20,1
Orders,2 Trade,Swap 1 credit with any player.,1,#0d47a1,2
Orders,3 Survey,Look at the top 3 Events.,1,#e65100,3
Orders,4 Muster,Place 2 scouts at home.,1,#4e342e,4
Orders,5 Research,Gain 3 credits.,1,#006064,5
Orders,6 Claim,Take control of one system you occupy.,1,#880e4f,6
Goals,Hold the Hub,Control The Hub. 1 point.,1,#5d4037
Goals,Wide Net,Control 4 systems. 1 point.,1,#5d4037`,
  deck_options: `deck,back_color,layout,shuffled,face_up
Events,#1a237e,deck,yes,
Orders,#1b5e20,roles,no,yes
Goals,#3e2723,deck,yes,`,
  dice: `faces,count,color
10,8,#eeeeee
6,2,#ffcc66`,
};

// ---------- CSV ----------

/** Parse CSV, or tab-separated text (what you get when pasting from a spreadsheet). */
export function parseTable(text: string): string[][] {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const firstLine = src.split('\n', 1)[0] ?? '';
  const sep = firstLine.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

type Row = Record<string, string> & { __line: string };

function readSheet(spec: SheetSpec, text: string, errors: string[]): Row[] {
  const table = parseTable(text ?? '');
  if (table.length === 0) return [];
  const header = table[0].map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const known = new Set(spec.columns.map((c) => c.key));
  for (const h of header) if (h && !known.has(h)) errors.push(`${spec.title}: unknown column "${h}" (expected ${[...known].join(', ')})`);
  for (const c of spec.columns)
    if (c.required && !header.includes(c.key)) errors.push(`${spec.title}: missing column "${c.key}"`);
  return table.slice(1).map((cells, i) => {
    const r = { __line: `${spec.title} row ${i + 2}` } as Row;
    header.forEach((h, j) => (r[h] = cells[j] ?? ''));
    return r;
  });
}

// ---------- placeholder art (SVG) ----------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, '…');
  }
  return lines;
}

function textLines(lines: string[], x: number, y: number, size: number, lh: number, fill: string, weight = 400) {
  return lines
    .map((l, i) => `<text x="${x}" y="${y + i * lh}" font-family="sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="middle">${esc(l)}</text>`)
    .join('');
}

/** Pick black or white text for a background colour. */
function ink(bg: string): string {
  const h = bg.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return '#ffffff';
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111111' : '#ffffff';
}

export function tileSvg(name: string, notes: string, color: string): string {
  // Pointy-top hex in a 200x200 box; rendered masked to the hex on the table.
  const fg = ink(color);
  const nameLines = wrap(name, 14, 2);
  const noteLines = wrap(notes, 22, 4);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
<rect width="200" height="200" fill="${esc(color)}"/>
<polygon points="100,12 176,56 176,144 100,188 24,144 24,56" fill="none" stroke="${fg}" stroke-opacity="0.25" stroke-width="3"/>
${textLines(nameLines, 100, noteLines.length ? 78 : 100, 20, 22, fg, 700)}
${textLines(noteLines, 100, nameLines.length > 1 ? 128 : 112, 12, 15, fg)}
</svg>`;
}

export function pieceSvg(code: string, shape: string): string {
  // Drawn in white so the table can tint it with the owner's colour.
  const label = esc(code.slice(0, 3));
  const size = code.length > 2 ? 30 : 40;
  const body =
    shape === 'square'
      ? `<rect x="6" y="6" width="88" height="88" rx="10" fill="#ffffff" stroke="#000" stroke-width="5"/>`
      : `<circle cx="50" cy="50" r="44" fill="#ffffff" stroke="#000" stroke-width="5"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">${body}<text x="50" y="${50 + size * 0.36}" font-family="sans-serif" font-size="${size}" font-weight="800" fill="#111" text-anchor="middle">${label}</text></svg>`;
}

export function cardBackSvg(deck: string, color: string): string {
  const fg = ink(color);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="280" viewBox="0 0 200 280">
<rect x="2" y="2" width="196" height="276" rx="14" fill="${esc(color)}" stroke="${fg}" stroke-opacity="0.7" stroke-width="4"/>
<rect x="16" y="16" width="168" height="248" rx="8" fill="none" stroke="${fg}" stroke-opacity="0.35" stroke-width="2"/>
${textLines(wrap(deck.toUpperCase(), 12, 3), 100, 140, 22, 26, fg, 700)}
</svg>`;
}

// ---------- build ----------

export interface BuiltBox {
  manifest: Manifest;
  /** Generated files: path -> SVG source. */
  files: Record<string, string>;
  warnings: string[];
}

export type BuildResult = { ok: true; box: BuiltBox } | { ok: false; errors: string[] };

const DEFAULT_SEATS = parseTable(EXAMPLES.seats)
  .slice(1)
  .map(([id, name, color]) => ({ id, name, color }));

const yes = (v: string | undefined, dflt: boolean) => (v ? /^(y|yes|true|1)$/i.test(v) : dflt);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';

function spiral(radius: number): { q: number; r: number }[] {
  const out = [{ q: 0, r: 0 }];
  const dirs = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  for (let k = 1; k <= radius; k++) {
    let q = -k, r = k; // start at direction 4 * k
    for (let side = 0; side < 6; side++) {
      for (let step = 0; step < k; step++) {
        out.push({ q, r });
        q += dirs[side][0];
        r += dirs[side][1];
      }
    }
  }
  return out;
}

const HEX = 70;

export function buildBox(name: string, sheets: Partial<Record<SheetName, string>>): BuildResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const read = (n: SheetName) => readSheet(SHEETS.find((s) => s.name === n)!, sheets[n] ?? '', errors);
  const num = (r: Row, key: string, dflt: number, min = -Infinity): number => {
    const v = r[key];
    if (v === undefined || v === '') return dflt;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min) {
      errors.push(`${r.__line}: "${key}" should be a number, got "${v}"`);
      return dflt;
    }
    return n;
  };
  const colorOf = (r: Row, key: string, dflt: string) => {
    const v = r[key];
    if (!v) return dflt;
    const c = v.startsWith('#') ? v : `#${v}`;
    if (!/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(c)) {
      errors.push(`${r.__line}: "${key}" should be a colour like #3366ff, got "${v}"`);
      return dflt;
    }
    return c;
  };
  const uniq = (rows: Row[], what: string) => {
    const seen = new Set<string>();
    for (const r of rows) {
      if (!r.id) errors.push(`${r.__line}: ${what} needs an id`);
      else if (seen.has(r.id)) errors.push(`${r.__line}: duplicate ${what} id "${r.id}"`);
      seen.add(r.id);
      if (r.id && !/^[A-Za-z0-9_.-]+$/.test(r.id)) errors.push(`${r.__line}: id "${r.id}" may only use letters, digits, _ . -`);
    }
  };

  const seatRows = read('seats');
  const tileRows = read('tiles');
  const mapRows = read('map');
  const pieceRows = read('pieces');
  const counterRows = read('counters');
  const cardRows = read('decks');
  const deckOptRows = read('deck_options');
  const diceRows = read('dice');
  uniq(seatRows, 'seat');
  uniq(tileRows, 'tile');
  uniq(pieceRows, 'piece');
  uniq(counterRows, 'counter');

  const seats: Manifest['seats'] = seatRows.length
    ? seatRows.map((r) => {
        const seat: Manifest['seats'][number] = { id: r.id, name: r.name || r.id, color: colorOf(r, 'color', '#888888') };
        if (r.home_q !== undefined && r.home_q !== '' && r.home_r !== undefined && r.home_r !== '')
          seat.home = { q: num(r, 'home_q', 0), r: num(r, 'home_r', 0) };
        return seat;
      })
    : DEFAULT_SEATS.map((s) => ({ ...s }));

  const files: Record<string, string> = {};
  const templates: Manifest['templates'] = {};
  const decks: Manifest['decks'] = {};
  const setup: Manifest['setup'] = [];

  // Tiles
  for (const r of tileRows) {
    const color = colorOf(r, 'color', '#37474f');
    let image = r.image;
    if (!image) {
      image = `gen/tile-${slug(r.id)}.svg`;
      files[image] = tileSvg(r.name || r.id, r.notes || '', color);
    }
    templates[`tile.${r.id}`] = { kind: 'tile', shape: 'hex', size: HEX, color, image, label: r.name || r.id };
  }

  // Map
  const tileIds = new Set(tileRows.map((r) => r.id));
  let mapRadius = 0;
  if (mapRows.length) {
    for (const r of mapRows) {
      if (!tileIds.has(r.tile)) {
        errors.push(`${r.__line}: unknown tile "${r.tile}"`);
        continue;
      }
      const q = num(r, 'q', 0);
      const rr = num(r, 'r', 0);
      mapRadius = Math.max(mapRadius, Math.abs(q), Math.abs(rr), Math.abs(q + rr));
      setup.push({ type: 'piece', template: `tile.${r.tile}`, q, r: rr, rotation: num(r, 'rotation', 0), locked: yes(r.locked, false) });
    }
  } else if (tileRows.length) {
    let radius = 0;
    while (spiral(radius).length < tileRows.length) radius++;
    const cells = spiral(radius);
    tileRows.forEach((r, i) => setup.push({ type: 'piece', template: `tile.${r.id}`, ...cells[i] }));
    mapRadius = radius;
  }

  // Pieces
  const playerPieces: Row[] = [];
  const sharedPieces: Row[] = [];
  for (const r of pieceRows) {
    const shape = r.shape === 'square' ? 'square' : 'circle';
    if (r.shape && r.shape !== 'square' && r.shape !== 'circle') warnings.push(`${r.__line}: shape "${r.shape}" isn't circle/square — using circle`);
    const image = `gen/piece-${slug(r.id)}.svg`;
    files[image] = pieceSvg(r.code || r.name?.slice(0, 2) || r.id.slice(0, 2), shape);
    const scope = (r.scope || 'player').toLowerCase();
    if (scope !== 'player' && scope !== 'shared') errors.push(`${r.__line}: scope must be player or shared`);
    templates[`piece.${r.id}`] = {
      kind: 'token',
      shape,
      size: num(r, 'size', 36, 8),
      image,
      label: r.name || r.id,
      ...(scope === 'shared' ? { color: colorOf(r, 'color', '#bbbbbb') } : {}),
    };
    (scope === 'shared' ? sharedPieces : playerPieces).push(r);
  }

  // Counters
  const playerCounters: Row[] = [];
  const sharedCounters: Row[] = [];
  for (const r of counterRows) {
    const scope = (r.scope || 'player').toLowerCase();
    if (scope !== 'player' && scope !== 'shared') errors.push(`${r.__line}: scope must be player or shared`);
    templates[`counter.${r.id}`] = { kind: 'counter', value: num(r, 'start', 0), label: r.name || r.id };
    (scope === 'shared' ? sharedCounters : playerCounters).push(r);
  }

  // Decks
  const deckOpts = new Map(deckOptRows.map((r) => [r.deck, r]));
  const deckOrder: string[] = [];
  for (const r of cardRows) {
    if (!r.deck) {
      errors.push(`${r.__line}: card needs a deck name`);
      continue;
    }
    let key = slug(r.deck);
    if (!decks[key]) {
      const opt = deckOpts.get(r.deck);
      const back = `gen/back-${key}.svg`;
      files[back] = cardBackSvg(r.deck, opt ? colorOf(opt, 'back_color', '#263238') : '#263238');
      decks[key] = { name: r.deck, back, w: 100, h: 140, cards: [] };
      deckOrder.push(key);
    }
    key = slug(r.deck);
    decks[key].cards.push({
      name: r.name,
      ...(r.text ? { text: r.text } : {}),
      ...(r.image ? { front: r.image } : {}),
      color: colorOf(r, 'color', '#37474f'),
      count: num(r, 'count', 1, 1),
      ...(r.order ? { order: num(r, 'order', 0) } : {}),
    });
  }
  for (const r of deckOptRows) if (!decks[slug(r.deck)]) warnings.push(`${r.__line}: no cards for deck "${r.deck}"`);

  // ---------- layout ----------
  // The map is the only thing on the main table: decks sit above it, role
  // cards and shared supplies below it. Each player's units and counters go
  // on their own player board (a separate view).
  const mapHalfH = (mapRadius * 1.5 + 1) * HEX + 40;

  // Seats without a home system get one on the outer ring of the map.
  if (mapRadius > 0) {
    const R = mapRadius;
    const corners = [[0, -R], [R, -R], [R, 0], [0, R], [-R, R], [-R, 0]];
    seats.forEach((seat, i) => {
      if (!seat.home) {
        const [q, r] = corners[Math.floor((i * 6) / seats.length) % 6];
        seat.home = { q, r };
      }
    });
  }

  const roleDecks: string[] = [];
  const spreadDecks: string[] = [];
  const stackDecks: string[] = [];
  for (const k of deckOrder) {
    const layout = (deckOpts.get(decks[k].name)?.layout || 'deck').toLowerCase();
    if (layout === 'roles') {
      roleDecks.push(k);
      decks[k].w = 80;
      decks[k].h = 112;
    } else if (layout === 'spread') spreadDecks.push(k);
    else stackDecks.push(k);
    if (!['deck', 'spread', 'roles'].includes(layout)) warnings.push(`Deck options: layout "${layout}" for ${decks[k].name} isn't deck/spread/roles — using deck`);
  }

  // Decks in a row above the map, spread decks above those.
  const deckRowY = -mapHalfH - 130;
  stackDecks.forEach((k, i) => {
    const opt = deckOpts.get(decks[k].name);
    setup.push({
      type: 'deck',
      deck: k,
      x: (i - (stackDecks.length - 1) / 2) * 150,
      y: deckRowY,
      shuffled: yes(opt?.shuffled, true),
      faceUp: yes(opt?.face_up, false),
    });
  });
  let spreadY = deckRowY - (stackDecks.length ? 240 : 0);
  for (const k of spreadDecks) {
    const opt = deckOpts.get(decks[k].name);
    const n = decks[k].cards.reduce((a, c) => a + (c.count ?? 1), 0);
    const perRow = Math.min(8, n);
    setup.push({ type: 'deck', deck: k, x: -((perRow - 1) * 112) / 2, y: spreadY, spread: true, perRow, shuffled: yes(opt?.shuffled, false), faceUp: yes(opt?.face_up, true) });
    spreadY -= Math.ceil(n / perRow) * 152 + 60;
  }

  // Role cards in a row below the map, ready to be taken.
  let belowY = mapHalfH + 80;
  for (const k of roleDecks) {
    const opt = deckOpts.get(decks[k].name);
    const n = decks[k].cards.reduce((a, c) => a + (c.count ?? 1), 0);
    const perRow = Math.min(10, n);
    setup.push({ type: 'deck', deck: k, x: -((perRow - 1) * 92) / 2, y: belowY + 56, spread: true, roles: true, perRow, shuffled: yes(opt?.shuffled, false), faceUp: yes(opt?.face_up, true) });
    belowY += Math.ceil(n / perRow) * 124 + 40;
  }

  // Shared supplies, counters and dice below that.
  belowY += 60;
  const sharedItems: ((x: number) => void)[] = [];
  for (const r of sharedPieces)
    sharedItems.push((x) =>
      setup.push({ type: 'bag', template: `piece.${r.id}`, x, y: belowY, label: r.name || r.id, remaining: r.supply ? num(r, 'supply', 0, 0) : null, color: colorOf(r, 'color', '#bbbbbb') }),
    );
  for (const r of sharedCounters) sharedItems.push((x) => setup.push({ type: 'piece', template: `counter.${r.id}`, x, y: belowY }));
  const dieTemplates: string[] = [];
  diceRows.forEach((r, i) => {
    const faces = num(r, 'faces', 6, 2);
    const id = `die.${i}`;
    templates[id] = { kind: 'die', faces, value: faces, size: 40, color: colorOf(r, 'color', '#eeeeee') };
    for (let n = 0; n < num(r, 'count', 1, 1); n++) dieTemplates.push(id);
  });
  sharedItems.forEach((place, i) => place((i - (sharedItems.length - 1) / 2) * 150));
  const diceY = belowY + (sharedItems.length ? 110 : 0);
  dieTemplates.forEach((t, i) => setup.push({ type: 'piece', template: t, x: ((i % 10) - 4.5) * 52, y: diceY + Math.floor(i / 10) * 52 }));

  // Player boards: same layout for every seat, in board coordinates.
  const cols = 5;
  const bagStep = 100;
  const bagRows = Math.ceil(playerPieces.length / cols);
  const counterRowsN = Math.ceil(playerCounters.length / 3);
  const boardW = Math.max(cols * bagStep, 3 * 150) + 60;
  const boardH = 60 + bagRows * 120 + counterRowsN * 80 + 40;
  const left = -boardW / 2 + 30;
  const top = -boardH / 2;
  for (const seat of seats) {
    setup.push({ type: 'zone', board: seat.id, x: 0, y: 0, w: boardW, h: boardH, owner: seat.id, label: `${seat.name} — supply` });
    playerPieces.forEach((r, j) => {
      setup.push({
        type: 'bag',
        board: seat.id,
        template: `piece.${r.id}`,
        x: left + (j % cols) * bagStep + bagStep / 2,
        y: top + 85 + Math.floor(j / cols) * 120,
        owner: seat.id,
        label: r.name || r.id,
        remaining: r.supply ? num(r, 'supply', 0, 0) : null,
        size: 60,
        color: seat.color,
      });
    });
    playerCounters.forEach((r, j) => {
      setup.push({
        type: 'piece',
        board: seat.id,
        template: `counter.${r.id}`,
        x: left + (j % 3) * 150 + 70,
        y: top + 60 + bagRows * 120 + Math.floor(j / 3) * 80 + 20,
        owner: seat.id,
        label: r.name || r.id,
      });
    });
  }

  if (errors.length) return { ok: false, errors };

  const manifest = {
    name: name.trim() || 'My game',
    seats,
    grid: { size: HEX, orientation: 'pointy' as const },
    templates,
    decks,
    setup,
  };
  const parsed = parseManifest(manifest);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  if (!tileRows.length && !pieceRows.length && !cardRows.length) warnings.push('Nothing to put on the table yet — fill in some tiles, pieces or cards.');
  return { ok: true, box: { manifest: parsed.manifest, files, warnings } };
}

/** CSV templates (headers + example rows) for every sheet. */
export function templateFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of SHEETS) out[`${s.name}.csv`] = EXAMPLES[s.name] + '\n';
  return out;
}

/** Work out which sheet a CSV file is from its name, e.g. "My Game - pieces.csv". */
export function sheetForFilename(filename: string): SheetName | null {
  const base = filename.toLowerCase().replace(/\.(csv|tsv|txt)$/, '');
  const sorted = [...SHEETS].sort((a, b) => b.name.length - a.name.length);
  for (const s of sorted) {
    const alt = s.name.replace('_', ' ');
    if (base.endsWith(s.name) || base.endsWith(alt) || base.endsWith(s.title.toLowerCase())) return s.name;
  }
  if (base.endsWith('cards')) return 'decks';
  return null;
}
