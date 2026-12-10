let cinzelReadyPromise: Promise<boolean> | null = null;

/**
 * Ensures the self-hosted Cinzel variable webfont is loaded before upgrading
 * Canvas2D textures (cards, nobles, chip tally escutcheons).
 * Safe in SSR/Node/Vitest and browsers with partial Font Loading API support.
 */
export function ensureCinzelFontLoaded(): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts) {
    return Promise.resolve(false);
  }
  try {
    if (document.fonts.check('700 48px "Cinzel"')) {
      return Promise.resolve(true);
    }
  } catch {
    return Promise.resolve(false);
  }
  if (!cinzelReadyPromise) {
    cinzelReadyPromise = Promise.allSettled([
      typeof document.fonts.load === 'function'
        ? document.fonts.load('600 48px "Cinzel"')
        : Promise.resolve([]),
      typeof document.fonts.load === 'function'
        ? document.fonts.load('700 48px "Cinzel"')
        : Promise.resolve([]),
      document.fonts.ready,
    ])
      .then(() => {
        try {
          return document.fonts.check('700 48px "Cinzel"');
        } catch {
          return false;
        }
      })
      .catch(() => false);
  }
  return cinzelReadyPromise;
}

/**
 * Runs `onReady` once after Cinzel finishes loading if it was not already
 * available at initial Canvas2D draw time.
 */
export function onCinzelFontReady(onReady: () => void): void {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    if (document.fonts.check('700 48px "Cinzel"')) return;
  } catch {
    return;
  }
  void ensureCinzelFontLoaded().then((loaded) => {
    if (loaded) {
      onReady();
    }
  });
}
