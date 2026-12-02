import { useSyncExternalStore } from 'react';
import type {
  Action,
  CardDef,
  ClientMessage,
  PlayerInfo,
  ServerMessage,
  TableView,
} from '@tabletop/shared';
import { LocalRoom, type LocalSave } from './local';
import { strToU8, zipSync } from 'fflate';
import type { BuiltBox } from '@tabletop/shared';

/** Zip a built box (box.json + generated art) so it can be uploaded or shared. */
export function zipBox(box: BuiltBox): Uint8Array {
  const entries: Record<string, Uint8Array> = { 'box.json': strToU8(JSON.stringify(box.manifest, null, 2)) };
  for (const [p, svg] of Object.entries(box.files)) entries[p] = strToU8(svg);
  return zipSync(entries);
}

/** Offer a file to the user as a download. */
export function downloadBlob(data: BlobPart, filename: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Built for GitHub Pages / offline: no server, one device. */
export const LOCAL_ONLY = import.meta.env.VITE_LOCAL === '1';

export interface Ping {
  id: number;
  x: number;
  y: number;
  color: string;
  nickname: string;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'error' | 'info';
}

export interface AppState {
  mode: 'online' | 'local';
  /** Local pass-and-play: hand is covered after switching seats until revealed. */
  handCovered: boolean;
  status: 'idle' | 'connecting' | 'open' | 'closed';
  code: string | null;
  playerId: string | null;
  token: string | null;
  view: TableView | null;
  players: PlayerInfo[];
  seq: number;
  toasts: Toast[];
  peek: { deckName: string; cards: CardDef[] } | null;
}

type Listener = () => void;

const TOKEN_KEY = (code: string) => `tabletop.token.${code}`;
const NICK_KEY = 'tabletop.nickname';

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function storageSet(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* private mode etc. */
  }
}

let nextId = 1;

/** Owns the WebSocket and the client's copy of the room. */
export class Client {
  state: AppState = {
    mode: 'online',
    handCovered: false,
    status: 'idle',
    code: null,
    playerId: null,
    token: null,
    view: null,
    players: [],
    seq: 0,
    toasts: [],
    peek: null,
  };
  private listeners = new Set<Listener>();
  private pingListeners = new Set<(p: Ping) => void>();
  private ws: WebSocket | null = null;
  private nickname = '';
  private wantJoin: ClientMessage | null = null;
  private retry = 0;
  private local: LocalRoom | null = null;

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  onPing(l: (p: Ping) => void) {
    this.pingListeners.add(l);
    return () => this.pingListeners.delete(l);
  }

  private set(patch: Partial<AppState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  get savedNickname() {
    return storageGet(NICK_KEY) ?? '';
  }

  // ---------- local (no server) mode ----------

  startLocal() {
    this.ws?.close();
    this.ws = null;
    this.wantJoin = null;
    const room = new LocalRoom();
    this.local = room;
    if (Object.keys(room.state.objects).length === 0) room.loadDemo();
    this.set({ mode: 'local', status: 'open', code: 'LOCAL', token: null, playerId: 'local', handCovered: false });
    this.syncLocal(false);
  }

  private syncLocal(persist = true) {
    const room = this.local;
    if (!room) return;
    this.set({ view: room.view(), players: room.players(), seq: room.seq });
    if (persist) {
      const err = room.persist();
      if (err) this.toast(err, 'error');
    }
  }

  private handleLocal(msg: ClientMessage) {
    const room = this.local!;
    switch (msg.t) {
      case 'action': {
        const err = room.act(msg.action);
        if (err) this.toast(err, 'error');
        break;
      }
      case 'undo': {
        const err = room.undo();
        if (err) this.toast(err, 'error');
        break;
      }
      case 'seat':
        if (msg.seat !== room.seat) {
          room.setSeat(msg.seat);
          this.set({ handCovered: msg.seat !== null && (room.state.hands[msg.seat]?.length ?? 0) > 0 });
        }
        break;
      case 'peek': {
        const r = room.peek(msg.deckId, msg.n);
        if (typeof r === 'string') this.toast(r, 'error');
        else this.set({ peek: r });
        break;
      }
      case 'ping': {
        const color = this.seatColor(room.seat) ?? '#ffffff';
        for (const l of this.pingListeners) l({ id: nextId++, x: msg.x, y: msg.y, color, nickname: room.nickname });
        return;
      }
      case 'loadDemo':
        room.loadDemo();
        this.set({ handCovered: false });
        break;
      default:
        return;
    }
    this.syncLocal();
  }

  revealHand() {
    this.set({ handCovered: false });
  }

  resetLocal() {
    if (!this.local) return;
    this.local.clear();
    this.local.loadDemo();
    this.syncLocal();
  }

  create(nickname: string) {
    this.nickname = nickname;
    storageSet(NICK_KEY, nickname);
    this.connect({ t: 'create', nickname });
  }

  join(code: string, nickname: string) {
    code = code.trim().toUpperCase();
    this.nickname = nickname;
    storageSet(NICK_KEY, nickname);
    this.connect({ t: 'join', code, nickname, token: storageGet(TOKEN_KEY(code)) ?? undefined });
  }

  leave() {
    if (this.state.mode === 'local') {
      if (LOCAL_ONLY) return;
      this.local = null;
      this.set({ mode: 'online', status: 'idle', code: null, view: null, players: [], playerId: null });
      return;
    }
    this.wantJoin = null;
    this.ws?.close();
    this.ws = null;
    this.set({ status: 'idle', code: null, view: null, players: [], token: null, playerId: null });
    history.replaceState(null, '', location.pathname);
  }

  private connect(first: ClientMessage) {
    this.wantJoin = first;
    this.ws?.close();
    this.set({ status: 'connecting' });
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      if (this.wantJoin) ws.send(JSON.stringify(this.wantJoin));
    };
    ws.onmessage = (ev) => this.onMessage(JSON.parse(ev.data) as ServerMessage);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.set({ status: 'closed' });
      if (!this.wantJoin) return;
      // Reconnect with backoff, rejoining with our token.
      const delay = Math.min(10000, 500 * 2 ** this.retry++);
      setTimeout(() => {
        if (this.ws === ws && this.wantJoin) this.connect(this.wantJoin);
      }, delay);
    };
  }

  private onMessage(m: ServerMessage) {
    switch (m.t) {
      case 'welcome':
        storageSet(TOKEN_KEY(m.code), m.token);
        // Reconnects should rejoin the same room as the same player.
        this.wantJoin = { t: 'join', code: m.code, nickname: this.nickname, token: m.token };
        history.replaceState(null, '', `?room=${m.code}`);
        this.set({ status: 'open', code: m.code, playerId: m.playerId, token: m.token });
        break;
      case 'state':
        this.set({ view: m.view, players: m.players, seq: m.seq, playerId: m.you });
        break;
      case 'error':
        this.toast(m.message, 'error');
        if (this.state.status !== 'open' && !this.state.view) {
          this.wantJoin = null;
          this.set({ status: 'idle' });
        }
        break;
      case 'ping':
        for (const l of this.pingListeners) l({ ...m, id: nextId++ });
        break;
      case 'peek':
        this.set({ peek: { deckName: m.deckName, cards: m.cards } });
        break;
    }
  }

  send(msg: ClientMessage) {
    if (this.local && this.state.mode === 'local') return this.handleLocal(msg);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    else this.toast('Not connected — reconnecting…', 'error');
  }

  act(action: Action) {
    this.send({ t: 'action', action });
  }

  toast(text: string, kind: Toast['kind'] = 'info') {
    const t = { id: nextId++, text, kind };
    this.set({ toasts: [...this.state.toasts, t].slice(-4) });
    setTimeout(() => this.set({ toasts: this.state.toasts.filter((x) => x !== t) }), 4000);
  }

  closePeek() {
    this.set({ peek: null });
  }

  // ---------- derived helpers ----------

  get me(): PlayerInfo | undefined {
    return this.state.players.find((p) => p.id === this.state.playerId);
  }

  assetUrl(p: string | undefined): string | undefined {
    if (!p) return undefined;
    if (/^(https?:|data:|blob:)/.test(p)) return p;
    const clean = p.replace(/^\.?\//, '');
    if (this.state.mode === 'local') return this.local?.assets[clean];
    return `/api/rooms/${this.state.code}/assets/${clean.split('/').map(encodeURIComponent).join('/')}`;
  }

  seatColor(seat: string | undefined | null): string | undefined {
    if (!seat) return undefined;
    return this.state.view?.seats.find((s) => s.id === seat)?.color;
  }

  async uploadBox(file: File) {
    if (this.local && this.state.mode === 'local') {
      try {
        const warnings = await this.local.loadZip(file);
        this.syncLocal();
        this.toast('Box loaded');
        for (const w of warnings) this.toast(w, 'error');
      } catch (e) {
        this.toast((e as Error).message, 'error');
      }
      return;
    }
    const res = await fetch(`/api/rooms/${this.state.code}/box?token=${encodeURIComponent(this.state.token ?? '')}`, {
      method: 'POST',
      body: file,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const details = body.details?.length ? `\n${body.details.slice(0, 6).join('\n')}` : '';
      this.toast(`${body.error ?? 'Upload failed'}${details}`, 'error');
      return;
    }
    this.toast(`Loaded "${body.name}"`);
    if (body.missing?.length) this.toast(`Missing images: ${body.missing.slice(0, 5).join(', ')}`, 'error');
  }

  /** Load a box from the Box Builder (local table, or upload to the room). */
  async loadBuilt(box: BuiltBox) {
    if (this.local && this.state.mode === 'local') {
      const warnings = this.local.loadBuilt(box.manifest, box.files);
      this.set({ handCovered: false });
      this.syncLocal();
      this.toast(`Loaded "${box.manifest.name}"`);
      for (const w of warnings) this.toast(w, 'error');
      return;
    }
    await this.uploadBox(new File([zipBox(box)], 'box.zip', { type: 'application/zip' }));
  }

  async loadSave(file: File) {
    if (this.local && this.state.mode === 'local') {
      try {
        this.local.loadSave(JSON.parse(await file.text()) as LocalSave);
        this.syncLocal();
        this.toast('Save restored');
      } catch (e) {
        this.toast((e as Error).message, 'error');
      }
      return;
    }
    const res = await fetch(`/api/rooms/${this.state.code}/load?token=${encodeURIComponent(this.state.token ?? '')}`, {
      method: 'POST',
      body: file,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) this.toast(body.error ?? 'Load failed', 'error');
    else this.toast('Save restored');
  }

  downloadSave() {
    if (this.local && this.state.mode === 'local') {
      const blob = new Blob([JSON.stringify(this.local.toSave())], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `tabletop-${Date.now()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return;
    }
    const a = document.createElement('a');
    a.href = `/api/rooms/${this.state.code}/save?token=${encodeURIComponent(this.state.token ?? '')}`;
    a.download = '';
    a.click();
  }
}

export const client = new Client();

export function useClient<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(client.subscribe, () => select(client.state));
}

// Debug / test hook.
(window as unknown as { __tabletop: unknown }).__tabletop = { client };
