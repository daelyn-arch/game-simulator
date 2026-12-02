// Actions a client can request. The server validates physical legality only
// (e.g. you cannot play from someone else's hand); there are no game rules.

export type Action =
  | { type: 'move'; moves: { id: string; x: number; y: number }[] }
  | { type: 'rotate'; ids: string[]; delta: number }
  | { type: 'flip'; ids: string[] }
  | { type: 'lock'; ids: string[]; locked: boolean }
  | { type: 'draw'; deckId: string; n: number; to: 'hand' | 'table'; x?: number; y?: number }
  | { type: 'deal'; deckId: string; n: number }
  | { type: 'shuffle'; deckId: string }
  | { type: 'roll'; ids: string[] }
  | { type: 'setDie'; id: string; value: number }
  | { type: 'toHand'; ids: string[] }
  | { type: 'fromHand'; cardId: string; x: number; y: number; faceUp: boolean }
  | { type: 'toDeck'; ids: string[]; deckId: string; position: 'top' | 'bottom' }
  | { type: 'handToDeck'; cardId: string; deckId: string; position: 'top' | 'bottom' }
  | { type: 'makeDeck'; ids: string[] }
  | { type: 'spawnFromBag'; bagId: string; x: number; y: number; /** Player board to place on; omit for the map. */ board?: string | null }
  /** Take a role card: it moves beside your home system and becomes yours. */
  | { type: 'claimCard'; id: string }
  /** Put a claimed role card back where it came from. */
  | { type: 'returnCard'; id: string }
  | { type: 'toBag'; ids: string[]; bagId: string }
  | { type: 'delete'; ids: string[] }
  | { type: 'counterSet'; id: string; value: number }
  | { type: 'tokenCount'; id: string; count: number }
  | { type: 'setOwner'; ids: string[]; owner: string | null };

export type ActionType = Action['type'];
