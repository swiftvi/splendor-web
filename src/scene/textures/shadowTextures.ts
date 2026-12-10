import * as THREE from 'three';

const shadowTexCache = new Map<string, THREE.CanvasTexture>();

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

/**
 * Generates a mathematically smooth, deterministic Gaussian rounded-rectangle
 * shadow texture (zero browser ctx.filter inconsistency, zero quad edge clipping).
 *
 * - 'tight': Core occupies 68% of UV; crisp grounded contact AO directly under flat pieces.
 * - 'lifted': Core occupies 46% of UV; wide diffused overhead gallery area-light penumbra.
 */
export function getSoftRectShadowTexture(
  kind: 'tight' | 'lifted',
): THREE.CanvasTexture {
  const key = `soft-rect-shadow-${kind}`;
  const cached = shadowTexCache.get(key);
  if (cached) return cached;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const coreFrac = kind === 'tight' ? 0.68 : 0.46;
  const maxSpread = kind === 'tight' ? size * 0.14 : size * 0.25;
  const steps = kind === 'tight' ? 20 : 30;
  const baseW = size * coreFrac;
  const baseH = size * coreFrac;
  const baseR = size * (kind === 'tight' ? 0.045 : 0.055);

  // Accumulate smooth Gaussian-weighted concentric rounded-rect fills from outermost to core
  // Tinted deep emerald-obsidian so shadows marry seamlessly with the woven emerald wool felt.
  for (let i = steps; i >= 0; i--) {
    const t = i / steps; // 1 = outermost feather, 0 = tight core
    const spread = t * maxSpread;
    const w = baseW + spread * 2;
    const h = baseH + spread * 2;
    const x = (size - w) * 0.5;
    const y = (size - h) * 0.5;
    const r = baseR + spread * 0.85;

    // Smooth Gaussian alpha contribution per layer
    const g = Math.exp(-t * t * (kind === 'tight' ? 3.8 : 3.2));
    const layerAlpha = (kind === 'tight' ? 0.088 : 0.062) * g * (1 - t * 0.45);
    ctx.fillStyle = `rgba(2, 11, 8, ${layerAlpha.toFixed(4)})`;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  shadowTexCache.set(key, tex);
  return tex;
}

/**
 * Generates a silky-smooth multi-stop Gaussian radial disc shadow texture for
 * sculpted ceramic chip stacks & hovering/staged chips (zero hard edges or rings).
 */
export function getSoftCircleShadowTexture(): THREE.CanvasTexture {
  const key = 'soft-circle-shadow';
  const cached = shadowTexCache.get(key);
  if (cached) return cached;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.48;

  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR);
  grad.addColorStop(0.0, 'rgba(2, 11, 8, 0.96)');
  grad.addColorStop(0.32, 'rgba(2, 11, 8, 0.84)');
  grad.addColorStop(0.52, 'rgba(2, 11, 8, 0.52)');
  grad.addColorStop(0.72, 'rgba(2, 11, 8, 0.22)');
  grad.addColorStop(0.88, 'rgba(2, 11, 8, 0.06)');
  grad.addColorStop(1.0, 'rgba(2, 11, 8, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  shadowTexCache.set(key, tex);
  return tex;
}
