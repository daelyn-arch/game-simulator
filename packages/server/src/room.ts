import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  applyAction,
  buildState,
  emptyState,
  redact,
  type Action,
  type ClientMessage,
  type PlayerInfo,
  type ServerMessage,
  type TableState,
} from '@tabletop/shared';
import type { Asset, LoadedBox } from './box';

export interface Connection {
  send(msg: ServerMessage): void;
}

export interface Player {
  id: string;
  token: string;
  nickname: string;
  seat: string | null;
  host: boolean;
  conns: Set<Connection>;
}

export interface SaveFile {
  format: 'tabletop-save';
  version: 1;
  savedAt: string;
  state: TableState;
  assets: Record<string, { type: string; data: string }>;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UNDO_DEPTH = 50;

export function newRoomCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

export const newId = () => randomBytes(6).toString('base64url');
const rng = () => randomInt(0, 2 ** 32) / 2 ** 32;

export class Room {
  state: TableState = emptyState();
  assets = new Map<string, Asset>();
  players = new Map<string, Player>();
  private history: TableState[] = [];
  seq = 0;
  /** Number of changes since the last autosave. */
  dirty = 0;
  lastActivity = Date.now();

  constructor(public code: string) {}

  // ---------- players ----------

  addPlayer(nickname: string, token?: string): Player {
    if (token) {
      const existing = [...this.players.values()].find((p) => p.token === token);
      if (existing) {
        existing.nickname = nickname || existing.nickname;
        return existing;
      }
    }
    const p: Player = {
      id: randomUUID(),
      token: randomBytes(16).toString('base64url'),
      nickname: nickname.slice(0, 24) || 'Player',
      seat: null,
      host: ![...this.players.values()].some((x) => x.host),
      conns: new Set(),
    };
    this.players.set(p.id, p);
    return p;
  }

  playerByToken(token: string | null | undefined): Player | undefined {
    if (!token) return undefined;
    return [...this.players.values()].find((p) => p.token === token);
  }

  connected(p: Player): boolean {
    return p.conns.size > 0;
  }

  attach(p: Player, c: Connection): void {
    p.conns.add(c);
    this.touch();
    this.broadcast();
  }

  detach(p: Player, c: Connection): void {
    p.conns.delete(c);
    this.broadcast();
  }

  playerInfo(): PlayerInfo[] {
    return [...this.players.values()]
      .filter((p) => this.connected(p) || p.seat)
      .map((p) => ({
        id: p.id,
        nickname: p.nickname,
        seat: p.seat,
        connected: this.connected(p),
        host: p.host,
      }));
  }

  activeSeats(): string[] {
    const taken = new Set([...this.players.values()].map((p) => p.seat).filter(Boolean));
    return this.state.seats.map((s) => s.id).filter((s) => taken.has(s));
  }

  // ---------- messages ----------

  handle(p: Player, msg: ClientMessage, reply: Connection): void {
    this.touch();
    switch (msg.t) {
      case 'seat': {
        if (msg.seat !== null) {
          if (!this.state.seats.some((s) => s.id === msg.seat))
            return reply.send({ t: 'error', message: 'No such seat' });
          const holder = [...this.players.values()].find((x) => x.seat === msg.seat && x !== p);
          if (holder && this.connected(holder))
            return reply.send({ t: 'error', message: `${holder.nickname} is in that seat` });
          if (holder) holder.seat = null;
        }
        p.seat = msg.seat;
        this.broadcast();
        return;
      }
      case 'action':
        return this.act(p, msg.action, reply, msg.clientSeq);
      case 'undo': {
        if (!p.seat) return reply.send({ t: 'error', message: 'Take a seat first' });
        const prev = this.history.pop();
        if (!prev) return reply.send({ t: 'error', message: 'Nothing to undo' });
        this.seq++;
        prev.log.push({ seq: this.seq, time: Date.now(), text: `${p.nickname} undid the last change` });
        this.state = prev;
        this.changed();
        return;
      }
      case 'ping': {
        const seat = this.state.seats.find((s) => s.id === p.seat);
        const out: ServerMessage = {
          t: 'ping',
          x: msg.x,
          y: msg.y,
          color: seat?.color ?? '#ffffff',
          nickname: p.nickname,
        };
        for (const q of this.players.values()) for (const c of q.conns) c.send(out);
        return;
      }
      case 'peek': {
        if (!p.seat) return reply.send({ t: 'error', message: 'Take a seat first' });
        const deck = this.state.objects[msg.deckId];
        if (!deck || deck.kind !== 'deck') return reply.send({ t: 'error', message: 'No such deck' });
        const n = Math.max(1, Math.min(10, Math.floor(msg.n)));
        const cards = deck.cards.slice(0, n).map((id) => this.state.cards[id]).filter(Boolean);
        reply.send({ t: 'peek', deckName: deck.name, cards });
        this.addLog(`${p.nickname} peeked at the top ${cards.length} of ${deck.name}`);
        this.changed(false);
        return;
      }
      case 'loadDemo':
        // Handled by the server (needs filesystem access); see index.ts.
        return;
      default:
        reply.send({ t: 'error', message: 'Unknown message' });
    }
  }

  act(p: Player, action: Action, reply: Connection, clientSeq?: number): void {
    const res = applyAction(this.state, action, {
      seat: p.seat,
      actorName: p.nickname,
      activeSeats: this.activeSeats(),
      rng,
      newId,
      seq: this.seq + 1,
      now: Date.now(),
    });
    if (!res.ok) {
      reply.send({ t: 'error', message: res.error, clientSeq });
      // Resend the true state so the client drops any optimistic change.
      this.sendState(p, reply);
      return;
    }
    this.history.push(this.state);
    if (this.history.length > UNDO_DEPTH) this.history.shift();
    this.seq++;
    this.state = res.state;
    this.changed();
  }

  private addLog(text: string): void {
    this.seq++;
    this.state.log.push({ seq: this.seq, time: Date.now(), text });
  }

  private changed(countsAsEdit = true): void {
    if (countsAsEdit) this.dirty++;
    this.broadcast();
  }

  touch(): void {
    this.lastActivity = Date.now();
  }

  // ---------- boxes and saves ----------

  loadBox(box: LoadedBox): void {
    this.history = [];
    this.state = buildState(box.manifest, newId, rng);
    this.assets = box.assets;
    for (const p of this.players.values()) {
      if (p.seat && !this.state.seats.some((s) => s.id === p.seat)) p.seat = null;
    }
    this.addLog(`Loaded box "${box.manifest.name}"`);
    this.dirty++;
    this.broadcast();
  }

  toSave(): SaveFile {
    const assets: SaveFile['assets'] = {};
    for (const [k, v] of this.assets) assets[k] = { type: v.type, data: v.data.toString('base64') };
    return {
      format: 'tabletop-save',
      version: 1,
      savedAt: new Date().toISOString(),
      state: this.state,
      assets,
    };
  }

  loadSave(save: SaveFile): void {
    if (save?.format !== 'tabletop-save' || save.version !== 1 || !save.state?.objects)
      throw new Error('Not a tabletop save file');
    this.history = [];
    this.state = save.state;
    this.assets = new Map(
      Object.entries(save.assets ?? {}).map(([k, v]) => [k, { type: v.type, data: Buffer.from(v.data, 'base64') }]),
    );
    for (const p of this.players.values()) {
      if (p.seat && !this.state.seats.some((s) => s.id === p.seat)) p.seat = null;
    }
    this.addLog('Restored a saved game');
    this.dirty++;
    this.broadcast();
  }

  // ---------- broadcasting ----------

  sendState(p: Player, c: Connection): void {
    c.send({
      t: 'state',
      seq: this.seq,
      view: redact(this.state, p.seat),
      players: this.playerInfo(),
      you: p.id,
    });
  }

  broadcast(): void {
    const players = this.playerInfo();
    for (const p of this.players.values()) {
      if (p.conns.size === 0) continue;
      const msg: ServerMessage = {
        t: 'state',
        seq: this.seq,
        view: redact(this.state, p.seat),
        players,
        you: p.id,
      };
      for (const c of p.conns) c.send(msg);
    }
  }
}
