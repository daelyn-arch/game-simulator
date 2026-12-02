// Core table model. The server holds a full TableState; each client receives a
// redacted TableView (see redact.ts) that never contains hidden information.

export type ObjKind = 'tile' | 'token' | 'card' | 'deck' | 'die' | 'counter' | 'zone' | 'bag';

export interface BaseObj {
  id: string;
  kind: ObjKind;
  x: number;
  y: number;
  /** Degrees. */
  rotation: number;
  z: number;
  /** Seat id that owns this piece (drawn with that seat's colour outline). */
  owner?: string;
  locked: boolean;
  label?: string;
  /**
   * Seat id whose player board this object lives on. Objects without a board
   * are on the main map. Board objects use the board's own coordinates.
   */
  board?: string;
  /** Template the object was made from (lets pieces find their supply bag). */
  template?: string;
}

export interface TileObj extends BaseObj {
  kind: 'tile';
  shape: 'hex' | 'square';
  /** Hex: centre-to-corner radius. Square: side length. */
  size: number;
  image?: string;
  color?: string;
  /** If true the tile snaps to the table grid when dropped. */
  snap: boolean;
}

export interface TokenObj extends BaseObj {
  kind: 'token';
  shape: 'circle' | 'square';
  size: number;
  image?: string;
  color?: string;
  /** Stack size shown as a ×N badge. */
  count: number;
}

export interface CardObj extends BaseObj {
  kind: 'card';
  cardId: string;
  faceUp: boolean;
  back: string;
  w: number;
  h: number;
  /** Where the card returns to when released (role cards). */
  origin?: { x: number; y: number };
}

export interface DeckObj extends BaseObj {
  kind: 'deck';
  name: string;
  /** Card ids, index 0 is the top. Hidden from clients. */
  cards: string[];
  back: string;
  faceUp: boolean;
  w: number;
  h: number;
}

export interface DieObj extends BaseObj {
  kind: 'die';
  faces: number;
  value: number;
  size: number;
  color?: string;
}

export interface CounterObj extends BaseObj {
  kind: 'counter';
  value: number;
  color?: string;
}

export interface ZoneObj extends BaseObj {
  kind: 'zone';
  w: number;
  h: number;
  color?: string;
  image?: string;
}

export interface BagObj extends BaseObj {
  kind: 'bag';
  /** Template id spawned by this bag. */
  template: string;
  /** null = infinite supply. */
  remaining: number | null;
  size: number;
  color?: string;
  image?: string;
}

export type TableObject =
  | TileObj
  | TokenObj
  | CardObj
  | DeckObj
  | DieObj
  | CounterObj
  | ZoneObj
  | BagObj;

/** Image strings are either absolute URLs or paths into the loaded box (resolved by the client). */
export interface CardDef {
  name?: string;
  text?: string;
  front?: string;
  back: string;
  /** Background colour used when there is no front image. */
  color?: string;
  /** Number used for turn order (lowest goes first). */
  order?: number;
}

/** A spawnable object description (from a box manifest). */
export type ObjectTemplate =
  | ({ kind: 'token' } & Partial<Omit<TokenObj, 'id' | 'kind' | 'x' | 'y' | 'z'>>)
  | ({ kind: 'tile' } & Partial<Omit<TileObj, 'id' | 'kind' | 'x' | 'y' | 'z'>>)
  | ({ kind: 'die' } & Partial<Omit<DieObj, 'id' | 'kind' | 'x' | 'y' | 'z'>>)
  | ({ kind: 'counter' } & Partial<Omit<CounterObj, 'id' | 'kind' | 'x' | 'y' | 'z'>>);

export interface Seat {
  id: string;
  name: string;
  color: string;
  /** Hex of this seat's home system; claimed role cards sit beside it. */
  home?: { q: number; r: number };
}

export interface GridSpec {
  type: 'hex';
  /** Centre-to-corner radius of a grid hex. */
  size: number;
  orientation: 'pointy' | 'flat';
  originX: number;
  originY: number;
}

export interface LogEntry {
  seq: number;
  time: number;
  text: string;
}

export interface TableState {
  boxName: string | null;
  grid: GridSpec | null;
  seats: Seat[];
  objects: Record<string, TableObject>;
  cards: Record<string, CardDef>;
  templates: Record<string, ObjectTemplate>;
  /** seatId -> card ids in hand. */
  hands: Record<string, string[]>;
  nextZ: number;
  log: LogEntry[];
}

// ---------- Redacted client view ----------

export interface DeckView extends Omit<DeckObj, 'cards'> {
  count: number;
  /** Top card id, only present when the deck is face up. */
  top?: string;
}

export type ObjectView = Exclude<TableObject, DeckObj> | DeckView;

export interface TableView {
  boxName: string | null;
  grid: GridSpec | null;
  seats: Seat[];
  objects: Record<string, ObjectView>;
  /** Only cards whose fronts this viewer may see. */
  cards: Record<string, CardDef>;
  templates: Record<string, ObjectTemplate>;
  /** The viewer's own hand (empty for spectators). */
  hand: string[];
  /** Hand sizes for every seat. */
  handCounts: Record<string, number>;
  log: LogEntry[];
}

export interface PlayerInfo {
  id: string;
  nickname: string;
  seat: string | null;
  connected: boolean;
  host: boolean;
}
