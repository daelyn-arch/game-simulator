import type { Action } from './actions';
import type { CardDef, PlayerInfo, TableView } from './types';

export type ClientMessage =
  | { t: 'create'; nickname: string }
  | { t: 'join'; code: string; nickname: string; token?: string }
  | { t: 'seat'; seat: string | null }
  | { t: 'action'; action: Action; clientSeq?: number }
  | { t: 'undo' }
  | { t: 'ping'; x: number; y: number }
  | { t: 'peek'; deckId: string; n: number }
  | { t: 'loadDemo' };

export type ServerMessage =
  | { t: 'welcome'; code: string; playerId: string; token: string }
  | { t: 'state'; seq: number; view: TableView; players: PlayerInfo[]; you: string }
  | { t: 'error'; message: string; clientSeq?: number }
  | { t: 'ping'; x: number; y: number; color: string; nickname: string }
  | { t: 'peek'; deckName: string; cards: CardDef[] };
