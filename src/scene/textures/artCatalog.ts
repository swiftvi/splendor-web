import { CardTier } from '../../game-core';
import { getGpuProfile } from '../gpuProfile';

const ART_BASE = `${import.meta.env.BASE_URL}art`;

/**
 * 15 Tier I cards temporarily pending image-model quota reset.
 * Once generated into `public/art/cards/<id>.avif`, removing an ID from this set
 * immediately enables its bespoke oil painting with zero code changes elsewhere.
 */
const PENDING_CARD_ART_IDS = new Set<string>([
  't1-red-2',
  't1-red-3',
  't1-red-4',
  't1-red-5',
  't1-red-6',
  't1-red-7',
  't1-red-8',
  't1-black-1',
  't1-black-2',
  't1-black-3',
  't1-black-4',
  't1-black-5',
  't1-black-6',
  't1-black-7',
  't1-black-8',
]);

function useUltraArtPack(): boolean {
  return getGpuProfile().tier === 'ultra';
}

export function getCardArtUrl(cardId: string): string | null {
  if (PENDING_CARD_ART_IDS.has(cardId)) return null;
  const sub = useUltraArtPack() ? 'ultra/cards' : 'cards';
  return `${ART_BASE}/${sub}/${cardId}.avif`;
}

export function getCardBackArtUrl(tier: CardTier): string {
  return `${ART_BASE}/backs/back-t${tier}.avif`;
}

export function getNobleArtUrl(nobleId: string): string {
  const sub = useUltraArtPack() ? 'ultra/nobles' : 'nobles';
  return `${ART_BASE}/${sub}/${nobleId}.avif`;
}

interface CachedArtEntry {
  status: 'loading' | 'loaded' | 'error';
  img: HTMLImageElement;
  listeners: Array<(img: HTMLImageElement) => void>;
}

const imageCache = new Map<string, CachedArtEntry>();

/**
 * Deduplicated async image loader for static museum oil-painting textures.
 * - Returns the loaded `HTMLImageElement` immediately if already cached.
 * - Otherwise triggers a single network fetch and invokes `onLoad` once ready.
 * - Automatically falls back from `/art/ultra/...` to standard `/art/...` if needed,
 *   and silently ignores errors so the procedural canvas texture remains intact.
 */
export function loadArtImage(
  url: string,
  onLoad: (img: HTMLImageElement) => void,
): HTMLImageElement | null {
  const existing = imageCache.get(url);
  if (existing) {
    if (existing.status === 'loaded') {
      return existing.img;
    }
    if (existing.status === 'loading') {
      existing.listeners.push(onLoad);
    }
    return null;
  }

  const img = new Image();
  img.decoding = 'async';

  const entry: CachedArtEntry = {
    status: 'loading',
    img,
    listeners: [onLoad],
  };
  imageCache.set(url, entry);

  let triedStandardFallback = false;

  img.onload = () => {
    entry.status = 'loaded';
    const pending = entry.listeners.splice(0, entry.listeners.length);
    for (const cb of pending) {
      cb(img);
    }
  };

  img.onerror = () => {
    if (!triedStandardFallback && url.includes('/art/ultra/')) {
      triedStandardFallback = true;
      img.src = url.replace('/art/ultra/', '/art/');
      return;
    }
    entry.status = 'error';
    entry.listeners.length = 0;
  };

  img.src = url;
  return null;
}
