import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '@tabletop/shared';
import { BoxError, cleanPath, loadBoxFromDir, loadBoxFromZip, mimeFor } from './box';
import { Persistence } from './persistence';
import { newRoomCode, Room, type Connection, type Player } from './room';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../../..');
const PORT = Number(process.env.PORT ?? 8787);
const DATA_DIR = process.env.DATA_DIR ?? path.join(ROOT, 'data');
const DEMO_DIR = path.join(ROOT, 'examples/demo-box');
const CLIENT_DIST = path.join(ROOT, 'packages/client/dist');
const MAX_UPLOAD = 150 * 1024 * 1024;
const AUTOSAVE_EVERY = 10;
const IDLE_UNLOAD_MS = 30 * 60 * 1000;

const rooms = new Map<string, Room>();
const persistence = new Persistence(DATA_DIR);

async function getRoom(code: string): Promise<Room | null> {
  code = code.toUpperCase();
  const live = rooms.get(code);
  if (live) return live;
  const saved = await persistence.load(code);
  if (saved) rooms.set(code, saved);
  return saved;
}

function autosave(room: Room, force = false) {
  if (room.dirty === 0) return;
  if (!force && room.dirty < AUTOSAVE_EVERY) return;
  persistence.save(room).catch((e) => console.error(`autosave ${room.code} failed`, e));
}

// ---------- HTTP ----------

function send(res: ServerResponse, status: number, body: unknown, type = 'application/json') {
  const data = type === 'application/json' ? JSON.stringify(body) : (body as Buffer | string);
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(data);
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_UPLOAD) {
        reject(new Error('Upload too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function hostOf(room: Room, url: URL, res: ServerResponse): Promise<Player | null> {
  const p = room.playerByToken(url.searchParams.get('token'));
  if (!p) {
    send(res, 403, { error: 'Not a member of this room' });
    return null;
  }
  if (!p.host) {
    send(res, 403, { error: 'Only the host can do that' });
    return null;
  }
  return p;
}

async function serveStatic(url: URL, res: ServerResponse) {
  const rel = cleanPath(decodeURIComponent(url.pathname)) || 'index.html';
  let file = path.join(CLIENT_DIST, rel);
  try {
    if (!(await stat(file)).isFile()) throw new Error();
  } catch {
    file = path.join(CLIENT_DIST, 'index.html'); // SPA fallback
  }
  try {
    const data = await readFile(file);
    const ext = path.extname(file);
    const type =
      mimeFor(file) ??
      ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' } as Record<string, string>)[ext] ??
      'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    res.end(data);
  } catch {
    send(res, 404, 'Client not built. Run `npm run build`, or use `npm run dev` during development.', 'text/plain');
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (url.pathname === '/api/health') return send(res, 200, { ok: true, rooms: rooms.size });

    const m = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{6})\/(box|save|load|assets)(?:\/(.*))?$/);
    if (!m) return serveStatic(url, res);
    const room = await getRoom(m[1]);
    if (!room) return send(res, 404, { error: 'No such room' });
    const [, , route, rest] = m;

    if (route === 'assets' && req.method === 'GET') {
      const key = cleanPath(decodeURIComponent(rest ?? ''));
      const asset = key ? room.assets.get(key) : undefined;
      if (!asset) return send(res, 404, { error: 'No such asset' });
      res.writeHead(200, { 'content-type': asset.type, 'cache-control': 'private, max-age=3600' });
      return res.end(asset.data);
    }
    if (route === 'save' && req.method === 'GET') {
      if (!room.playerByToken(url.searchParams.get('token')))
        return send(res, 403, { error: 'Not a member of this room' });
      res.writeHead(200, {
        'content-type': 'application/json',
        'content-disposition': `attachment; filename="tabletop-${room.code}-${Date.now()}.json"`,
      });
      return res.end(JSON.stringify(room.toSave()));
    }
    if (route === 'box' && req.method === 'POST') {
      if (!(await hostOf(room, url, res))) return;
      const box = loadBoxFromZip(await readBody(req));
      room.loadBox(box);
      autosave(room, true);
      return send(res, 200, { ok: true, name: box.manifest.name, missing: box.missing });
    }
    if (route === 'load' && req.method === 'POST') {
      if (!(await hostOf(room, url, res))) return;
      const body = await readBody(req);
      try {
        room.loadSave(JSON.parse(body.toString('utf8')));
      } catch (e) {
        return send(res, 400, { error: (e as Error).message });
      }
      autosave(room, true);
      return send(res, 200, { ok: true });
    }
    send(res, 405, { error: 'Method not allowed' });
  } catch (e) {
    if (e instanceof BoxError) return send(res, 400, { error: e.message, details: e.details });
    console.error(e);
    send(res, 500, { error: (e as Error).message });
  }
});

// ---------- WebSocket ----------

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2 * 1024 * 1024 });

wss.on('connection', (ws: WebSocket) => {
  let room: Room | null = null;
  let player: Player | null = null;
  const conn: Connection = {
    send(msg: ServerMessage) {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    },
  };

  ws.on('message', async (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return conn.send({ t: 'error', message: 'Bad message' });
    }
    try {
      if (msg.t === 'create' || msg.t === 'join') {
        if (room && player) room.detach(player, conn);
        if (msg.t === 'create') {
          let code = newRoomCode();
          while (rooms.has(code) || (await persistence.load(code))) code = newRoomCode();
          room = new Room(code);
          rooms.set(code, room);
          player = room.addPlayer(msg.nickname);
        } else {
          room = await getRoom(msg.code);
          if (!room) return conn.send({ t: 'error', message: `No room with code ${msg.code.toUpperCase()}` });
          player = room.addPlayer(msg.nickname, msg.token);
        }
        conn.send({ t: 'welcome', code: room.code, playerId: player.id, token: player.token });
        room.attach(player, conn);
        return;
      }
      if (!room || !player) return conn.send({ t: 'error', message: 'Join a room first' });
      if (msg.t === 'loadDemo') {
        if (!player.host) return conn.send({ t: 'error', message: 'Only the host can load a box' });
        const box = await loadBoxFromDir(DEMO_DIR);
        room.loadBox(box);
        autosave(room, true);
        return;
      }
      room.handle(player, msg, conn);
      autosave(room);
    } catch (e) {
      console.error(e);
      conn.send({ t: 'error', message: e instanceof BoxError ? e.message : 'Server error' });
    }
  });

  ws.on('close', () => {
    if (room && player) {
      room.detach(player, conn);
      if (![...room.players.values()].some((p) => p.conns.size)) autosave(room, true);
    }
  });
});

// Unload idle empty rooms (they stay on disk and reload when someone rejoins).
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const empty = ![...room.players.values()].some((p) => p.conns.size);
    if (empty && now - room.lastActivity > IDLE_UNLOAD_MS) {
      persistence
        .save(room)
        .then(() => rooms.delete(code))
        .catch((e) => console.error(e));
    }
  }
}, 60_000).unref();

async function shutdown() {
  await Promise.allSettled([...rooms.values()].filter((r) => r.dirty).map((r) => persistence.save(r)));
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, () => console.log(`tabletop server on http://localhost:${PORT}`));
