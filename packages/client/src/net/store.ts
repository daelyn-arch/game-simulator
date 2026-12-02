import { useSyncExternalStore } from 'react';
import type {
  Action,
  CardDef,
  ClientMessage,
  PlayerInfo,
  ServerMessage,
  TableView,
} from '@tabletop/shared';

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
    return `/api/rooms/${this.state.code}/assets/${clean.split('/').map(encodeURIComponent).join('/')}`;
  }

  seatColor(seat: string | undefined | null): string | undefined {
    if (!seat) return undefined;
    return this.state.view?.seats.find((s) => s.id === seat)?.color;
  }

  async uploadBox(file: File) {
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

  async loadSave(file: File) {
    const res = await fetch(`/api/rooms/${this.state.code}/load?token=${encodeURIComponent(this.state.token ?? '')}`, {
      method: 'POST',
      body: file,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) this.toast(body.error ?? 'Load failed', 'error');
    else this.toast('Save restored');
  }

  saveUrl() {
    return `/api/rooms/${this.state.code}/save?token=${encodeURIComponent(this.state.token ?? '')}`;
  }
}

export const client = new Client();

export function useClient<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(client.subscribe, () => select(client.state));
}

// Debug / test hook.
(window as unknown as { __tabletop: unknown }).__tabletop = { client };
