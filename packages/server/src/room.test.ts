import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import type { ServerMessage } from '@tabletop/shared';
import { loadBoxFromDir, loadBoxFromZip, BoxError } from './box';
import { Room, type Connection } from './room';
import { Persistence } from './persistence';

const DEMO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../examples/demo-box');

function conn() {
  const msgs: ServerMessage[] = [];
  const c: Connection = { send: (m) => msgs.push(m) };
  const last = <T extends ServerMessage['t']>(t: T) =>
    [...msgs].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined;
  return { c, msgs, last };
}

async function demoRoom() {
  const room = new Room('ABCDEF');
  room.loadBox(await loadBoxFromDir(DEMO));
  const alice = room.addPlayer('Alice');
  const bob = room.addPlayer('Bob');
  const a = conn();
  const b = conn();
  room.attach(alice, a.c);
  room.attach(bob, b.c);
  room.handle(alice, { t: 'seat', seat: 'amber' }, a.c);
  room.handle(bob, { t: 'seat', seat: 'teal' }, b.c);
  return { room, alice, bob, a, b };
}

describe('demo box', () => {
  it('is valid and complete', async () => {
    const box = await loadBoxFromDir(DEMO);
    expect(box.missing).toEqual([]);
    expect(box.manifest.seats).toHaveLength(3);
  });
});

describe('box zips', () => {
  it('loads a zip with box.json in a subfolder and reports missing images', () => {
    const zip = zipSync({
      'mygame/box.json': strToU8(
        JSON.stringify({
          name: 'Zipped',
          seats: [{ id: 's', name: 'S', color: '#fff' }],
          templates: { t: { kind: 'token', image: 'a.png' } },
          decks: { d: { name: 'D', back: 'missing.png', cards: [{ name: 'x' }] } },
          setup: [{ type: 'piece', template: 't', x: 0, y: 0 }],
        }),
      ),
      'mygame/a.png': new Uint8Array([1, 2, 3]),
    });
    const box = loadBoxFromZip(zip);
    expect(box.manifest.name).toBe('Zipped');
    expect(box.assets.has('a.png')).toBe(true);
    expect(box.missing).toEqual(['missing.png']);
  });

  it('rejects bad zips with details', () => {
    expect(() => loadBoxFromZip(new Uint8Array([1, 2, 3]))).toThrow(BoxError);
    const zip = zipSync({ 'box.json': strToU8('{"name":"x"}') });
    try {
      loadBoxFromZip(zip);
      throw new Error('should fail');
    } catch (e) {
      expect(e).toBeInstanceOf(BoxError);
      expect((e as BoxError).details.join()).toMatch(/seats/);
    }
  });
});

describe('room', () => {
  it('first player is host; seats are exclusive', async () => {
    const { room, alice, bob, b } = await demoRoom();
    expect(alice.host).toBe(true);
    expect(bob.host).toBe(false);
    room.handle(bob, { t: 'seat', seat: 'amber' }, b.c);
    expect(b.last('error')?.message).toMatch(/Alice/);
    expect(bob.seat).toBe('teal');
  });

  it('sends each player only their own hand', async () => {
    const { room, alice, a, b } = await demoRoom();
    const deck = Object.values(room.state.objects).find((o) => o.kind === 'deck')!;
    room.handle(alice, { t: 'action', action: { type: 'draw', deckId: deck.id, n: 3, to: 'hand' } }, a.c);
    const va = a.last('state')!.view;
    const vb = b.last('state')!.view;
    expect(va.hand).toHaveLength(3);
    expect(vb.hand).toHaveLength(0);
    expect(vb.handCounts.amber).toBe(3);
    for (const id of va.hand) expect(JSON.stringify(vb)).not.toContain(id);
  });

  it('undoes the last change', async () => {
    const { room, alice, a } = await demoRoom();
    const counter = Object.values(room.state.objects).find((o) => o.kind === 'counter')!;
    room.handle(alice, { t: 'action', action: { type: 'counterSet', id: counter.id, value: 9 } }, a.c);
    expect((room.state.objects[counter.id] as { value: number }).value).toBe(9);
    room.handle(alice, { t: 'undo' }, a.c);
    expect((room.state.objects[counter.id] as { value: number }).value).not.toBe(9);
    room.handle(alice, { t: 'undo' }, a.c);
    room.handle(alice, { t: 'undo' }, a.c);
    expect(a.last('error')?.message).toMatch(/Nothing to undo/);
  });

  it('reports errors and peeks privately', async () => {
    const { room, alice, a, b } = await demoRoom();
    room.handle(alice, { t: 'action', action: { type: 'delete', ids: ['nope'] } }, a.c);
    expect(a.last('error')?.message).toMatch(/No such object/);
    const deck = Object.values(room.state.objects).find((o) => o.kind === 'deck')!;
    room.handle(alice, { t: 'peek', deckId: deck.id, n: 2 }, a.c);
    expect(a.last('peek')?.cards).toHaveLength(2);
    expect(b.last('peek')).toBeUndefined();
  });

  it('round-trips through saves and the persistence layer', async () => {
    const { room, alice } = await demoRoom();
    const dir = await mkdtemp(path.join(os.tmpdir(), 'tabletop-'));
    const p = new Persistence(dir);
    await p.save(room);
    const restored = await p.load('ABCDEF');
    expect(restored).not.toBeNull();
    expect(Object.keys(restored!.state.objects)).toEqual(Object.keys(room.state.objects));
    expect(restored!.assets.size).toBe(room.assets.size);
    expect(restored!.playerByToken(alice.token)?.seat).toBe('amber');

    const r2 = new Room('ZZZZZZ');
    r2.loadSave(JSON.parse(JSON.stringify(room.toSave())));
    expect(Object.keys(r2.state.objects)).toHaveLength(Object.keys(room.state.objects).length);
    expect(() => r2.loadSave({} as never)).toThrow(/Not a tabletop save/);
  });
});
