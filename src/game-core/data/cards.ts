import {
  CardTier,
  DevelopmentCard,
  GEM_COLORS,
  GemColor,
  GemCounts,
  createEmptyGemCounts,
} from '../types';

function card(
  tier: CardTier,
  bonus: GemColor,
  slot: number,
  points: number,
  costPartial: Partial<GemCounts>,
): DevelopmentCard {
  const colorIdx = GEM_COLORS.indexOf(bonus);
  return {
    id: `t${tier}-${bonus}-${slot}`,
    tier,
    bonus,
    points,
    cost: {
      ...createEmptyGemCounts(),
      ...costPartial,
    },
    artVariant: (colorIdx * 7 + (slot - 1) * 3 + tier) % 6,
  };
}

/**
 * Exact 90-card official Space Cowboys Splendor base-game deck:
 * - Tier 1: 40 cards (8 per gem color, exact total cost demand = 33 per gem color)
 * - Tier 2: 30 cards (6 per gem color, exact total cost demand = 41 per gem color)
 * - Tier 3: 20 cards (4 per gem color, exact total cost demand = 43 per gem color)
 * - Total across all 90 cards: 117 per gem color, faithfully preserving designer Marc Andre's
 *   exact Tier 1 & Tier 2 non-cyclic color pairings (verified 90/90 against printed cards).
 */
export const OFFICIAL_CARDS: Record<CardTier, DevelopmentCard[]> = {
  1: [
    // White / Diamond (8)
    card(1, 'white', 1, 0, { blue: 3 }),
    card(1, 'white', 2, 0, { red: 2, black: 1 }),
    card(1, 'white', 3, 0, { blue: 2, black: 2 }),
    card(1, 'white', 4, 0, { blue: 1, green: 1, red: 1, black: 1 }),
    card(1, 'white', 5, 0, { blue: 2, green: 2, black: 1 }),
    card(1, 'white', 6, 0, { white: 3, blue: 1, black: 1 }),
    card(1, 'white', 7, 0, { blue: 1, green: 2, red: 1, black: 1 }),
    card(1, 'white', 8, 1, { green: 4 }),

    // Blue / Sapphire (8)
    card(1, 'blue', 1, 0, { black: 3 }),
    card(1, 'blue', 2, 0, { white: 1, black: 2 }),
    card(1, 'blue', 3, 0, { green: 2, black: 2 }),
    card(1, 'blue', 4, 0, { white: 1, green: 1, red: 1, black: 1 }),
    card(1, 'blue', 5, 0, { blue: 1, green: 3, red: 1 }),
    card(1, 'blue', 6, 0, { white: 1, green: 2, red: 2 }),
    card(1, 'blue', 7, 0, { white: 1, green: 1, red: 2, black: 1 }),
    card(1, 'blue', 8, 1, { red: 4 }),

    // Green / Emerald (8)
    card(1, 'green', 1, 0, { red: 3 }),
    card(1, 'green', 2, 0, { white: 2, blue: 1 }),
    card(1, 'green', 3, 0, { blue: 2, red: 2 }),
    card(1, 'green', 4, 0, { white: 1, blue: 1, red: 1, black: 1 }),
    card(1, 'green', 5, 0, { blue: 1, red: 2, black: 2 }),
    card(1, 'green', 6, 0, { white: 1, blue: 3, green: 1 }),
    card(1, 'green', 7, 0, { white: 1, blue: 1, red: 1, black: 2 }),
    card(1, 'green', 8, 1, { black: 4 }),

    // Red / Ruby (8)
    card(1, 'red', 1, 0, { white: 3 }),
    card(1, 'red', 2, 0, { blue: 2, green: 1 }),
    card(1, 'red', 3, 0, { white: 2, red: 2 }),
    card(1, 'red', 4, 0, { white: 1, blue: 1, green: 1, black: 1 }),
    card(1, 'red', 5, 0, { white: 1, red: 1, black: 3 }),
    card(1, 'red', 6, 0, { white: 2, green: 1, black: 2 }),
    card(1, 'red', 7, 0, { white: 2, blue: 1, green: 1, black: 1 }),
    card(1, 'red', 8, 1, { white: 4 }),

    // Black / Onyx (8)
    card(1, 'black', 1, 0, { green: 3 }),
    card(1, 'black', 2, 0, { green: 2, red: 1 }),
    card(1, 'black', 3, 0, { white: 2, green: 2 }),
    card(1, 'black', 4, 0, { white: 1, blue: 1, green: 1, red: 1 }),
    card(1, 'black', 5, 0, { green: 1, red: 3, black: 1 }),
    card(1, 'black', 6, 0, { white: 2, blue: 2, red: 1 }),
    card(1, 'black', 7, 0, { white: 1, blue: 2, green: 1, red: 1 }),
    card(1, 'black', 8, 1, { blue: 4 }),
  ],

  2: [
    // White / Diamond (6)
    card(2, 'white', 1, 1, { green: 3, red: 2, black: 2 }),
    card(2, 'white', 2, 1, { white: 2, blue: 3, red: 3 }),
    card(2, 'white', 3, 2, { red: 5 }),
    card(2, 'white', 4, 2, { green: 1, red: 4, black: 2 }),
    card(2, 'white', 5, 2, { red: 5, black: 3 }),
    card(2, 'white', 6, 3, { white: 6 }),

    // Blue / Sapphire (6)
    card(2, 'blue', 1, 1, { blue: 2, green: 2, red: 3 }),
    card(2, 'blue', 2, 1, { blue: 2, green: 3, black: 3 }),
    card(2, 'blue', 3, 2, { blue: 5 }),
    card(2, 'blue', 4, 2, { white: 2, red: 1, black: 4 }),
    card(2, 'blue', 5, 2, { white: 5, blue: 3 }),
    card(2, 'blue', 6, 3, { blue: 6 }),

    // Green / Emerald (6)
    card(2, 'green', 1, 1, { white: 2, blue: 3, black: 2 }),
    card(2, 'green', 2, 1, { white: 3, green: 2, red: 3 }),
    card(2, 'green', 3, 2, { green: 5 }),
    card(2, 'green', 4, 2, { white: 4, blue: 2, black: 1 }),
    card(2, 'green', 5, 2, { blue: 5, green: 3 }),
    card(2, 'green', 6, 3, { green: 6 }),

    // Red / Ruby (6)
    card(2, 'red', 1, 1, { white: 2, red: 2, black: 3 }),
    card(2, 'red', 2, 1, { blue: 3, red: 2, black: 3 }),
    card(2, 'red', 3, 2, { black: 5 }),
    card(2, 'red', 4, 2, { white: 1, blue: 4, green: 2 }),
    card(2, 'red', 5, 2, { white: 3, black: 5 }),
    card(2, 'red', 6, 3, { red: 6 }),

    // Black / Onyx (6)
    card(2, 'black', 1, 1, { white: 3, blue: 2, green: 2 }),
    card(2, 'black', 2, 1, { white: 3, green: 3, black: 2 }),
    card(2, 'black', 3, 2, { white: 5 }),
    card(2, 'black', 4, 2, { blue: 1, green: 4, red: 2 }),
    card(2, 'black', 5, 2, { green: 5, red: 3 }),
    card(2, 'black', 6, 3, { black: 6 }),
  ],

  3: [
    // White / Diamond (4)
    card(3, 'white', 1, 3, { blue: 3, green: 3, red: 5, black: 3 }),
    card(3, 'white', 2, 4, { black: 7 }),
    card(3, 'white', 3, 4, { white: 3, red: 3, black: 6 }),
    card(3, 'white', 4, 5, { white: 3, black: 7 }),

    // Blue / Sapphire (4)
    card(3, 'blue', 1, 3, { white: 3, green: 3, red: 3, black: 5 }),
    card(3, 'blue', 2, 4, { white: 7 }),
    card(3, 'blue', 3, 4, { white: 6, blue: 3, black: 3 }),
    card(3, 'blue', 4, 5, { white: 7, blue: 3 }),

    // Green / Emerald (4)
    card(3, 'green', 1, 3, { white: 5, blue: 3, red: 3, black: 3 }),
    card(3, 'green', 2, 4, { blue: 7 }),
    card(3, 'green', 3, 4, { white: 3, blue: 6, green: 3 }),
    card(3, 'green', 4, 5, { blue: 7, green: 3 }),

    // Red / Ruby (4)
    card(3, 'red', 1, 3, { white: 3, blue: 5, green: 3, black: 3 }),
    card(3, 'red', 2, 4, { green: 7 }),
    card(3, 'red', 3, 4, { blue: 3, green: 6, red: 3 }),
    card(3, 'red', 4, 5, { green: 7, red: 3 }),

    // Black / Onyx (4)
    card(3, 'black', 1, 3, { white: 3, blue: 3, green: 5, red: 3 }),
    card(3, 'black', 2, 4, { red: 7 }),
    card(3, 'black', 3, 4, { green: 3, red: 6, black: 3 }),
    card(3, 'black', 4, 5, { red: 7, black: 3 }),
  ],
};
