/**
 * Live screen-space anchor registry for every player's HUD seat panel
 * (Desktop Bottom PlayerDock, Left/Right SideOpponentWings, Top CompactOpponentChip,
 * and Mobile Portrait/Landscape opponent pills & bottom console).
 *
 * Allows 3D flying VFX (e.g. Noble Royal Visits) to unproject the EXACT live viewport
 * coordinates of the recipient's Prestige Shield / Avatar on ANY screen aspect ratio,
 * responsive layout, or manually orbited camera angle — eliminating premature mid-air
 * fades or off-screen misses.
 */

export interface SeatScreenPoint {
  /** Viewport X in CSS pixels */
  x: number;
  /** Viewport Y in CSS pixels */
  y: number;
  /** Semantic HUD edge where this player's panel lives */
  edge: 'bottom' | 'top' | 'left' | 'right';
}

function findVisibleElement(selector: string): HTMLElement | null {
  const nodes = document.querySelectorAll<HTMLElement>(selector);
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}

export function getPlayerSeatScreenPoint(
  playerId: string,
): SeatScreenPoint | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return null;
  }

  // Prefer the dedicated visible prestige/avatar target inside the seat if present,
  // falling back to the outer visible seat container (skips display:none responsive duplicates).
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(playerId)
      : playerId.replace(/"/g, '\\"');

  const el =
    findVisibleElement(`[data-player-noble-target="${escaped}"]`) ??
    findVisibleElement(`[data-player-seat="${escaped}"]`);

  if (!el) return null;

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);

  const edgeAttr = el.dataset.seatEdge;
  let edge: SeatScreenPoint['edge'];
  if (
    edgeAttr === 'bottom' ||
    edgeAttr === 'top' ||
    edgeAttr === 'left' ||
    edgeAttr === 'right'
  ) {
    edge = edgeAttr;
  } else if (cy > vh * 0.72) {
    edge = 'bottom';
  } else if (cy < vh * 0.24) {
    edge = 'top';
  } else if (cx < vw * 0.5) {
    edge = 'left';
  } else {
    edge = 'right';
  }

  return { x: cx, y: cy, edge };
}
