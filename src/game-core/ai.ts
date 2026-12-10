import {
  MAX_RESERVED_CARDS,
  MAX_TOKENS,
  calculateCardPayment,
  getAvailableGemColorsCount,
  getPlayerBonuses,
  getPlayerPoints,
  getTotalTokens,
  hasAnyLegalMainAction,
} from './engine';
import {
  CardTier,
  DevelopmentCard,
  GEM_COLORS,
  GameAction,
  GameState,
  GemColor,
  PlayerState,
  TOKEN_COLORS,
  TokenColor,
  TokenCounts,
} from './types';

function scoreCardDesirability(
  state: GameState,
  player: PlayerState,
  card: DevelopmentCard,
): number {
  const bonuses = getPlayerBonuses(player);
  const currentPts = getPlayerPoints(player);
  let score = card.points * 5.2;

  // Winning move gets huge priority
  if (currentPts + card.points >= state.winningPoints) {
    score += 40;
  }

  // Bonus value (more valuable early-to-mid game)
  const engineFactor = Math.max(0.8, 3.2 - player.cards.length * 0.22);
  score += engineFactor;

  // Noble synergy
  for (const noble of state.nobles) {
    const req = noble.requirements[card.bonus];
    if (req > 0 && bonuses[card.bonus] < req) {
      const remainingTotal = GEM_COLORS.reduce(
        (acc, c) => acc + Math.max(0, noble.requirements[c] - bonuses[c]),
        0,
      );
      if (remainingTotal === 1) {
        score += 18; // Immediately unlocks noble!
      } else {
        score += 4.5 / Math.max(1, remainingTotal - 1);
      }
    }
  }

  return score;
}

function chooseBestDiscard(state: GameState, player: PlayerState): GameAction {
  const excess = getTotalTokens(player.tokens) - MAX_TOKENS;
  const need: Record<GemColor, number> = {
    white: 0,
    blue: 0,
    green: 0,
    red: 0,
    black: 0,
  };

  // Value tokens needed for reserved cards or near-affordable board cards
  const candidateCards: DevelopmentCard[] = [...player.reserved];
  for (const tier of [1, 2, 3] as CardTier[]) {
    for (const c of state.board[tier]) {
      if (c) candidateCards.push(c);
    }
  }

  for (const card of candidateCards) {
    const bd = calculateCardPayment(player, card);
    if (bd.shortfall <= 3) {
      const weight = player.reserved.some((r) => r.id === card.id) ? 3 : 1;
      for (const c of GEM_COLORS) {
        need[c] += bd.effectiveCost[c] * weight;
      }
    }
  }

  const discard: Partial<TokenCounts> = {};
  const working: TokenCounts = { ...player.tokens };

  for (let i = 0; i < excess; i++) {
    // Prefer discarding non-gold tokens with lowest need (and largest stockpile)
    let chosen: TokenColor | null = null;
    let lowestPriority = Infinity;

    for (const color of TOKEN_COLORS) {
      if (working[color] <= 0) continue;
      const priority =
        color === 'gold' ? 9999 : need[color] - working[color] * 0.6;
      if (priority < lowestPriority) {
        lowestPriority = priority;
        chosen = color;
      }
    }

    if (chosen) {
      working[chosen] -= 1;
      discard[chosen] = (discard[chosen] ?? 0) + 1;
    }
  }

  return { type: 'DISCARD_TOKENS', tokens: discard };
}

export function chooseAiAction(state: GameState): GameAction {
  const player = state.players[state.currentPlayerIndex];

  if (state.phase === 'DISCARD_TOKENS') {
    return chooseBestDiscard(state, player);
  }

  if (state.phase === 'CHOOSE_NOBLE') {
    return { type: 'CHOOSE_NOBLE', nobleId: state.eligibleNobleIds[0] };
  }

  if (!hasAnyLegalMainAction(state)) {
    return { type: 'PASS_TURN' };
  }

  // 1. Check all affordable cards (board + reserved)
  interface BuyCandidate {
    action: GameAction;
    score: number;
  }
  const buyCandidates: BuyCandidate[] = [];

  for (const card of player.reserved) {
    const bd = calculateCardPayment(player, card);
    if (bd.canAfford) {
      const tokenSpent = getTotalTokens(bd.payment);
      const score =
        scoreCardDesirability(state, player, card) +
        1.5 - // bonus for freeing reserved slot
        tokenSpent * 0.25 -
        bd.goldNeeded * 0.4;
      buyCandidates.push({
        action: { type: 'BUY_RESERVED_CARD', cardId: card.id },
        score,
      });
    }
  }

  for (const tier of [1, 2, 3] as CardTier[]) {
    state.board[tier].forEach((card, slotIndex) => {
      if (!card) return;
      const bd = calculateCardPayment(player, card);
      if (bd.canAfford) {
        const tokenSpent = getTotalTokens(bd.payment);
        const score =
          scoreCardDesirability(state, player, card) -
          tokenSpent * 0.25 -
          bd.goldNeeded * 0.4;
        buyCandidates.push({
          action: { type: 'BUY_BOARD_CARD', tier, slotIndex },
          score,
        });
      }
    });
  }

  if (buyCandidates.length > 0) {
    buyCandidates.sort((a, b) => b.score - a.score);
    return buyCandidates[0].action;
  }

  // 2. Pick target cards we are closest to affording and need gems for
  interface TargetCard {
    card: DevelopmentCard;
    tier: CardTier;
    slotIndex?: number;
    shortfall: number;
    effectiveCost: Record<GemColor, number>;
    desirability: number;
  }

  const targets: TargetCard[] = [];
  for (const card of player.reserved) {
    const bd = calculateCardPayment(player, card);
    targets.push({
      card,
      tier: card.tier,
      shortfall: bd.shortfall,
      effectiveCost: bd.effectiveCost,
      desirability: scoreCardDesirability(state, player, card) + 4,
    });
  }
  for (const tier of [1, 2, 3] as CardTier[]) {
    state.board[tier].forEach((card, slotIndex) => {
      if (!card) return;
      const bd = calculateCardPayment(player, card);
      targets.push({
        card,
        tier,
        slotIndex,
        shortfall: bd.shortfall,
        effectiveCost: bd.effectiveCost,
        desirability: scoreCardDesirability(state, player, card),
      });
    });
  }

  // Compute color urgency
  const colorWeights: Record<GemColor, number> = {
    white: 0.1,
    blue: 0.1,
    green: 0.1,
    red: 0.1,
    black: 0.1,
  };

  targets.sort(
    (a, b) =>
      b.desirability / (b.shortfall + 1.5) -
      a.desirability / (a.shortfall + 1.5),
  );

  const topTargets = targets.slice(0, 4);
  topTargets.forEach((t, idx) => {
    const rankWeight = idx === 0 ? 3.0 : idx === 1 ? 1.8 : 1.0;
    for (const c of GEM_COLORS) {
      const missing = Math.max(0, t.effectiveCost[c] - player.tokens[c]);
      if (missing > 0) {
        colorWeights[c] += missing * rankWeight * (t.desirability / (t.shortfall + 2));
      }
    }
  });

  // Consider reserving a strong high-value card if gold is available and we have space
  const totalTokens = getTotalTokens(player.tokens);
  if (
    player.reserved.length < MAX_RESERVED_CARDS &&
    state.bank.gold > 0 &&
    totalTokens <= 9
  ) {
    const bestBoardTarget = topTargets.find(
      (t) => t.slotIndex !== undefined && t.card.points >= 2 && t.shortfall <= 3,
    );
    if (bestBoardTarget && bestBoardTarget.slotIndex !== undefined) {
      return {
        type: 'RESERVE_BOARD_CARD',
        tier: bestBoardTarget.tier,
        slotIndex: bestBoardTarget.slotIndex,
      };
    }
  }

  // 3. Decide between taking 2 same tokens vs 3 distinct tokens
  const availableColors = GEM_COLORS.filter((c) => state.bank[c] > 0);
  if (availableColors.length > 0) {
    // Check if taking 2 of the single most needed color is better
    const sortedByWeight = [...availableColors].sort(
      (a, b) => colorWeights[b] - colorWeights[a],
    );

    const bestTwoColor = sortedByWeight.find((c) => state.bank[c] >= 4);
    const primaryTarget = topTargets[0];
    const primaryMissingOfBest =
      bestTwoColor && primaryTarget
        ? Math.max(
            0,
            primaryTarget.effectiveCost[bestTwoColor] - player.tokens[bestTwoColor],
          )
        : 0;

    if (
      bestTwoColor &&
      (primaryMissingOfBest >= 2 || availableColors.length < 3) &&
      colorWeights[bestTwoColor] * 1.35 >=
        sortedByWeight
          .slice(0, Math.min(3, sortedByWeight.length))
          .reduce((acc, c) => acc + colorWeights[c], 0)
    ) {
      return {
        type: 'TAKE_TOKENS',
        tokens: { [bestTwoColor]: 2 },
      };
    }

    // Take up to 3 distinct colors
    const takeCount = Math.min(3, getAvailableGemColorsCount(state.bank));
    const chosenColors = sortedByWeight.slice(0, takeCount);
    const tokens: Partial<Record<GemColor, number>> = {};
    for (const c of chosenColors) {
      tokens[c] = 1;
    }
    return { type: 'TAKE_TOKENS', tokens };
  }

  // 4. Fallback: reserve any board or deck card
  if (player.reserved.length < MAX_RESERVED_CARDS) {
    for (const tier of [2, 1, 3] as CardTier[]) {
      const idx = state.board[tier].findIndex((c) => c !== null);
      if (idx !== -1) {
        return { type: 'RESERVE_BOARD_CARD', tier, slotIndex: idx };
      }
      if (state.decks[tier].length > 0) {
        return { type: 'RESERVE_DECK_CARD', tier };
      }
    }
  }

  return { type: 'PASS_TURN' };
}
