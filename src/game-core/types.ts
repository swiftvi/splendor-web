export type GemColor = 'white' | 'blue' | 'green' | 'red' | 'black';
export type TokenColor = GemColor | 'gold';
export type CardTier = 1 | 2 | 3;

export const GEM_COLORS: readonly GemColor[] = [
  'white',
  'blue',
  'green',
  'red',
  'black',
] as const;

export const TOKEN_COLORS: readonly TokenColor[] = [
  'white',
  'blue',
  'green',
  'red',
  'black',
  'gold',
] as const;

export type GemCounts = Record<GemColor, number>;
export type TokenCounts = Record<TokenColor, number>;

export interface GemVisualMeta {
  color: TokenColor;
  label: string;
  shortLabel: string;
  english: string;
  hex: string;
  lightHex: string;
  darkHex: string;
  rimHex: string;
  textHex: string;
}

export const GEM_META: Record<TokenColor, GemVisualMeta> = {
  white: {
    color: 'white',
    label: '钻石',
    shortLabel: '钻',
    english: 'Diamond',
    hex: '#eef4fa',
    lightHex: '#ffffff',
    darkHex: '#9cb0c4',
    rimHex: '#cbd9e8',
    textHex: '#0f172a',
  },
  blue: {
    color: 'blue',
    label: '蓝宝石',
    shortLabel: '蓝',
    english: 'Sapphire',
    hex: '#2563eb',
    lightHex: '#60a5fa',
    darkHex: '#17367d',
    rimHex: '#93c5fd',
    textHex: '#ffffff',
  },
  green: {
    color: 'green',
    label: '祖母绿',
    shortLabel: '绿',
    english: 'Emerald',
    hex: '#10945a',
    lightHex: '#34d399',
    darkHex: '#074f30',
    rimHex: '#6ee7b7',
    textHex: '#ffffff',
  },
  red: {
    color: 'red',
    label: '红宝石',
    shortLabel: '红',
    english: 'Ruby',
    hex: '#cf253a',
    lightHex: '#fb7185',
    darkHex: '#73101e',
    rimHex: '#fda4af',
    textHex: '#ffffff',
  },
  black: {
    color: 'black',
    label: '黑玛瑙',
    shortLabel: '黑',
    english: 'Onyx',
    hex: '#2d2a32',
    lightHex: '#645e6e',
    darkHex: '#121016',
    rimHex: '#9e95ad',
    textHex: '#f8fafc',
  },
  gold: {
    color: 'gold',
    label: '黄金',
    shortLabel: '金',
    english: 'Gold',
    hex: '#e4b43a',
    lightHex: '#fde073',
    darkHex: '#8c6311',
    rimHex: '#fef08a',
    textHex: '#1e1605',
  },
};

export interface DevelopmentCard {
  id: string;
  tier: CardTier;
  bonus: GemColor;
  points: number;
  cost: GemCounts;
  artVariant: number;
}

export interface NobleTile {
  id: string;
  name: string;
  title: string;
  points: number;
  requirements: GemCounts;
  crestVariant: number;
}

export type PlayerType = 'human' | 'ai';

export interface PlayerConfig {
  id: string;
  name: string;
  type: PlayerType;
}

export interface PlayerState {
  id: string;
  name: string;
  type: PlayerType;
  tokens: TokenCounts;
  cards: DevelopmentCard[];
  reserved: DevelopmentCard[];
  /** Card IDs reserved blindly from a face-down tier deck (secret to opponents per official Splendor rules). */
  reservedBlindIds?: string[];
  nobles: NobleTile[];
}

export type TurnPhase =
  | 'MAIN_ACTION'
  | 'DISCARD_TOKENS'
  | 'CHOOSE_NOBLE'
  | 'GAME_OVER';

export type GameAction =
  | { type: 'TAKE_TOKENS'; tokens: Partial<Record<GemColor, number>> }
  | { type: 'RESERVE_BOARD_CARD'; tier: CardTier; slotIndex: number }
  | { type: 'RESERVE_DECK_CARD'; tier: CardTier }
  | { type: 'BUY_BOARD_CARD'; tier: CardTier; slotIndex: number }
  | { type: 'BUY_RESERVED_CARD'; cardId: string }
  | { type: 'DISCARD_TOKENS'; tokens: Partial<TokenCounts> }
  | { type: 'CHOOSE_NOBLE'; nobleId: string }
  | { type: 'PASS_TURN' };

export type GameEvent =
  | { type: 'TOKENS_TAKEN'; playerId: string; tokens: Partial<TokenCounts> }
  | { type: 'TOKENS_DISCARDED'; playerId: string; tokens: Partial<TokenCounts> }
  | {
      type: 'CARD_PURCHASED';
      playerId: string;
      card: DevelopmentCard;
      fromReserved: boolean;
      slotIndex?: number;
      paid: TokenCounts;
    }
  | {
      type: 'CARD_RESERVED';
      playerId: string;
      card: DevelopmentCard;
      fromDeck: boolean;
      slotIndex?: number;
      receivedGold: boolean;
    }
  | { type: 'NOBLE_VISITED'; playerId: string; noble: NobleTile }
  | { type: 'FINAL_ROUND_TRIGGERED'; playerId: string }
  | { type: 'GAME_FINISHED'; winnerIds: string[] };

export interface GameState {
  players: PlayerState[];
  currentPlayerIndex: number;
  round: number;
  phase: TurnPhase;
  winningPoints: number;
  bank: TokenCounts;
  decks: Record<CardTier, DevelopmentCard[]>;
  board: Record<CardTier, (DevelopmentCard | null)[]>;
  nobles: NobleTile[];
  eligibleNobleIds: string[];
  finalRound: boolean;
  winnerIds: string[];
  /** Number of consecutive forced PASS_TURN actions (ends match cleanly on full-table deadlock). */
  consecutivePasses?: number;
  lastEvents: GameEvent[];
  actionLog: string[];
  seq: number;
}

export interface PaymentBreakdown {
  canAfford: boolean;
  payment: TokenCounts;
  effectiveCost: GemCounts;
  goldNeeded: number;
  shortfall: number;
}

export function createEmptyGemCounts(): GemCounts {
  return { white: 0, blue: 0, green: 0, red: 0, black: 0 };
}

export function createEmptyTokenCounts(): TokenCounts {
  return { white: 0, blue: 0, green: 0, red: 0, black: 0, gold: 0 };
}
