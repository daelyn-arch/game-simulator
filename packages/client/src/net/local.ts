// A table that runs entirely in the browser (no server): one device, pass-and-play.
// Uses the same shared reducer and redaction as the server.
import { unzipSync } from 'fflate';
import {
  applyAction,
  buildState,
  emptyState,
  parseManifest,
  redact,
  type Action,
  type CardDef,
  type Manifest,
  type PlayerInfo,
  type TableState,
  type TableView,
} from '@tabletop/shared';
import demoManifest from '../../../../examples/demo-box/box.json';

// Demo box images, bundled by Vite (keys like '../../../../examples/demo-box/img/ship.svg').
const demoImages = import.meta.glob('../../../../examples/demo-box/**/*.{svg,png,jpg,jpeg,webp,gif}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const DEMO_PREFIX = '../../../../examples/demo-box/';
const STATE_KEY = 'tabletop.local.state';
const ASSETS_KEY = 'tabletop.local.assets';
const UNDO_DEPTH = 50;

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

function cleanPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '');
}

function randomId(): string {
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function rng(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

function bytesToDataUrl(bytes: Uint8Array, type: string): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(bin)}`;
}

function store(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export interface LocalSave {
  format: 'tabletop-save';
  version: 1;
  savedAt: string;
  state: TableState;
  /** path -> data URL (or bundled URL for the demo box). */
  assets: Record<string, string | { type: string; data: string }>;
}

export class LocalRoom {
  state: TableState = emptyState();
  /** Box path -> URL usable by the browser. */
  assets: Record<string, string> = {};
  seat: string | null = null;
  seq = 0;
  private history: TableState[] = [];
  nickname = 'You';

  constructor() {
    this.restore();
  }

  // ---------- persistence ----------

  private restore() {
    try {
      const raw = load(STATE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { state: TableState; seat: string | null; seq: number; demo?: boolean };
      this.state = saved.state;
      this.seat = saved.seat;
      this.seq = saved.seq ?? 0;
      this.assets = saved.demo ? this.demoAssets() : JSON.parse(load(ASSETS_KEY) ?? '{}');
    } catch {
      this.state = emptyState();
    }
  }

  private isDemo = false;

  persist(): string | null {
    const ok = store(STATE_KEY, JSON.stringify({ state: this.state, seat: this.seat, seq: this.seq, demo: this.isDemo }));
    return ok ? null : 'Could not save the table in this browser — use Download save to keep it.';
  }

  // ---------- boxes ----------

  private demoAssets(): Record<string, string> {
    this.isDemo = true;
    const out: Record<string, string> = {};
    for (const [k, url] of Object.entries(demoImages)) out[k.slice(DEMO_PREFIX.length)] = url;
    return out;
  }

  private loadManifest(m: Manifest, assets: Record<string, string>) {
    this.history = [];
    this.state = buildState(m, randomId, rng);
    this.assets = assets;
    if (this.seat && !this.state.seats.some((s) => s.id === this.seat)) this.seat = null;
    if (!this.seat) this.seat = this.state.seats[0]?.id ?? null;
    this.log(`Loaded box "${m.name}"`);
  }

  loadDemo() {
    const parsed = parseManifest(demoManifest);
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    this.loadManifest(parsed.manifest, this.demoAssets());
    store(ASSETS_KEY, '{}');
  }

  /** Import a .zip game box. Returns warnings (e.g. missing images). */
  async loadZip(file: File): Promise<string[]> {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
    } catch {
      throw new Error('That file is not a valid .zip');
    }
    const paths = Object.keys(entries).filter((p) => !p.endsWith('/') && !p.startsWith('__MACOSX/'));
    const manifestPath = paths.filter((p) => p === 'box.json' || p.endsWith('/box.json')).sort((a, b) => a.length - b.length)[0];
    if (!manifestPath) throw new Error('The box has no box.json');
    const prefix = manifestPath.slice(0, -'box.json'.length);
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder().decode(entries[manifestPath]));
    } catch (e) {
      throw new Error(`box.json is not valid JSON: ${(e as Error).message}`);
    }
    const parsed = parseManifest(json);
    if (!parsed.ok) throw new Error(`box.json has errors:\n${parsed.errors.slice(0, 6).join('\n')}`);
    const assets: Record<string, string> = {};
    for (const p of paths) {
      if (!p.startsWith(prefix)) continue;
      const ext = p.split('.').pop()!.toLowerCase();
      if (MIME[ext]) assets[cleanPath(p.slice(prefix.length))] = bytesToDataUrl(entries[p], MIME[ext]);
    }
    this.isDemo = false;
    this.loadManifest(parsed.manifest, assets);
    const warnings: string[] = [];
    if (!store(ASSETS_KEY, JSON.stringify(assets)))
      warnings.push('These images are too big to keep in the browser — use Download save before closing the page.');
    return warnings;
  }

  /** Load a box made by the Box Builder (generated SVG files). */
  loadBuilt(m: Manifest, files: Record<string, string>): string[] {
    const assets: Record<string, string> = {};
    for (const [p, svg] of Object.entries(files)) assets[p] = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    this.isDemo = false;
    this.loadManifest(m, assets);
    return store(ASSETS_KEY, JSON.stringify(assets))
      ? []
      : ['The generated art is too big to keep in the browser — use Download save before closing the page.'];
  }

  toSave(): LocalSave {
    return { format: 'tabletop-save', version: 1, savedAt: new Date().toISOString(), state: this.state, assets: this.assets };
  }

  loadSave(save: LocalSave) {
    if (save?.format !== 'tabletop-save' || save.version !== 1 || !save.state?.objects) throw new Error('Not a tabletop save file');
    const assets: Record<string, string> = {};
    for (const [k, v] of Object.entries(save.assets ?? {})) {
      // Server saves store {type, data(base64)}; local saves store URLs.
      assets[k] = typeof v === 'string' ? v : `data:${v.type};base64,${v.data}`;
    }
    this.history = [];
    this.state = save.state;
    this.assets = assets;
    this.isDemo = false;
    if (this.seat && !this.state.seats.some((s) => s.id === this.seat)) this.seat = this.state.seats[0]?.id ?? null;
    store(ASSETS_KEY, JSON.stringify(assets));
    this.log('Restored a saved game');
  }

  clear() {
    this.history = [];
    this.state = emptyState();
    this.assets = {};
    this.isDemo = false;
    store(ASSETS_KEY, '{}');
  }

  // ---------- actions ----------

  private log(text: string) {
    this.seq++;
    this.state.log.push({ seq: this.seq, time: Date.now(), text });
  }

  private seatName(): string {
    return this.state.seats.find((s) => s.id === this.seat)?.name ?? this.nickname;
  }

  act(action: Action): string | null {
    const res = applyAction(this.state, action, {
      seat: this.seat,
      actorName: this.seatName(),
      activeSeats: this.state.seats.map((s) => s.id),
      rng,
      newId: randomId,
      seq: this.seq + 1,
      now: Date.now(),
    });
    if (!res.ok) return res.error;
    this.history.push(this.state);
    if (this.history.length > UNDO_DEPTH) this.history.shift();
    this.seq++;
    this.state = res.state;
    return null;
  }

  undo(): string | null {
    const prev = this.history.pop();
    if (!prev) return 'Nothing to undo';
    this.state = prev;
    this.log(`${this.seatName()} undid the last change`);
    return null;
  }

  peek(deckId: string, n: number): { deckName: string; cards: CardDef[] } | string {
    const deck = this.state.objects[deckId];
    if (!deck || deck.kind !== 'deck') return 'No such deck';
    const cards = deck.cards.slice(0, Math.max(1, Math.min(10, n))).map((id) => this.state.cards[id]).filter(Boolean);
    this.log(`${this.seatName()} peeked at the top ${cards.length} of ${deck.name}`);
    return { deckName: deck.name, cards };
  }

  setSeat(seat: string | null) {
    this.seat = seat;
  }

  view(): TableView {
    return redact(this.state, this.seat);
  }

  players(): PlayerInfo[] {
    return [{ id: 'local', nickname: this.nickname, seat: this.seat, connected: true, host: true }];
  }
}
