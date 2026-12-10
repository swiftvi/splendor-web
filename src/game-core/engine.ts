import { OFFICIAL_CARDS } from './data/cards';
import { OFFICIAL_NOBLES } from './data/nobles';
import {
  CardTier,
  DevelopmentCard,
  GEM_COLORS,
  GEM_META,
  GameAction,
  GameEvent,
  GameState,
  GemColor,
  GemCounts,
  NobleTile,
  PaymentBreakdown,
  PlayerConfig,
  PlayerState,
  TOKEN_COLORS,
  TokenCounts,
  createEmptyGemCounts,
  createEmptyTokenCounts,
} from './types';

export const MAX_TOKENS = 10;
export const MAX_RESERVED_CARDS = 3;
export const WINNING_POINTS = 15;
export const MIN_WINNING_POINTS = 5;
export const MAX_WINNING_POINTS = 30;
export const WINNING_POINTS_PRESETS = [10, 15, 20, 25] as const;
export const BOARD_SLOTS_PER_TIER = 4;

export function clampWinningPoints(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return WINNING_POINTS;
  }
  return Math.max(
    MIN_WINNING_POINTS,
    Math.min(MAX_WINNING_POINTS, Math.round(raw)),
  );
}

/** Ultra-fast 32-bit FNV-1a checksum (~2us) for deterministic delta-sync verification */
export function computeGameStateHash(state: GameState): number {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h ^= n & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (n >>> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
  };
  mix(state.seq);
  mix(state.round);
  mix(state.currentPlayerIndex);
  mix(state.winningPoints);
  mix(state.phase.charCodeAt(0));
  mix(state.finalRound ? 1 : 0);
  for (const c of TOKEN_COLORS) {
    mix(state.bank[c]);
  }
  for (const p of state.players) {
    for (const c of TOKEN_COLORS) {
      mix(p.tokens[c]);
    }
    mix(p.cards.length);
    mix(p.reserved.length);
    mix(p.nobles.length);
  }
  for (const tier of [1, 2, 3] as CardTier[]) {
    mix(state.decks[tier].length);
    for (const card of state.board[tier]) {
      mix(card ? card.id.charCodeAt(card.id.length - 1) + card.points * 31 : 0);
    }
  }
  mix(state.nobles.length);
  return h >>> 0;
}

function rotl32(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

function splitMix32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 16), 0x21f0aaad) >>> 0;
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97) >>> 0;
    return (t ^ (t >>> 15)) >>> 0;
  };
}

/**
 * 128-bit xoshiro128** PRNG with rejection-sampled unbiased integer draw `nextInt(bound)`.
 * - Unseeded games pull 128 bits of hardware CSPRNG entropy (`crypto.getRandomValues`)
 *   so same-millisecond matches never collide and deals are cryptographically unpredictable.
 * - Seeded games expand `seed` via 4 SplitMix32 rounds for 100% deterministic replays & tests.
 */
function createUnbiasedIntRng(seed?: number): (bound: number) => number {
  let s0: number;
  let s1: number;
  let s2: number;
  let s3: number;

  if (typeof seed === 'number' && Number.isFinite(seed)) {
    const sm = splitMix32(seed | 0);
    s0 = sm();
    s1 = sm();
    s2 = sm();
    s3 = sm();
  } else if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const words = new Uint32Array(4);
    globalThis.crypto.getRandomValues(words);
    [s0, s1, s2, s3] = words;
  } else {
    const sm = splitMix32((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
    s0 = sm();
    s1 = sm();
    s2 = sm();
    s3 = sm();
  }

  if ((s0 | s1 | s2 | s3) === 0) {
    s0 = 0x9e3779b9;
  }

  const nextUint32 = (): number => {
    const res = Math.imul(rotl32(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    s2 = (s2 ^ s0) >>> 0;
    s3 = (s3 ^ s1) >>> 0;
    s1 = (s1 ^ s2) >>> 0;
    s0 = (s0 ^ s3) >>> 0;
    s2 = (s2 ^ t) >>> 0;
    s3 = rotl32(s3, 11);
    return res;
  };

  return (bound: number): number => {
    if (bound <= 1) return 0;
    const limit = Math.floor(0x100000000 / bound) * bound;
    let r = nextUint32();
    while (r >= limit) {
      r = nextUint32();
    }
    return r % bound;
  };
}

/** Unbiased Fisher-Yates uniform permutation (zero modulo bias) */
function shuffle<T>(items: readonly T[], nextInt: (bound: number) => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = nextInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function getInitialGemBankCount(playerCount: number): number {
  if (playerCount <= 2) return 4;
  if (playerCount === 3) return 5;
  return 7;
}

export function getPlayerBonuses(player: PlayerState): GemCounts {
  const bonuses = createEmptyGemCounts();
  for (const card of player.cards) {
    bonuses[card.bonus] += 1;
  }
  return bonuses;
}

export function getPlayerPoints(player: PlayerState): number {
  let pts = 0;
  for (const card of player.cards) pts += card.points;
  for (const noble of player.nobles) pts += noble.points;
  return pts;
}

export function getTotalTokens(tokens: Partial<TokenCounts>): number {
  let sum = 0;
  for (const color of TOKEN_COLORS) {
    sum += tokens[color] ?? 0;
  }
  return sum;
}

export function calculateCardPayment(
  player: PlayerState,
  card: DevelopmentCard,
): PaymentBreakdown {
  const bonuses = getPlayerBonuses(player);
  const payment = createEmptyTokenCounts();
  const effectiveCost = createEmptyGemCounts();
  let goldNeeded = 0;

  for (const color of GEM_COLORS) {
    const afterDiscount = Math.max(0, card.cost[color] - bonuses[color]);
    effectiveCost[color] = afterDiscount;
    const paidFromGem = Math.min(player.tokens[color], afterDiscount);
    payment[color] = paidFromGem;
    goldNeeded += afterDiscount - paidFromGem;
  }

  const canAfford = player.tokens.gold >= goldNeeded;
  payment.gold = canAfford ? goldNeeded : player.tokens.gold;
  const shortfall = Math.max(0, goldNeeded - player.tokens.gold);

  return {
    canAfford,
    payment,
    effectiveCost,
    goldNeeded,
    shortfall,
  };
}

export function getEligibleNobles(
  nobles: readonly NobleTile[],
  player: PlayerState,
): NobleTile[] {
  const bonuses = getPlayerBonuses(player);
  return nobles.filter((noble) =>
    GEM_COLORS.every((color) => bonuses[color] >= noble.requirements[color]),
  );
}

export function getAvailableGemColorsCount(bank: TokenCounts): number {
  let count = 0;
  for (const color of GEM_COLORS) {
    if (bank[color] > 0) count += 1;
  }
  return count;
}

export function validateTakeTokens(
  state: GameState,
  selection: Partial<Record<GemColor, number>>,
): { valid: boolean; reason?: string } {
  if (state.phase !== 'MAIN_ACTION') {
    return { valid: false, reason: '当前阶段不能拿取宝石筹码' };
  }

  const entries = GEM_COLORS.map((c) => [c, selection[c] ?? 0] as const).filter(
    ([, count]) => count > 0,
  );

  for (const color of GEM_COLORS) {
    const n = selection[color] ?? 0;
    if (!Number.isInteger(n) || n < 0) {
      return { valid: false, reason: '筹码数量无效' };
    }
  }

  if (entries.length === 0) {
    return { valid: false, reason: '请至少选择 1 枚宝石筹码' };
  }

  // Case 1: Take 2 of the same color (requires >= 4 in bank)
  if (entries.length === 1 && entries[0][1] === 2) {
    const [color] = entries[0];
    if (state.bank[color] < 4) {
      return {
        valid: false,
        reason: `拿取 2 枚同色${GEM_META[color].label}需要银行至少剩余 4 枚`,
      };
    }
    return { valid: true };
  }

  // Case 2: Take up to 3 distinct colors (1 each)
  if (entries.some(([, count]) => count !== 1)) {
    return { valid: false, reason: '只能拿取 3 枚不同色或 2 枚同色筹码' };
  }

  const availableDistinct = getAvailableGemColorsCount(state.bank);
  const requiredDistinct = Math.min(3, availableDistinct);

  if (entries.length > 3) {
    return { valid: false, reason: '每回合最多拿取 3 枚不同色宝石' };
  }

  if (entries.length !== requiredDistinct) {
    return {
      valid: false,
      reason: `请选择 ${requiredDistinct} 枚不同色宝石，或 2 枚同色宝石`,
    };
  }

  for (const [color, count] of entries) {
    if (state.bank[color] < count) {
      return { valid: false, reason: `${GEM_META[color].label}库存不足` };
    }
  }

  return { valid: true };
}

export function canPlayerReserve(state: GameState, playerIndex = state.currentPlayerIndex): boolean {
  if (state.phase !== 'MAIN_ACTION') return false;
  return state.players[playerIndex].reserved.length < MAX_RESERVED_CARDS;
}

/**
 * Official Space Cowboys Splendor rule:
 * - Cards reserved from the face-up center board remain public information.
 * - Cards drawn blindly from the top of a tier deck are kept secret ("without showing it to the other players")
 *   so opponents only see the deck tier back, never the card face.
 */
export function isReservedCardBlind(
  player: Pick<PlayerState, 'reservedBlindIds'>,
  cardId: string,
): boolean {
  return Boolean(player.reservedBlindIds?.includes(cardId));
}

export function hasAnyLegalMainAction(state: GameState): boolean {
  if (state.phase !== 'MAIN_ACTION') return false;
  const player = state.players[state.currentPlayerIndex];

  // Can take any gem token?
  if (getAvailableGemColorsCount(state.bank) > 0) return true;

  // Can reserve?
  if (player.reserved.length < MAX_RESERVED_CARDS) {
    const tiers: CardTier[] = [1, 2, 3];
    for (const tier of tiers) {
      if (state.decks[tier].length > 0) return true;
      if (state.board[tier].some((c) => c !== null)) return true;
    }
  }

  // Can buy any board or reserved card?
  for (const card of player.reserved) {
    if (calculateCardPayment(player, card).canAfford) return true;
  }
  const tiers: CardTier[] = [1, 2, 3];
  for (const tier of tiers) {
    for (const card of state.board[tier]) {
      if (card && calculateCardPayment(player, card).canAfford) return true;
    }
  }

  return false;
}

export interface CreateGameOptions {
  players: PlayerConfig[];
  seed?: number;
  winningPoints?: number;
}

export function createGame(options: CreateGameOptions): GameState {
  const { players: playerConfigs } = options;
  if (playerConfigs.length < 2 || playerConfigs.length > 4) {
    throw new Error('《璀璨宝石》仅支持 2 至 4 名玩家');
  }

  const winningPoints = clampWinningPoints(options.winningPoints);
  const nextInt = createUnbiasedIntRng(options.seed);

  const gemCount = getInitialGemBankCount(playerConfigs.length);
  const bank: TokenCounts = {
    white: gemCount,
    blue: gemCount,
    green: gemCount,
    red: gemCount,
    black: gemCount,
    gold: 5,
  };

  const deck1 = shuffle(OFFICIAL_CARDS[1], nextInt);
  const deck2 = shuffle(OFFICIAL_CARDS[2], nextInt);
  const deck3 = shuffle(OFFICIAL_CARDS[3], nextInt);

  const dealRow = (deck: DevelopmentCard[]): (DevelopmentCard | null)[] => {
    const row: (DevelopmentCard | null)[] = [];
    for (let i = 0; i < BOARD_SLOTS_PER_TIER; i++) {
      row.push(deck.pop() ?? null);
    }
    return row;
  };

  const board: Record<CardTier, (DevelopmentCard | null)[]> = {
    1: dealRow(deck1),
    2: dealRow(deck2),
    3: dealRow(deck3),
  };

  const nobles = shuffle(OFFICIAL_NOBLES, nextInt).slice(0, playerConfigs.length + 1);

  const players: PlayerState[] = playerConfigs.map((cfg) => ({
    id: cfg.id,
    name: cfg.name,
    type: cfg.type,
    tokens: createEmptyTokenCounts(),
    cards: [],
    reserved: [],
    reservedBlindIds: [],
    nobles: [],
  }));

  return {
    players,
    currentPlayerIndex: 0,
    round: 1,
    phase: 'MAIN_ACTION',
    winningPoints,
    bank,
    decks: { 1: deck1, 2: deck2, 3: deck3 },
    board,
    nobles,
    eligibleNobleIds: [],
    finalRound: false,
    winnerIds: [],
    consecutivePasses: 0,
    lastEvents: [],
    actionLog: [
      `对局开始（${players.length} 人局），率先达到 ${winningPoints} 声望触发终局。`,
    ],
    seq: 0,
  };
}

function cloneState(state: GameState): GameState {
  return {
    ...state,
    bank: { ...state.bank },
    players: state.players.map((p) => ({
      ...p,
      tokens: { ...p.tokens },
      cards: [...p.cards],
      reserved: [...p.reserved],
      reservedBlindIds: [...(p.reservedBlindIds ?? [])],
      nobles: [...p.nobles],
    })),
    decks: {
      1: [...state.decks[1]],
      2: [...state.decks[2]],
      3: [...state.decks[3]],
    },
    board: {
      1: [...state.board[1]],
      2: [...state.board[2]],
      3: [...state.board[3]],
    },
    nobles: [...state.nobles],
    eligibleNobleIds: [...state.eligibleNobleIds],
    winnerIds: [...state.winnerIds],
    lastEvents: [],
    actionLog: [...state.actionLog],
  };
}

function formatTokenSummary(tokens: Partial<TokenCounts>): string {
  const parts: string[] = [];
  for (const c of TOKEN_COLORS) {
    const n = tokens[c] ?? 0;
    if (n > 0) parts.push(`${GEM_META[c].label}×${n}`);
  }
  return parts.join('、');
}

function pushLog(state: GameState, message: string): void {
  state.actionLog.push(message);
  if (state.actionLog.length > 40) {
    state.actionLog = state.actionLog.slice(-40);
  }
}

function finalizeTurnOrNobles(state: GameState, events: GameEvent[]): GameState {
  const player = state.players[state.currentPlayerIndex];

  // Check if player exceeds 10 tokens
  if (getTotalTokens(player.tokens) > MAX_TOKENS) {
    state.phase = 'DISCARD_TOKENS';
    state.lastEvents = events;
    return state;
  }

  // Check eligible nobles (max 1 per turn)
  const eligible = getEligibleNobles(state.nobles, player);
  if (eligible.length === 1) {
    const noble = eligible[0];
    state.nobles = state.nobles.filter((n) => n.id !== noble.id);
    player.nobles.push(noble);
    events.push({ type: 'NOBLE_VISITED', playerId: player.id, noble });
    pushLog(state, `${player.name} 赢得贵族「${noble.name}」拜访 (+${noble.points} 声望)！`);
  } else if (eligible.length > 1) {
    state.phase = 'CHOOSE_NOBLE';
    state.eligibleNobleIds = eligible.map((n) => n.id);
    state.lastEvents = events;
    return state;
  }

  return advanceTurn(state, events);
}

function advanceTurn(state: GameState, events: GameEvent[]): GameState {
  const player = state.players[state.currentPlayerIndex];
  const points = getPlayerPoints(player);

  if (!state.finalRound && points >= state.winningPoints) {
    state.finalRound = true;
    events.push({ type: 'FINAL_ROUND_TRIGGERED', playerId: player.id });
    pushLog(
      state,
      `${player.name} 达到 ${points} 声望（目标 ${state.winningPoints}），触发最后一轮！本轮结束后结算胜负。`,
    );
  }

  const isLastPlayerInRound =
    state.currentPlayerIndex === state.players.length - 1;

  if (state.finalRound && isLastPlayerInRound) {
    state.phase = 'GAME_OVER';
    state.eligibleNobleIds = [];
    state.winnerIds = computeWinnerIds(state.players);
    events.push({ type: 'GAME_FINISHED', winnerIds: state.winnerIds });
    const winnerNames = state.players
      .filter((p) => state.winnerIds.includes(p.id))
      .map((p) => p.name)
      .join('、');
    pushLog(state, `对局结束！获胜者：${winnerNames}！`);
    state.lastEvents = events;
    return state;
  }

  state.phase = 'MAIN_ACTION';
  state.eligibleNobleIds = [];
  if (isLastPlayerInRound) {
    state.currentPlayerIndex = 0;
    state.round += 1;
  } else {
    state.currentPlayerIndex += 1;
  }

  state.lastEvents = events;
  return state;
}

export function computeWinnerIds(players: readonly PlayerState[]): string[] {
  let bestPoints = -1;
  let fewestCards = Infinity;
  let winners: string[] = [];

  for (const player of players) {
    const pts = getPlayerPoints(player);
    const cards = player.cards.length;
    if (pts > bestPoints || (pts === bestPoints && cards < fewestCards)) {
      bestPoints = pts;
      fewestCards = cards;
      winners = [player.id];
    } else if (pts === bestPoints && cards === fewestCards) {
      winners.push(player.id);
    }
  }
  return winners;
}

export function applyAction(state: GameState, action: GameAction): GameState {
  if (state.phase === 'GAME_OVER') {
    throw new Error('对局已结束');
  }

  const next = cloneState(state);
  next.seq = state.seq + 1;
  if (action.type !== 'PASS_TURN') {
    next.consecutivePasses = 0;
  }
  const player = next.players[next.currentPlayerIndex];
  const events: GameEvent[] = [];

  switch (action.type) {
    case 'TAKE_TOKENS': {
      const check = validateTakeTokens(state, action.tokens);
      if (!check.valid) throw new Error(check.reason ?? '拿取筹码不合法');

      const taken: Partial<TokenCounts> = {};
      for (const color of GEM_COLORS) {
        const amount = action.tokens[color] ?? 0;
        if (amount > 0) {
          next.bank[color] -= amount;
          player.tokens[color] += amount;
          taken[color] = amount;
        }
      }

      events.push({ type: 'TOKENS_TAKEN', playerId: player.id, tokens: taken });
      pushLog(next, `${player.name} 拿取了 ${formatTokenSummary(taken)}`);
      return finalizeTurnOrNobles(next, events);
    }

    case 'RESERVE_BOARD_CARD': {
      if (!canPlayerReserve(state)) {
        throw new Error(`最多只能预留 ${MAX_RESERVED_CARDS} 张发展卡`);
      }
      const card = next.board[action.tier][action.slotIndex];
      if (!card) throw new Error('该卡位没有可预留的发展卡');

      player.reserved.push(card);
      next.board[action.tier][action.slotIndex] =
        next.decks[action.tier].pop() ?? null;

      let receivedGold = false;
      if (next.bank.gold > 0) {
        next.bank.gold -= 1;
        player.tokens.gold += 1;
        receivedGold = true;
      }

      events.push({
        type: 'CARD_RESERVED',
        playerId: player.id,
        card,
        fromDeck: false,
        slotIndex: action.slotIndex,
        receivedGold,
      });
      pushLog(
        next,
        `${player.name} 预留了 ${card.tier} 阶${GEM_META[card.bonus].label}卡${receivedGold ? '并获得 1 枚黄金' : ''}`,
      );
      return finalizeTurnOrNobles(next, events);
    }

    case 'RESERVE_DECK_CARD': {
      if (!canPlayerReserve(state)) {
        throw new Error(`最多只能预留 ${MAX_RESERVED_CARDS} 张发展卡`);
      }
      const card = next.decks[action.tier].pop();
      if (!card) throw new Error(`${action.tier} 阶牌库已空`);

      player.reserved.push(card);
      player.reservedBlindIds = [...(player.reservedBlindIds ?? []), card.id];
      let receivedGold = false;
      if (next.bank.gold > 0) {
        next.bank.gold -= 1;
        player.tokens.gold += 1;
        receivedGold = true;
      }

      events.push({
        type: 'CARD_RESERVED',
        playerId: player.id,
        card,
        fromDeck: true,
        receivedGold,
      });
      pushLog(
        next,
        `${player.name} 从 ${action.tier} 阶牌库盲抽预留 1 张卡${receivedGold ? '并获得 1 枚黄金' : ''}`,
      );
      return finalizeTurnOrNobles(next, events);
    }

    case 'BUY_BOARD_CARD': {
      if (state.phase !== 'MAIN_ACTION') {
        throw new Error('当前阶段不能购买发展卡');
      }
      const card = next.board[action.tier][action.slotIndex];
      if (!card) throw new Error('该卡位没有发展卡');

      const breakdown = calculateCardPayment(player, card);
      if (!breakdown.canAfford) throw new Error('宝石筹码不足，无法购买该发展卡');

      for (const color of TOKEN_COLORS) {
        player.tokens[color] -= breakdown.payment[color];
        next.bank[color] += breakdown.payment[color];
      }
      player.cards.push(card);
      next.board[action.tier][action.slotIndex] =
        next.decks[action.tier].pop() ?? null;

      events.push({
        type: 'CARD_PURCHASED',
        playerId: player.id,
        card,
        fromReserved: false,
        slotIndex: action.slotIndex,
        paid: breakdown.payment,
      });
      pushLog(
        next,
        `${player.name} 购买了 ${card.tier} 阶${GEM_META[card.bonus].label}卡${card.points > 0 ? ` (+${card.points} 声望)` : ''}`,
      );
      return finalizeTurnOrNobles(next, events);
    }

    case 'BUY_RESERVED_CARD': {
      if (state.phase !== 'MAIN_ACTION') {
        throw new Error('当前阶段不能购买发展卡');
      }
      const idx = player.reserved.findIndex((c) => c.id === action.cardId);
      if (idx === -1) throw new Error('未在预留区找到该发展卡');
      const card = player.reserved[idx];

      const breakdown = calculateCardPayment(player, card);
      if (!breakdown.canAfford) throw new Error('宝石筹码不足，无法购买该预留卡');

      for (const color of TOKEN_COLORS) {
        player.tokens[color] -= breakdown.payment[color];
        next.bank[color] += breakdown.payment[color];
      }
      player.reserved.splice(idx, 1);
      if (player.reservedBlindIds?.length) {
        player.reservedBlindIds = player.reservedBlindIds.filter(
          (id) => id !== card.id,
        );
      }
      player.cards.push(card);

      events.push({
        type: 'CARD_PURCHASED',
        playerId: player.id,
        card,
        fromReserved: true,
        paid: breakdown.payment,
      });
      pushLog(
        next,
        `${player.name} 购买了预留的 ${card.tier} 阶${GEM_META[card.bonus].label}卡${card.points > 0 ? ` (+${card.points} 声望)` : ''}`,
      );
      return finalizeTurnOrNobles(next, events);
    }

    case 'DISCARD_TOKENS': {
      if (state.phase !== 'DISCARD_TOKENS') {
        throw new Error('当前不需要弃置筹码');
      }
      const currentTotal = getTotalTokens(player.tokens);
      const excess = currentTotal - MAX_TOKENS;
      const discardTotal = getTotalTokens(action.tokens);

      if (discardTotal !== excess) {
        throw new Error(`需要弃置恰好 ${excess} 枚筹码以保持上限 ${MAX_TOKENS} 枚`);
      }

      const discarded: Partial<TokenCounts> = {};
      for (const color of TOKEN_COLORS) {
        const n = action.tokens[color] ?? 0;
        if (!Number.isInteger(n) || n < 0 || n > player.tokens[color]) {
          throw new Error(`${GEM_META[color].label}弃置数量不合法`);
        }
        if (n > 0) {
          player.tokens[color] -= n;
          next.bank[color] += n;
          discarded[color] = n;
        }
      }

      events.push({
        type: 'TOKENS_DISCARDED',
        playerId: player.id,
        tokens: discarded,
      });
      pushLog(next, `${player.name} 弃置了 ${formatTokenSummary(discarded)}`);
      return finalizeTurnOrNobles(next, events);
    }

    case 'CHOOSE_NOBLE': {
      if (state.phase !== 'CHOOSE_NOBLE') {
        throw new Error('当前阶段不能选择贵族');
      }
      if (!next.eligibleNobleIds.includes(action.nobleId)) {
        throw new Error('该贵族不在可选列表中');
      }
      const nobleIdx = next.nobles.findIndex((n) => n.id === action.nobleId);
      if (nobleIdx === -1) throw new Error('未找到该贵族');

      const [noble] = next.nobles.splice(nobleIdx, 1);
      player.nobles.push(noble);
      events.push({ type: 'NOBLE_VISITED', playerId: player.id, noble });
      pushLog(next, `${player.name} 选择了贵族「${noble.name}」拜访 (+${noble.points} 声望)！`);
      return advanceTurn(next, events);
    }

    case 'PASS_TURN': {
      if (state.phase !== 'MAIN_ACTION' || hasAnyLegalMainAction(state)) {
        throw new Error('存在可执行操作时不能跳过回合');
      }
      next.consecutivePasses = (state.consecutivePasses ?? 0) + 1;
      pushLog(next, `${player.name} 无可用操作，跳过回合`);
      const afterPass = finalizeTurnOrNobles(next, events);
      if (
        afterPass.phase === 'MAIN_ACTION' &&
        (afterPass.consecutivePasses ?? 0) >= afterPass.players.length
      ) {
        afterPass.phase = 'GAME_OVER';
        afterPass.eligibleNobleIds = [];
        afterPass.winnerIds = computeWinnerIds(afterPass.players);
        const finishEvent: GameEvent = {
          type: 'GAME_FINISHED',
          winnerIds: afterPass.winnerIds,
        };
        afterPass.lastEvents = [...afterPass.lastEvents, finishEvent];
        const winnerNames = afterPass.players
          .filter((p) => afterPass.winnerIds.includes(p.id))
          .map((p) => p.name)
          .join('、');
        pushLog(afterPass, `全员无可执行操作，提前结算胜负！获胜者：${winnerNames}！`);
      }
      return afterPass;
    }
  }
}
