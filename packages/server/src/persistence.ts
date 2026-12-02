import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Room, type SaveFile } from './room';

interface RoomFile {
  code: string;
  seq: number;
  save: SaveFile;
  players: { id: string; token: string; nickname: string; seat: string | null; host: boolean }[];
}

export class Persistence {
  constructor(private dir: string) {}

  private file(code: string) {
    return path.join(this.dir, `${code.replace(/[^A-Z0-9]/g, '')}.json`);
  }

  async save(room: Room): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const data: RoomFile = {
      code: room.code,
      seq: room.seq,
      save: room.toSave(),
      players: [...room.players.values()].map(({ id, token, nickname, seat, host }) => ({
        id,
        token,
        nickname,
        seat,
        host,
      })),
    };
    const f = this.file(room.code);
    const tmp = `${f}.tmp`;
    await writeFile(tmp, JSON.stringify(data));
    await rename(tmp, f);
    room.dirty = 0;
  }

  async load(code: string): Promise<Room | null> {
    let text: string;
    try {
      text = await readFile(this.file(code), 'utf8');
    } catch {
      return null;
    }
    const data = JSON.parse(text) as RoomFile;
    const room = new Room(data.code);
    room.loadSave(data.save);
    // loadSave logs a "restored" line; drop it for silent restarts.
    room.state.log.pop();
    room.seq = data.seq;
    room.dirty = 0;
    for (const p of data.players) room.players.set(p.id, { ...p, conns: new Set() });
    return room;
  }
}
