import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GEM_COLORS,
  OFFICIAL_CARDS,
  OFFICIAL_NOBLES,
  applyAction,
  calculateCardPayment,
  chooseAiAction,
  createEmptyTokenCounts,
  createGame,
  getPlayerPoints,
  getTotalTokens,
  isReservedCardBlind,
  validateTakeTokens,
} from '../src/game-core';

describe('Splendor Game Core', () => {
  it('contains exact official 90 development cards and 10 nobles', () => {
    expect(OFFICIAL_CARDS[1]).toHaveLength(40);
    expect(OFFICIAL_CARDS[2]).toHaveLength(30);
    expect(OFFICIAL_CARDS[3]).toHaveLength(20);
    expect(OFFICIAL_NOBLES).toHaveLength(10);
  });

  it('sets up initial bank and nobles according to player count', () => {
    const g2 = createGame({
      players: [
        { id: 'p1', name: '玩家1', type: 'human' },
        { id: 'p2', name: 'AI', type: 'ai' },
      ],
      seed: 42,
    });
    expect(g2.bank.white).toBe(4);
    expect(g2.bank.gold).toBe(5);
    expect(g2.nobles).toHaveLength(3);
    expect(g2.board[1]).toHaveLength(4);
    expect(g2.decks[1]).toHaveLength(36);

    const g4 = createGame({
      players: [
        { id: 'p1', name: 'P1', type: 'human' },
        { id: 'p2', name: 'P2', type: 'ai' },
        { id: 'p3', name: 'P3', type: 'ai' },
        { id: 'p4', name: 'P4', type: 'ai' },
      ],
      seed: 42,
    });
    expect(g4.bank.red).toBe(7);
    expect(g4.nobles).toHaveLength(5);
  });

  it('enforces token taking rules (3 distinct vs 2 same >= 4)', () => {
    let state = createGame({
      players: [
        { id: 'p1', name: 'P1', type: 'human' },
        { id: 'p2', name: 'P2', type: 'human' },
      ],
      seed: 100,
    });

    // 2 same allowed when bank has 4
    expect(validateTakeTokens(state, { white: 2 }).valid).toBe(true);
    state = applyAction(state, { type: 'TAKE_TOKENS', tokens: { white: 2 } });
    expect(state.bank.white).toBe(2);
    expect(state.players[0].tokens.white).toBe(2);
    expect(state.currentPlayerIndex).toBe(1);

    // 2 same NOT allowed when bank has < 4
    expect(validateTakeTokens(state, { white: 2 }).valid).toBe(false);

    // 3 distinct allowed
    state = applyAction(state, {
      type: 'TAKE_TOKENS',
      tokens: { blue: 1, green: 1, red: 1 },
    });
    expect(state.players[1].tokens.blue).toBe(1);
    expect(state.players[1].tokens.green).toBe(1);
    expect(state.players[1].tokens.red).toBe(1);
  });

  it('triggers DISCARD_TOKENS when exceeding 10 tokens and restores turn after discard', () => {
    const state = createGame({
      players: [
        { id: 'p1', name: 'P1', type: 'human' },
        { id: 'p2', name: 'P2', type: 'human' },
      ],
      seed: 7,
    });

    // Give P1 9 tokens manually
    state.players[0].tokens = {
      ...createEmptyTokenCounts(),
      white: 3,
      blue: 3,
      green: 3,
    };

    // Take 3 distinct -> 12 tokens -> must discard 2
    const afterTake = applyAction(state, {
      type: 'TAKE_TOKENS',
      tokens: { red: 1, black: 1, white: 1 },
    });
    expect(afterTake.phase).toBe('DISCARD_TOKENS');
    expect(afterTake.currentPlayerIndex).toBe(0);
    expect(getTotalTokens(afterTake.players[0].tokens)).toBe(12);

    // Discarding wrong count throws
    expect(() =>
      applyAction(afterTake, { type: 'DISCARD_TOKENS', tokens: { white: 1 } }),
    ).toThrow();

    // Discarding exact 2 advances turn
    const afterDiscard = applyAction(afterTake, {
      type: 'DISCARD_TOKENS',
      tokens: { white: 1, blue: 1 },
    });
    expect(afterDiscard.phase).toBe('MAIN_ACTION');
    expect(afterDiscard.currentPlayerIndex).toBe(1);
    expect(getTotalTokens(afterDiscard.players[0].tokens)).toBe(10);
  });

  it('uses permanent bonuses and gold wildcards when buying a card', () => {
    const state = createGame({
      players: [
        { id: 'p1', name: 'P1', type: 'human' },
        { id: 'p2', name: 'P2', type: 'human' },
      ],
      seed: 9,
    });

    const targetCard = state.board[1][0]!;
    // Give P1 1 permanent bonus matching one required color, and gold for the rest
    const neededColors = (['white', 'blue', 'green', 'red', 'black'] as const).filter(
      (c) => targetCard.cost[c] > 0,
    );
    const firstColor = neededColors[0];
    state.players[0].cards.push({
      id: 'mock-bonus',
      tier: 1,
      bonus: firstColor,
      points: 0,
      cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 },
      artVariant: 0,
    });
    state.players[0].tokens.gold = 5;

    const payment = calculateCardPayment(state.players[0], targetCard);
    expect(payment.canAfford).toBe(true);
    const totalCost = Object.values(targetCard.cost).reduce((a, b) => a + b, 0);
    expect(payment.goldNeeded).toBe(totalCost - 1);

    const next = applyAction(state, {
      type: 'BUY_BOARD_CARD',
      tier: 1,
      slotIndex: 0,
    });
    expect(next.players[0].cards).toHaveLength(2);
    expect(next.players[0].tokens.gold).toBe(5 - (totalCost - 1));
    expect(next.board[1][0]?.id).not.toBe(targetCard.id);
  });

  it('completes the final round and chooses winner by points then fewest cards', () => {
    const state = createGame({
      players: [
        { id: 'p1', name: 'P1', type: 'human' },
        { id: 'p2', name: 'P2', type: 'human' },
      ],
      seed: 21,
    });

    // Give P1 14 points (3 cards) and make slot 0 a 1-pt free card
    state.players[0].cards = [
      { id: 'c1', tier: 3, bonus: 'white', points: 5, cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 }, artVariant: 0 },
      { id: 'c2', tier: 3, bonus: 'blue', points: 5, cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 }, artVariant: 0 },
      { id: 'c3', tier: 3, bonus: 'green', points: 4, cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 }, artVariant: 0 },
    ];
    state.board[1][0] = {
      id: 'finish-card',
      tier: 1,
      bonus: 'red',
      points: 1,
      cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 },
      artVariant: 0,
    };

    // P2 has 15 points with ONLY 3 cards (should beat P1's 15 points with 4 cards!)
    state.players[1].cards = [
      { id: 'd1', tier: 3, bonus: 'white', points: 5, cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 }, artVariant: 0 },
      { id: 'd2', tier: 3, bonus: 'blue', points: 5, cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 }, artVariant: 0 },
      { id: 'd3', tier: 3, bonus: 'green', points: 5, cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 }, artVariant: 0 },
    ];

    const afterP1 = applyAction(state, {
      type: 'BUY_BOARD_CARD',
      tier: 1,
      slotIndex: 0,
    });
    expect(afterP1.finalRound).toBe(true);
    expect(afterP1.phase).toBe('MAIN_ACTION');
    expect(afterP1.currentPlayerIndex).toBe(1);

    // P2 finishes the round
    const afterP2 = applyAction(afterP1, {
      type: 'TAKE_TOKENS',
      tokens: { white: 1, blue: 1, green: 1 },
    });
    expect(afterP2.phase).toBe('GAME_OVER');
    expect(getPlayerPoints(afterP2.players[0])).toBe(15);
    expect(getPlayerPoints(afterP2.players[1])).toBe(15);
    expect(afterP2.winnerIds).toEqual(['p2']);
  });

  it('allows full AI vs AI simulation to cleanly reach GAME_OVER', () => {
    let state = createGame({
      players: [
        { id: 'ai-1', name: 'AI 甲', type: 'ai' },
        { id: 'ai-2', name: 'AI 乙', type: 'ai' },
        { id: 'ai-3', name: 'AI 丙', type: 'ai' },
      ],
      seed: 12345,
    });

    let turns = 0;
    while (state.phase !== 'GAME_OVER' && turns < 300) {
      const action = chooseAiAction(state);
      state = applyAction(state, action);
      turns += 1;
    }

    expect(state.phase).toBe('GAME_OVER');
    expect(state.winnerIds.length).toBeGreaterThanOrEqual(1);
  });

  it('tracks public board reserves vs secret blind deck reserves per official Splendor rules', () => {
    let state = createGame({
      players: [
        { id: 'p1', name: 'P1', type: 'human' },
        { id: 'p2', name: 'P2', type: 'human' },
      ],
      seed: 77,
    });

    const boardCard = state.board[1][0]!;
    state = applyAction(state, {
      type: 'RESERVE_BOARD_CARD',
      tier: 1,
      slotIndex: 0,
    });
    expect(state.players[0].reserved).toHaveLength(1);
    expect(isReservedCardBlind(state.players[0], boardCard.id)).toBe(false);

    // P2 reserves blindly from Tier 2 deck -> must be marked blind/secret to opponents
    state = applyAction(state, {
      type: 'RESERVE_DECK_CARD',
      tier: 2,
    });
    const blindCard = state.players[1].reserved[0]!;
    expect(blindCard.tier).toBe(2);
    expect(isReservedCardBlind(state.players[1], blindCard.id)).toBe(true);

    // When P2 buys the blind-reserved card, it leaves reserved & reservedBlindIds
    state = applyAction(state, {
      type: 'TAKE_TOKENS',
      tokens: { white: 1, blue: 1, green: 1 },
    });
    state.players[1].tokens.gold = 10;
    state = applyAction(state, {
      type: 'BUY_RESERVED_CARD',
      cardId: blindCard.id,
    });
    expect(state.players[1].reserved).toHaveLength(0);
    expect(isReservedCardBlind(state.players[1], blindCard.id)).toBe(false);
    expect(state.players[1].cards.some((c) => c.id === blindCard.id)).toBe(true);
  });

  it('matches exact official Space Cowboys 90-card cost totals, asymmetries, and 10 nobles', () => {
    // Exact per-tier and total cost demand per gem color: 33 / 41 / 43 = 117
    const expectedTierDemand: Record<1 | 2 | 3, number> = { 1: 33, 2: 41, 3: 43 };
    const totalDemand = { white: 0, blue: 0, green: 0, red: 0, black: 0 };

    for (const tier of [1, 2, 3] as const) {
      const tierDemand = { white: 0, blue: 0, green: 0, red: 0, black: 0 };
      const bonusCounts = { white: 0, blue: 0, green: 0, red: 0, black: 0 };
      for (const card of OFFICIAL_CARDS[tier]) {
        bonusCounts[card.bonus] += 1;
        for (const c of GEM_COLORS) {
          tierDemand[c] += card.cost[c];
          totalDemand[c] += card.cost[c];
        }
      }
      const expectedPerBonus = tier === 1 ? 8 : tier === 2 ? 6 : 4;
      for (const c of GEM_COLORS) {
        expect(bonusCounts[c]).toBe(expectedPerBonus);
        expect(tierDemand[c]).toBe(expectedTierDemand[tier]);
      }
    }
    for (const c of GEM_COLORS) {
      expect(totalDemand[c]).toBe(117);
    }

    // Spot-check iconic official Marc Andre Tier 2 non-cyclic 5-mono cards
    const t2Mono5 = OFFICIAL_CARDS[2].filter(
      (c) => c.points === 2 && Object.values(c.cost).reduce((a, b) => a + b, 0) === 5,
    );
    expect(t2Mono5).toHaveLength(5);
    expect(t2Mono5.find((c) => c.bonus === 'blue')?.cost.blue).toBe(5);
    expect(t2Mono5.find((c) => c.bonus === 'green')?.cost.green).toBe(5);
    expect(t2Mono5.find((c) => c.bonus === 'white')?.cost.red).toBe(5);
    expect(t2Mono5.find((c) => c.bonus === 'red')?.cost.black).toBe(5);
    expect(t2Mono5.find((c) => c.bonus === 'black')?.cost.white).toBe(5);

    // Exact 10 official nobles: 5x (4+4) and 5x (3+3+3), all worth +3 prestige
    expect(OFFICIAL_NOBLES.every((n) => n.points === 3)).toBe(true);
    const pairNobles = OFFICIAL_NOBLES.filter(
      (n) => Object.values(n.requirements).filter((v) => v === 4).length === 2,
    );
    const tripleNobles = OFFICIAL_NOBLES.filter(
      (n) => Object.values(n.requirements).filter((v) => v === 3).length === 3,
    );
    expect(pairNobles).toHaveLength(5);
    expect(tripleNobles).toHaveLength(5);
  });

  it('shuffles all decks uniformly with unbiased CSPRNG and deterministic seeded replay', () => {
    const players = [
      { id: 'p1', name: 'P1', type: 'human' as const },
      { id: 'p2', name: 'P2', type: 'human' as const },
    ];

    // Deterministic when explicit seed is provided
    const a = createGame({ players, seed: 20261210 });
    const b = createGame({ players, seed: 20261210 });
    expect(a.board[1].map((c) => c?.id)).toEqual(b.board[1].map((c) => c?.id));
    expect(a.nobles.map((n) => n.id)).toEqual(b.nobles.map((n) => n.id));

    // Unseeded back-to-back calls within the same millisecond must never collide
    const unseededSignatures = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const g = createGame({ players });
      unseededSignatures.add(
        [
          ...g.board[1].map((c) => c?.id),
          ...g.board[2].map((c) => c?.id),
          ...g.nobles.map((n) => n.id),
        ].join(','),
      );
    }
    expect(unseededSignatures.size).toBe(20);

    // 5,000-deal statistical uniformity sanity check across Tier 1 cards & Nobles
    const N = 5000;
    const t1Counts = new Map<string, number>();
    const nobleCounts = new Map<string, number>();
    for (let i = 0; i < N; i++) {
      const g = createGame({ players, seed: 100000 + i });
      for (const c of g.board[1]) {
        if (c) t1Counts.set(c.id, (t1Counts.get(c.id) ?? 0) + 1);
      }
      for (const n of g.nobles) {
        nobleCounts.set(n.id, (nobleCounts.get(n.id) ?? 0) + 1);
      }
    }
    expect(t1Counts.size).toBe(40);
    expect(nobleCounts.size).toBe(10);
    // Expected: 500 per Tier 1 card (sigma ~ 21.2), 1500 per Noble (sigma ~ 32.4)
    for (const count of t1Counts.values()) {
      expect(count).toBeGreaterThan(390);
      expect(count).toBeLessThan(610);
    }
    for (const count of nobleCounts.values()) {
      expect(count).toBeGreaterThan(1340);
      expect(count).toBeLessThan(1660);
    }
  });

  it('ends cleanly on full-table PASS_TURN deadlock without infinite rounds', () => {
    const state = createGame({
      players: [
        { id: 'p1', name: 'P1', type: 'human' },
        { id: 'p2', name: 'P2', type: 'human' },
      ],
      seed: 99,
    });
    // Empty bank & fill both players' reserved slots with expensive unbuyable cards
    state.bank = createEmptyTokenCounts();
    const expensive = OFFICIAL_CARDS[3].slice(0, 6);
    state.players[0].reserved = expensive.slice(0, 3);
    state.players[1].reserved = expensive.slice(3, 6);
    state.players[1].cards = [OFFICIAL_CARDS[3][10]]; // P2 leads in points

    const s1 = applyAction(state, { type: 'PASS_TURN' });
    expect(s1.phase).toBe('MAIN_ACTION');
    const s2 = applyAction(s1, { type: 'PASS_TURN' });
    expect(s2.phase).toBe('GAME_OVER');
    expect(s2.winnerIds).toEqual(['p2']);
  });

  it('ships complete 1-to-1 ultra 2x HD art pack matching every standard card and noble painting', () => {
    const artRoot = resolve(process.cwd(), 'public/art');
    const stdCards = readdirSync(resolve(artRoot, 'cards')).filter((f) => f.endsWith('.avif')).sort();
    const ultraCards = readdirSync(resolve(artRoot, 'ultra/cards')).filter((f) => f.endsWith('.avif')).sort();
    const stdNobles = readdirSync(resolve(artRoot, 'nobles')).filter((f) => f.endsWith('.avif')).sort();
    const ultraNobles = readdirSync(resolve(artRoot, 'ultra/nobles')).filter((f) => f.endsWith('.avif')).sort();

    expect(stdCards).toHaveLength(75);
    expect(ultraCards).toEqual(stdCards);
    expect(stdNobles).toHaveLength(10);
    expect(ultraNobles).toEqual(stdNobles);
  });
});
