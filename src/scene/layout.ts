import { CardTier } from '../game-core';

// Exact 512 / 704 = 0.7273 aspect ratio matching card textures so numerals, circular gem bezels, and oil art have zero stretch
export const CARD_WIDTH = 1.31;
export const CARD_HEIGHT = 1.8;
export const CARD_THICKNESS = 0.036;

export const NOBLE_SIZE = 1.2;
export const NOBLE_THICKNESS = 0.055;

export const CHIP_RADIUS = 0.39;
export const CHIP_HEIGHT = 0.092;

export const DECK_X = -4.76;
export const CARD_SLOT_XS = [-2.82, -1.16, 0.5, 2.16] as const;

export const TIER_Z: Record<CardTier, number> = {
  3: -1.36,
  2: 0.54,
  1: 2.44,
};

export const NOBLE_Z = -3.02;

export function getCardWorldPos(
  tier: CardTier,
  slotIndex: number,
): [number, number, number] {
  return [CARD_SLOT_XS[slotIndex], CARD_THICKNESS / 2 + 0.01, TIER_Z[tier]];
}

export function getDeckWorldPos(tier: CardTier): [number, number, number] {
  return [DECK_X, 0.01, TIER_Z[tier]];
}

export function getNobleWorldPos(
  index: number,
  total: number,
): [number, number, number] {
  const spacing = 1.54;
  const centerX = -0.33; // Centered cleanly over the 4 widened card columns
  const startX = centerX - ((total - 1) * spacing) / 2;
  return [startX + index * spacing, NOBLE_THICKNESS / 2 + 0.01, NOBLE_Z];
}
