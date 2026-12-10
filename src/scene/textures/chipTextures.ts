import * as THREE from 'three';
import { TokenColor } from '../../game-core';
import { requestRenderFrame } from '../renderScheduler';
import { getGpuProfile } from '../gpuProfile';
import { onCinzelFontReady } from './fontReady';

export interface ChipPbrMapSet {
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

const textureCache = new Map<string, THREE.CanvasTexture>();
const pbrCache = new Map<string, ChipPbrMapSet>();

function createCachedTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  options?: {
    wrapS?: THREE.Wrapping;
    wrapT?: THREE.Wrapping;
    colorSpace?: THREE.ColorSpace;
    scale?: number;
    redrawOnCinzelReady?: boolean;
  },
): THREE.CanvasTexture {
  const existing = textureCache.get(key);
  if (existing) return existing;

  // Keep color albedo maps at full native resolution for razor-sharp Retina detail;
  // only non-color PBR data maps (roughness/metalness/bump) render at 0.5x to save 4x VRAM.
  const isColor = (options?.colorSpace ?? THREE.SRGBColorSpace) === THREE.SRGBColorSpace;
  const defaultScale = !isColor && width >= 512 ? 0.5 : 1.0;
  const s = options?.scale ?? defaultScale;
  const pw = Math.max(64, Math.round(width * s));
  const ph = Math.max(64, Math.round(height * s));

  const canvas = document.createElement('canvas');
  canvas.width = pw;
  canvas.height = ph;
  const ctx = canvas.getContext('2d');
  const paint = () => {
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    if (s !== 1.0) ctx.scale(pw / width, ph / height);
    draw(ctx, width, height);
    ctx.restore();
  };
  paint();

  const gpu = getGpuProfile();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options?.colorSpace ?? THREE.SRGBColorSpace;
  tex.minFilter = isColor
    ? THREE.LinearMipmapNearestFilter
    : THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = isColor ? gpu.defaultAnisotropy : gpu.dataAnisotropy;
  if (options?.wrapS) tex.wrapS = options.wrapS;
  if (options?.wrapT) tex.wrapT = options.wrapT;
  tex.needsUpdate = true;
  textureCache.set(key, tex);

  if (options?.redrawOnCinzelReady) {
    onCinzelFontReady(() => {
      paint();
      tex.needsUpdate = true;
      requestRenderFrame();
    });
  }

  return tex;
}

function createCachedDataTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  options?: { wrapS?: THREE.Wrapping; wrapT?: THREE.Wrapping },
): THREE.CanvasTexture {
  return createCachedTexture(key, width, height, draw, {
    ...options,
    colorSpace: THREE.NoColorSpace,
  });
}

const ceramicGrainTileCache = new Map<string, HTMLCanvasElement>();

/** Fast 64x64 cached CanvasPattern ceramic grain (100x+ faster than per-pixel fillRect loops) */
function drawCeramicMicroGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  step: number,
  lightAlpha: number,
  darkAlpha: number,
): void {
  const key = `${step}-${lightAlpha.toFixed(3)}-${darkAlpha.toFixed(3)}`;
  let tile = ceramicGrainTileCache.get(key);
  if (!tile) {
    const T = 64;
    tile = document.createElement('canvas');
    tile.width = T;
    tile.height = T;
    const tCtx = tile.getContext('2d');
    if (tCtx) {
      const count = Math.floor((T * T) / (step * step * 2.6));
      for (let i = 0; i < count; i++) {
        const x = (i * 197 + ((i * 31) % 23)) % T;
        const y = (i * 313 + Math.floor(i / 41) * 19) % T;
        const isLight = (i + (i >> 3)) % 2 === 0;
        tCtx.fillStyle = isLight
          ? `rgba(255, 255, 255, ${lightAlpha})`
          : `rgba(0, 0, 0, ${darkAlpha})`;
        tCtx.fillRect(x, y, 1, 1);
      }
    }
    ceramicGrainTileCache.set(key, tile);
  }
  const pat = ctx.createPattern(tile, 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
  }
}

interface LuxuryRimPalette {
  topHex: string;
  midHex: string;
  botHex: string;
  barHex: string;
  barHighlight: string;
  goldPin: string;
  goldFillet: string;
  grooveRgba: string;
}

const LUXURY_RIM_PALETTES: Record<TokenColor, LuxuryRimPalette> = {
  // Satin warm pearl-alabaster porcelain with slate-charcoal twin bars & champagne-gold pin
  white: {
    topHex: '#eef3f8',
    midHex: '#dde5ee',
    botHex: '#c6d2df',
    barHex: '#2f3d50',
    barHighlight: '#475a74',
    goldPin: '#d8be7a',
    goldFillet: '#dfc88b',
    grooveRgba: 'rgba(15, 23, 38, 0.34)',
  },
  // Deep royal Venetian cobalt ceramic with warm ivory twin bars & 18k gold pin
  blue: {
    topHex: '#204eb8',
    midHex: '#16398c',
    botHex: '#0d255e',
    barHex: '#f1f5fb',
    barHighlight: '#ffffff',
    goldPin: '#e8c468',
    goldFillet: '#ebd083',
    grooveRgba: 'rgba(4, 10, 28, 0.42)',
  },
  // Deep Colombian emerald ceramic with warm alabaster-ivory twin bars & warm gold pin
  green: {
    topHex: '#0f8252',
    midHex: '#0a613c',
    botHex: '#063f26',
    barHex: '#f4f2e8',
    barHighlight: '#fffef8',
    goldPin: '#e7c162',
    goldFillet: '#edd07f',
    grooveRgba: 'rgba(2, 20, 13, 0.42)',
  },
  // Venetian crimson ruby ceramic with warm rose-ivory twin bars & rose-champagne gold pin
  red: {
    topHex: '#b81d38',
    midHex: '#8f1329',
    botHex: '#5e0a1a',
    barHex: '#f8f0eb',
    barHighlight: '#fffaf7',
    goldPin: '#ebb986',
    goldFillet: '#f1caa1',
    grooveRgba: 'rgba(26, 2, 8, 0.44)',
  },
  // Deep obsidian-charcoal ceramic with smoked champagne-pewter twin bars & brushed pale gold pin
  black: {
    topHex: '#2f2b3a',
    midHex: '#201c28',
    botHex: '#131018',
    barHex: '#d5cfe0',
    barHighlight: '#ede8f5',
    goldPin: '#e0c682',
    goldFillet: '#e5ce92',
    grooveRgba: 'rgba(5, 3, 10, 0.56)',
  },
  // 24k brushed Venetian bullion with antique bronze milled flutes & bright gold fillet
  gold: {
    topHex: '#f2c85b',
    midHex: '#d8a534',
    botHex: '#9c6c13',
    barHex: '#fff4c4',
    barHighlight: '#fffbe6',
    goldPin: '#734908',
    goldFillet: '#fff0b3',
    grooveRgba: 'rgba(62, 34, 3, 0.48)',
  },
};

/**
 * Shared exact UV layout metrics matching TokenBank's 17-point (16-segment) LatheGeometry:
 * - y = 0..16:     inner top well wall (concealed underneath machined bezel collar)
 * - y = 16..48:    visible top flat ceramic rim (bezel outer foot ends around y = 20)
 * - y = 48..96:    upper rounded chamfer
 * - y = 96..160:   vertical outer cylindrical wall (visible along stacked edges)
 * - y = 160..208:  lower rounded chamfer
 * - y = 208..240:  underside flat rim
 * - y = 240..256:  inner underside wall
 */
const RIM_W = 1024;
const RIM_H = 256;
const MOTIF_COUNT = 6;
const MOTIF_STEP = RIM_W / MOTIF_COUNT;
const BAR_W = 11.5;
const PIN_W = 7.0;
const GAP_W = 2.0;

/**
 * Monaco / Venetian luxury porcelain-and-gold inlay texture for sculpted 3D poker-chip rims.
 * Replaces blocky stripes with 6 refined twin-bar inlays flanking a delicate antique-gold pin,
 * a continuous brushed-gold fillet pinstripe near the bezel lip, midpoint inlaid gold lozenges,
 * and fine vertical micro-knurling (or 24k milled coin reeding for Gold Bullion).
 */
export function getLuxuryChipRimTexture(color: TokenColor): THREE.CanvasTexture {
  return createCachedTexture(
    `luxury-chip-rim-v1-${color}`,
    RIM_W,
    RIM_H,
    (ctx, w, h) => {
      const pal = LUXURY_RIM_PALETTES[color];
      const isGold = color === 'gold';

      // Base porcelain / 24k bullion vertical gradient across top rim -> chamfer -> side wall -> underside
      const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
      baseGrad.addColorStop(0.0, pal.topHex);
      baseGrad.addColorStop(0.2, pal.topHex);
      baseGrad.addColorStop(0.42, pal.midHex);
      baseGrad.addColorStop(0.58, pal.midHex);
      baseGrad.addColorStop(0.84, pal.botHex);
      baseGrad.addColorStop(1.0, pal.botHex);
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle sculpted ceramic curvature lighting
      const curveGrad = ctx.createLinearGradient(0, 0, 0, h);
      curveGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.25)');
      curveGrad.addColorStop(0.08, 'rgba(255, 255, 255, 0.14)');
      curveGrad.addColorStop(0.24, 'rgba(255, 255, 255, 0.07)');
      curveGrad.addColorStop(0.38, 'rgba(255, 255, 255, 0.10)');
      curveGrad.addColorStop(0.5, 'rgba(0, 0, 0, 0.04)');
      curveGrad.addColorStop(0.64, 'rgba(0, 0, 0, 0.16)');
      curveGrad.addColorStop(0.82, 'rgba(0, 0, 0, 0.24)');
      curveGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.34)');
      ctx.fillStyle = curveGrad;
      ctx.fillRect(0, 0, w, h);

      // Continuous brushed-gold fillet pinstripe right outside the metallic bezel collar (top & underside)
      const drawFilletBand = (yCenter: number) => {
        ctx.fillStyle = pal.grooveRgba;
        ctx.fillRect(0, yCenter - 3.5, w, 7);
        const fGrad = ctx.createLinearGradient(0, yCenter - 2, 0, yCenter + 2);
        fGrad.addColorStop(0, '#fff7d6');
        fGrad.addColorStop(0.5, pal.goldFillet);
        fGrad.addColorStop(1, '#9a7426');
        ctx.fillStyle = fGrad;
        ctx.fillRect(0, yCenter - 2, w, 4);
      };
      drawFilletBand(24.5);
      drawFilletBand(h - 24.5);

      if (isGold) {
        // 24k Venetian bullion: continuous crisp milled coin reeding around vertical side wall
        const reedCount = 128;
        const reedW = w / reedCount;
        for (let i = 0; i < reedCount; i++) {
          const rx = i * reedW;
          ctx.fillStyle = 'rgba(72, 41, 4, 0.42)';
          ctx.fillRect(rx, 92, reedW * 0.42, 72);
          ctx.fillStyle = 'rgba(255, 248, 212, 0.32)';
          ctx.fillRect(rx + reedW * 0.42, 92, reedW * 0.35, 72);
        }

        // 6 subtle recessed antique-bronze bullion cartouche accents framing the top rim
        for (let i = 0; i < MOTIF_COUNT; i++) {
          const cx = (i + 0.5) * MOTIF_STEP;
          ctx.fillStyle = 'rgba(78, 44, 5, 0.38)';
          ctx.fillRect(cx - 18, 30, 36, 15);
          ctx.fillStyle = '#fff3be';
          ctx.fillRect(cx - 15, 32.5, 30, 10);
          ctx.fillStyle = '#b47c18';
          ctx.fillRect(cx - 11, 35, 22, 5);

          // Underside matching bullion accent
          ctx.fillStyle = 'rgba(78, 44, 5, 0.38)';
          ctx.fillRect(cx - 18, h - 45, 36, 15);
          ctx.fillStyle = '#ebd07e';
          ctx.fillRect(cx - 15, h - 42.5, 30, 10);

          // Delicate midpoint crown diamond engraving on top rim (seamless at u=0/u=1 wrap)
          const drawGoldLozenge = (lx: number, ly: number) => {
            ctx.save();
            ctx.translate(lx, ly);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = 'rgba(78, 44, 5, 0.45)';
            ctx.fillRect(-4.5, -4.5, 9, 9);
            ctx.fillStyle = '#fff5ca';
            ctx.fillRect(-3.0, -3.0, 6, 6);
            ctx.restore();
          };
          const mx = i * MOTIF_STEP;
          drawGoldLozenge(mx, 37.5);
          drawGoldLozenge(mx, h - 37.5);
          if (i === 0) {
            drawGoldLozenge(w, 37.5);
            drawGoldLozenge(w, h - 37.5);
          }
        }
      } else {
        // 6 refined twin-bar porcelain-and-gold inlay motifs wrapping seamlessly over chamfer & outer wall
        const inlayTop = 28;
        const inlayH = h - 56;
        for (let i = 0; i < MOTIF_COUNT; i++) {
          const cx = (i + 0.5) * MOTIF_STEP;
          const pinLeft = cx - PIN_W / 2;
          const leftBarX = pinLeft - GAP_W - BAR_W;
          const rightBarX = cx + PIN_W / 2 + GAP_W;

          // Recessed micro-groove channels framing the twin bars & gold center pin
          ctx.fillStyle = pal.grooveRgba;
          ctx.fillRect(leftBarX - 1.8, inlayTop, BAR_W * 2 + PIN_W + GAP_W * 2 + 3.6, inlayH);

          // Left & right crisp porcelain twin bars with delicate chamfer shading
          const barGrad = ctx.createLinearGradient(0, inlayTop, 0, inlayTop + inlayH);
          barGrad.addColorStop(0, pal.barHighlight);
          barGrad.addColorStop(0.28, pal.barHex);
          barGrad.addColorStop(0.55, pal.barHex);
          barGrad.addColorStop(1, pal.barHex);
          ctx.fillStyle = barGrad;
          ctx.fillRect(leftBarX, inlayTop, BAR_W, inlayH);
          ctx.fillRect(rightBarX, inlayTop, BAR_W, inlayH);

          // Subtle top-chamfer specular sheen on the twin porcelain bars
          ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.fillRect(leftBarX, 46, BAR_W, 24);
          ctx.fillRect(rightBarX, 46, BAR_W, 24);

          // Fine antique-gold center accent bar between the twin bars
          const pinGrad = ctx.createLinearGradient(pinLeft, 0, pinLeft + PIN_W, 0);
          pinGrad.addColorStop(0, '#a8812d');
          pinGrad.addColorStop(0.45, '#fff3c4');
          pinGrad.addColorStop(0.7, pal.goldPin);
          pinGrad.addColorStop(1, '#8c661c');
          ctx.fillStyle = pinGrad;
          ctx.fillRect(pinLeft, inlayTop, PIN_W, inlayH);

          // Delicate midpoint inlaid gold diamond lozenge on top flat rim (between twin-bar motifs)
          const drawMidLozenge = (lx: number, ly: number) => {
            ctx.save();
            ctx.translate(lx, ly);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = pal.grooveRgba;
            ctx.fillRect(-5, -5, 10, 10);
            ctx.fillStyle = pal.goldFillet;
            ctx.fillRect(-3.4, -3.4, 6.8, 6.8);
            ctx.restore();
          };
          const midX = i * MOTIF_STEP;
          drawMidLozenge(midX, 38);
          drawMidLozenge(midX, h - 38);
          // Wrap seam half-lozenge at x = w for i === 0
          if (i === 0) {
            drawMidLozenge(w, 38);
            drawMidLozenge(w, h - 38);
          }
        }

        // Fine vertical tactile ceramic micro-knurling along the outer cylindrical wall
        for (let x = 0; x < w; x += 6) {
          ctx.fillStyle =
            x % 12 === 0
              ? 'rgba(255, 255, 255, 0.055)'
              : 'rgba(0, 0, 0, 0.08)';
          ctx.fillRect(x, 96, 2, 64);
        }
      }

      // Subtle tactile porcelain grain
      drawCeramicMicroGrain(ctx, w, h, 3, 0.03, 0.035);
    },
    {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      scale: getGpuProfile().chipRimScale,
    },
  );
}

/**
 * Paired non-color PBR maps (roughness, metalness, bump) aligned 1:1 with getLuxuryChipRimTexture.
 * Separates tactile satin porcelain from gleaming metallic gold inlays and milled edge knurling.
 */
export function getLuxuryChipRimPbrMaps(isGold = false): ChipPbrMapSet {
  const key = isGold ? 'luxury-chip-rim-pbr-gold-v2' : 'luxury-chip-rim-pbr-ceramic-v2';
  const cached = pbrCache.get(key);
  if (cached) return cached;

  const w = RIM_W;
  const h = RIM_H;
  const inlayTop = 28;
  const inlayH = h - 56;

  const metalnessMap = createCachedDataTexture(
    `${key}-metal`,
    w,
    h,
    (ctx) => {
      if (isGold) {
        ctx.fillStyle = '#e4e4e4';
        ctx.fillRect(0, 0, w, h);
        // Slightly oxidized recessed coin reeding valleys
        const reedCount = 128;
        const reedW = w / reedCount;
        ctx.fillStyle = '#a4a4a4';
        for (let i = 0; i < reedCount; i++) {
          ctx.fillRect(i * reedW, 92, reedW * 0.42, 72);
        }
        return;
      }

      // Pure non-metallic porcelain base (prevents dark metallic shifts on white porcelain chips!)
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      // Metallic brushed-gold fillet pinstripes (top & underside)
      ctx.fillStyle = '#d4d4d4';
      ctx.fillRect(0, 22.5, w, 4);
      ctx.fillRect(0, h - 26.5, w, 4);

      // Metallic gold center pin bars + midpoint diamond lozenges
      for (let i = 0; i < MOTIF_COUNT; i++) {
        const cx = (i + 0.5) * MOTIF_STEP;
        ctx.fillStyle = '#d4d4d4';
        ctx.fillRect(cx - PIN_W / 2, inlayTop, PIN_W, inlayH);

        const drawLozenge = (lx: number, ly: number) => {
          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#d4d4d4';
          ctx.fillRect(-3.6, -3.6, 7.2, 7.2);
          ctx.restore();
        };
        const mx = i * MOTIF_STEP;
        drawLozenge(mx, 38);
        drawLozenge(mx, h - 38);
        if (i === 0) {
          drawLozenge(w, 38);
          drawLozenge(w, h - 38);
        }
      }
    },
    { wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping },
  );

  const roughnessMap = createCachedDataTexture(
    `${key}-rough`,
    w,
    h,
    (ctx) => {
      if (isGold) {
        // Satin brushed 24k gold (~0.28)
        ctx.fillStyle = '#484848';
        ctx.fillRect(0, 0, w, h);
        // Polished fillets (~0.20)
        ctx.fillStyle = '#333333';
        ctx.fillRect(0, 22.5, w, 4);
        ctx.fillRect(0, h - 26.5, w, 4);
        // Slightly rougher recessed milled reeding channels (~0.46)
        const reedCount = 128;
        const reedW = w / reedCount;
        ctx.fillStyle = '#757575';
        for (let i = 0; i < reedCount; i++) {
          ctx.fillRect(i * reedW, 92, reedW * 0.42, 72);
        }
        return;
      }

      // Matte-satin Monaco porcelain ceramic body (~0.66 — glare-free even on white porcelain!)
      ctx.fillStyle = '#a8a8a8';
      ctx.fillRect(0, 0, w, h);

      // Slightly smoother glazed twin inlay bars (~0.56) + satin gold pin (~0.28)
      for (let i = 0; i < MOTIF_COUNT; i++) {
        const cx = (i + 0.5) * MOTIF_STEP;
        const pinLeft = cx - PIN_W / 2;
        const leftBarX = pinLeft - GAP_W - BAR_W;
        const rightBarX = cx + PIN_W / 2 + GAP_W;

        ctx.fillStyle = '#8f8f8f';
        ctx.fillRect(leftBarX, inlayTop, BAR_W, inlayH);
        ctx.fillRect(rightBarX, inlayTop, BAR_W, inlayH);

        ctx.fillStyle = '#484848';
        ctx.fillRect(pinLeft, inlayTop, PIN_W, inlayH);
      }

      // Satin-gold fillets (~0.28)
      ctx.fillStyle = '#484848';
      ctx.fillRect(0, 22.5, w, 4);
      ctx.fillRect(0, h - 26.5, w, 4);

      drawCeramicMicroGrain(ctx, w, h, 3, 0.05, 0.06);
    },
    { wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping },
  );

  const bumpMap = createCachedDataTexture(
    `${key}-bump`,
    w,
    h,
    (ctx) => {
      ctx.fillStyle = '#888888';
      ctx.fillRect(0, 0, w, h);

      // Raised gold fillets with recessed flanking micro-grooves
      const drawFilletBump = (yCenter: number) => {
        ctx.fillStyle = '#383838';
        ctx.fillRect(0, yCenter - 3.5, w, 7);
        ctx.fillStyle = '#c4c4c4';
        ctx.fillRect(0, yCenter - 2, w, 4);
      };
      drawFilletBump(24.5);
      drawFilletBump(h - 24.5);

      if (isGold) {
        // Bold 128-tooth milled bullion edge reeding
        const reedCount = 128;
        const reedW = w / reedCount;
        for (let i = 0; i < reedCount; i++) {
          const rx = i * reedW;
          ctx.fillStyle = '#262626';
          ctx.fillRect(rx, 92, reedW * 0.44, 72);
          ctx.fillStyle = '#e0e0e0';
          ctx.fillRect(rx + reedW * 0.44, 92, reedW * 0.56, 72);
        }
        // Subtle cartouche relief
        for (let i = 0; i < MOTIF_COUNT; i++) {
          const cx = (i + 0.5) * MOTIF_STEP;
          ctx.fillStyle = '#484848';
          ctx.fillRect(cx - 18, 30, 36, 15);
          ctx.fillStyle = '#c2c2c2';
          ctx.fillRect(cx - 15, 32.5, 30, 10);
        }
      } else {
        // Crisp recessed micro-grooves flanking the twin porcelain bars & gold center pin
        for (let i = 0; i < MOTIF_COUNT; i++) {
          const cx = (i + 0.5) * MOTIF_STEP;
          const pinLeft = cx - PIN_W / 2;
          const leftBarX = pinLeft - GAP_W - BAR_W;
          const rightBarX = cx + PIN_W / 2 + GAP_W;

          ctx.fillStyle = '#3c3c3c';
          ctx.fillRect(leftBarX - 1.8, inlayTop, BAR_W * 2 + PIN_W + GAP_W * 2 + 3.6, inlayH);
          ctx.fillStyle = '#9a9a9a';
          ctx.fillRect(leftBarX, inlayTop, BAR_W, inlayH);
          ctx.fillRect(rightBarX, inlayTop, BAR_W, inlayH);
          ctx.fillStyle = '#b8b8b8';
          ctx.fillRect(pinLeft, inlayTop, PIN_W, inlayH);
        }

        // Fine vertical tactile ceramic micro-knurling on outer wall
        for (let x = 0; x < w; x += 6) {
          ctx.fillStyle = x % 12 === 0 ? '#a8a8a8' : '#646464';
          ctx.fillRect(x, 96, 2.2, 64);
        }
      }
    },
    { wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping },
  );

  const bundle: ChipPbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  pbrCache.set(key, bundle);
  return bundle;
}

interface WatchDialPalette {
  center: string;
  mid: string;
  edge: string;
  ray: string;
  ring: string;
  bead: string;
}

const WATCH_DIAL_PALETTES: Record<TokenColor, WatchDialPalette> = {
  // Deep midnight slate-navy velvet dial so the white Diamond pops with razor brilliance
  white: {
    center: '#2e3c54',
    mid: '#1b2538',
    edge: '#0e1522',
    ray: 'rgba(219, 234, 254, 0.13)',
    ring: 'rgba(214, 228, 246, 0.48)',
    bead: 'rgba(235, 244, 255, 0.62)',
  },
  // Deep royal indigo-sapphire enamel dial
  blue: {
    center: '#152d63',
    mid: '#0c1b40',
    edge: '#060e24',
    ray: 'rgba(147, 197, 253, 0.13)',
    ring: 'rgba(186, 218, 255, 0.42)',
    bead: 'rgba(219, 234, 254, 0.56)',
  },
  // Rich Colombian malachite-emerald enamel dial
  green: {
    center: '#0e402d',
    mid: '#08261a',
    edge: '#04140d',
    ray: 'rgba(110, 231, 183, 0.13)',
    ring: 'rgba(229, 193, 106, 0.42)',
    bead: 'rgba(246, 224, 152, 0.56)',
  },
  // Deep Venetian garnet-crimson enamel dial
  red: {
    center: '#4d1021',
    mid: '#2d0812',
    edge: '#160308',
    ray: 'rgba(253, 164, 175, 0.13)',
    ring: 'rgba(238, 186, 150, 0.44)',
    bead: 'rgba(252, 212, 182, 0.56)',
  },
  // Luminous smoked champagne-pewter satin dial so the jet-obsidian Onyx lozenge pops dramatically!
  black: {
    center: '#5b5270',
    mid: '#3e3750',
    edge: '#231e2e',
    ray: 'rgba(232, 224, 248, 0.15)',
    ring: 'rgba(228, 216, 242, 0.52)',
    bead: 'rgba(245, 236, 255, 0.65)',
  },
  // Deep burnished Venetian amber-bronze dial framing the 24k sculpted Royal Crown medallion
  gold: {
    center: '#664511',
    mid: '#3d2807',
    edge: '#1e1302',
    ray: 'rgba(254, 240, 138, 0.18)',
    ring: 'rgba(254, 236, 146, 0.52)',
    bead: 'rgba(255, 247, 194, 0.68)',
  },
};

/**
 * Watch-dial sunburst guilloche enamel texture for the recessed center dish of sculpted 3D chips.
 * Tailored per gem color to maximize figure-ground brilliance behind every bespoke 3D crystal.
 */
export function getLuxuryChipWellTexture(color: TokenColor): THREE.CanvasTexture {
  return createCachedTexture(`luxury-chip-well-v1-${color}`, 512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const R = w / 2;
    const pal = WATCH_DIAL_PALETTES[color];

    // Base watch-dial radial enamel gradient
    const bg = ctx.createRadialGradient(cx, cy, R * 0.06, cx, cy, R);
    bg.addColorStop(0, pal.center);
    bg.addColorStop(0.58, pal.mid);
    bg.addColorStop(1, pal.edge);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 48 delicate Breguet-style sunburst guilloche rays radiating from setting center
    ctx.save();
    ctx.translate(cx, cy);
    const rayCount = 48;
    for (let i = 0; i < rayCount; i++) {
      const a0 = (i * Math.PI * 2) / rayCount;
      const a1 = a0 + (Math.PI * 2) / (rayCount * 2.1);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R * 0.96, a0, a1);
      ctx.closePath();
      ctx.fillStyle = pal.ray;
      ctx.fill();
    }
    ctx.restore();

    // Fine engine-turned concentric guilloche hairline track cleanly framing every 3D gemstone bezel
    ctx.strokeStyle = pal.ring;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.935, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = pal.ring;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.885, 0, Math.PI * 2);
    ctx.stroke();

    // 36 micro-beaded watch chapter pearls nestled between the twin chapter rings
    const beadCount = 36;
    const beadTrackR = R * 0.91;
    ctx.fillStyle = pal.bead;
    for (let i = 0; i < beadCount; i++) {
      const a = (i * Math.PI * 2) / beadCount;
      const bx = cx + Math.cos(a) * beadTrackR;
      const by = cy + Math.sin(a) * beadTrackR;
      ctx.beginPath();
      ctx.arc(bx, by, i % 3 === 0 ? 2.4 : 1.45, 0, Math.PI * 2);
      ctx.fill();
    }

    // Recessed perimeter shadow where the machined bezel wall drops onto the enamel dial
    const ao = ctx.createRadialGradient(cx, cy, R * 0.74, cx, cy, R);
    ao.addColorStop(0, 'rgba(0, 0, 0, 0)');
    ao.addColorStop(0.76, 'rgba(0, 0, 0, 0.16)');
    ao.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
    ctx.fillStyle = ao;
    ctx.fillRect(0, 0, w, h);
  }, { scale: getGpuProfile().chipWellScale });
}

/** Paired non-color PBR maps for the watch-dial sunburst guilloche enamel well */
export function getLuxuryChipWellPbrMaps(): ChipPbrMapSet {
  const key = 'luxury-chip-well-pbr-v2';
  const cached = pbrCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 512;
  const cx = w / 2;
  const cy = h / 2;
  const R = w / 2;

  const metalnessMap = createCachedDataTexture(`${key}-metal`, w, h, (ctx) => {
    ctx.fillStyle = '#080808';
    ctx.fillRect(0, 0, w, h);

    // Metallic chapter rings & 36 chapter beads
    ctx.strokeStyle = '#c8c8c8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.935, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.885, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#d4d4d4';
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI * 2) / 36;
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(a) * R * 0.91,
        cy + Math.sin(a) * R * 0.91,
        i % 3 === 0 ? 2.5 : 1.5,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  });

  const roughnessMap = createCachedDataTexture(`${key}-rough`, w, h, (ctx) => {
    // Anti-glare satin watch-dial enamel (~0.56) with subtle sunburst ray sheen (~0.48)
    ctx.fillStyle = '#909090';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 48; i++) {
      const a0 = (i * Math.PI * 2) / 48;
      const a1 = a0 + (Math.PI * 2) / 96;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R, a0, a1);
      ctx.closePath();
      ctx.fillStyle = '#7a7a7a';
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = '#4c4c4c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.91, 0, Math.PI * 2);
    ctx.stroke();
  });

  const bumpMap = createCachedDataTexture(`${key}-bump`, w, h, (ctx) => {
    ctx.fillStyle = '#787878';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI * 2) / 48;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
      ctx.strokeStyle = '#929292';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = '#b8b8b8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.935, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.885, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#d4d4d4';
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI * 2) / 36;
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(a) * R * 0.91,
        cy + Math.sin(a) * R * 0.91,
        i % 3 === 0 ? 2.4 : 1.5,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  });

  const bundle: ChipPbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  pbrCache.set(key, bundle);
  return bundle;
}

interface EmptyWellTheme {
  ringMain: string;
  ringHighlight: string;
  emblemFill: string;
  emblemStroke: string;
  facetStroke: string;
  badgeRing: string;
}

const EMPTY_WELL_THEMES: Record<TokenColor, EmptyWellTheme> = {
  white: {
    ringMain: 'rgba(218, 232, 248, 0.72)',
    ringHighlight: 'rgba(248, 252, 255, 0.88)',
    emblemFill: 'rgba(210, 228, 246, 0.22)',
    emblemStroke: 'rgba(228, 240, 252, 0.68)',
    facetStroke: 'rgba(214, 230, 248, 0.44)',
    badgeRing: 'rgba(220, 234, 248, 0.68)',
  },
  blue: {
    ringMain: 'rgba(59, 130, 246, 0.76)',
    ringHighlight: 'rgba(147, 197, 253, 0.82)',
    emblemFill: 'rgba(59, 130, 246, 0.24)',
    emblemStroke: 'rgba(125, 184, 252, 0.72)',
    facetStroke: 'rgba(96, 165, 250, 0.44)',
    badgeRing: 'rgba(78, 146, 248, 0.72)',
  },
  green: {
    ringMain: 'rgba(20, 174, 118, 0.76)',
    ringHighlight: 'rgba(110, 231, 183, 0.8)',
    emblemFill: 'rgba(16, 158, 106, 0.24)',
    emblemStroke: 'rgba(94, 224, 174, 0.72)',
    facetStroke: 'rgba(52, 211, 153, 0.44)',
    badgeRing: 'rgba(30, 184, 126, 0.72)',
  },
  red: {
    ringMain: 'rgba(216, 46, 78, 0.78)',
    ringHighlight: 'rgba(253, 164, 175, 0.82)',
    emblemFill: 'rgba(210, 38, 70, 0.24)',
    emblemStroke: 'rgba(248, 124, 148, 0.74)',
    facetStroke: 'rgba(251, 113, 133, 0.46)',
    badgeRing: 'rgba(224, 58, 88, 0.74)',
  },
  black: {
    ringMain: 'rgba(154, 142, 182, 0.68)',
    ringHighlight: 'rgba(214, 206, 236, 0.82)',
    emblemFill: 'rgba(104, 92, 134, 0.28)',
    emblemStroke: 'rgba(198, 188, 224, 0.72)',
    facetStroke: 'rgba(166, 154, 198, 0.48)',
    badgeRing: 'rgba(168, 156, 198, 0.68)',
  },
  gold: {
    ringMain: 'rgba(224, 176, 64, 0.78)',
    ringHighlight: 'rgba(254, 240, 138, 0.84)',
    emblemFill: 'rgba(218, 166, 52, 0.24)',
    emblemStroke: 'rgba(245, 208, 108, 0.74)',
    facetStroke: 'rgba(234, 188, 82, 0.46)',
    badgeRing: 'rgba(232, 184, 72, 0.74)',
  },
};

type Pt2 = readonly [number, number];

function tracePoly(ctx: CanvasRenderingContext2D, pts: readonly Pt2[], closed = true): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  if (closed) ctx.closePath();
}

/**
 * Draws the exact iconic 32x32 GemBadge silhouette & minimalist engraved internal facet lines
 * as a refined low-relief ghost emblem inside a depleted chip tray well.
 */
function drawEngravedGhostGem(
  ctx: CanvasRenderingContext2D,
  color: TokenColor,
  cx: number,
  cy: number,
  scale: number,
  theme: EmptyWellTheme,
): void {
  ctx.save();
  ctx.translate(cx - 16 * scale, cy - 16 * scale);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const drawSilhouette = (
    outer: readonly Pt2[],
    innerPaths: readonly (readonly Pt2[])[],
    innerClosed: readonly (readonly Pt2[])[] = [],
  ) => {
    // Subtle recessed velvet shadow offset downward
    ctx.save();
    ctx.translate(0.35, 0.5);
    tracePoly(ctx, outer, true);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fill();
    ctx.restore();

    // Tinted recessed ghost fill
    tracePoly(ctx, outer, true);
    ctx.fillStyle = theme.emblemFill;
    ctx.fill();

    // Crisp internal facet engravings
    ctx.strokeStyle = theme.facetStroke;
    ctx.lineWidth = 0.52;
    for (const poly of innerClosed) {
      tracePoly(ctx, poly, true);
      ctx.stroke();
    }
    for (const seg of innerPaths) {
      tracePoly(ctx, seg, false);
      ctx.stroke();
    }

    // Recessed low-relief engraved outer silhouette
    tracePoly(ctx, outer, true);
    ctx.strokeStyle = theme.emblemStroke;
    ctx.lineWidth = 0.92;
    ctx.stroke();
  };

  switch (color) {
    case 'white': {
      // Exact 5-point classic Diamond silhouette from GemBadge.tsx
      const outer: Pt2[] = [
        [9, 5],
        [23, 5],
        [29.2, 12],
        [16, 28.5],
        [2.8, 12],
      ];
      drawSilhouette(outer, [
        [
          [2.8, 12],
          [29.2, 12],
        ],
        [
          [9, 5],
          [11.6, 8.6],
          [11.2, 12],
          [16, 28.5],
          [20.8, 12],
          [20.4, 8.6],
          [23, 5],
        ],
        [
          [11.6, 8.6],
          [20.4, 8.6],
        ],
      ]);
      break;
    }

    case 'blue': {
      // Exact 6-point upright Royal Hexagon Sapphire from GemBadge.tsx
      const outer: Pt2[] = [
        [16, 2.6],
        [26.4, 8.6],
        [26.4, 23.4],
        [16, 29.4],
        [5.6, 23.4],
        [5.6, 8.6],
      ];
      const table: Pt2[] = [
        [16, 7.8],
        [21.6, 11],
        [21.6, 21],
        [16, 24.2],
        [10.4, 21],
        [10.4, 11],
      ];
      drawSilhouette(
        outer,
        outer.map((p, i) => [p, table[i]]),
        [table],
      );
      break;
    }

    case 'green': {
      // Exact 8-point rectangular Step-Cut Emerald from GemBadge.tsx
      const outer: Pt2[] = [
        [9.6, 3],
        [22.4, 3],
        [27.6, 8.2],
        [27.6, 23.8],
        [22.4, 29],
        [9.6, 29],
        [4.4, 23.8],
        [4.4, 8.2],
      ];
      const step1: Pt2[] = [
        [11.5, 6.2],
        [20.5, 6.2],
        [24.4, 10.1],
        [24.4, 21.9],
        [20.5, 25.8],
        [11.5, 25.8],
        [7.6, 21.9],
        [7.6, 10.1],
      ];
      const table: Pt2[] = [
        [13.1, 9],
        [18.9, 9],
        [21.6, 11.7],
        [21.6, 20.3],
        [18.9, 23],
        [13.1, 23],
        [10.4, 20.3],
        [10.4, 11.7],
      ];
      drawSilhouette(
        outer,
        [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [outer[i], table[i]]),
        [step1, table],
      );
      break;
    }

    case 'red': {
      // Exact 6-point high-shouldered Royal Shield Ruby from GemBadge.tsx
      const outer: Pt2[] = [
        [16, 2.6],
        [26.8, 11.6],
        [22.6, 24.8],
        [16, 29.4],
        [9.4, 24.8],
        [5.2, 11.6],
      ];
      const table: Pt2[] = [
        [16, 8],
        [21.4, 13],
        [19.2, 20.8],
        [16, 23.4],
        [12.8, 20.8],
        [10.6, 13],
      ];
      drawSilhouette(
        outer,
        outer.map((p, i) => [p, table[i]]),
        [table],
      );
      break;
    }

    case 'black': {
      // Exact 4-point sharp vertical Marquise / Lozenge Onyx from GemBadge.tsx
      const outer: Pt2[] = [
        [16, 2],
        [27.4, 16],
        [16, 30],
        [4.6, 16],
      ];
      const table: Pt2[] = [
        [16, 8.2],
        [21.4, 16],
        [16, 23.8],
        [10.6, 16],
      ];
      drawSilhouette(
        outer,
        outer.map((p, i) => [p, table[i]]),
        [table],
      );
      break;
    }

    case 'gold': {
      // Venetian Royal Crown inside delicate milled coin ring from GemBadge.tsx
      ctx.beginPath();
      ctx.arc(16, 16, 12.2, 0, Math.PI * 2);
      ctx.strokeStyle = theme.facetStroke;
      ctx.lineWidth = 0.65;
      ctx.stroke();

      const crown: Pt2[] = [
        [9.8, 20.4],
        [8.6, 12.8],
        [12.6, 15.6],
        [16, 9.6],
        [19.4, 15.6],
        [23.4, 12.8],
        [22.2, 20.4],
      ];
      drawSilhouette(crown, [
        [
          [10.0, 18.4],
          [22.0, 18.4],
        ],
      ]);

      // 3 crown finial pearls
      ctx.fillStyle = theme.emblemStroke;
      for (const [fx, fy, fr] of [
        [16, 8.6, 1.05],
        [8.5, 11.9, 0.88],
        [23.5, 11.9, 0.88],
      ] as const) {
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }

  ctx.restore();
}

/**
 * Recessed 512x512 color-coded empty tray well texture rendered inside every bank slot.
 * Fully exposed when count === 0 so the player can immediately identify which gem color ran out
 * via both the muted color-coded outer inlay ring and the engraved iconic center gem silhouette.
 */
export function getEmptyChipWellTexture(color: TokenColor): THREE.CanvasTexture {
  return createCachedTexture(`empty-chip-well-v2-${color}`, 512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const R = w / 2;
    const theme = EMPTY_WELL_THEMES[color];

    // Deep recessed emerald-velvet socket floor harmonizing seamlessly with the inlaid wool carpet
    const floorGrad = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, R);
    floorGrad.addColorStop(0, '#0f201e');
    floorGrad.addColorStop(0.66, '#091514');
    floorGrad.addColorStop(0.9, '#050c0c');
    floorGrad.addColorStop(1, '#030708');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle soft velvet grain across empty tray floor
    drawCeramicMicroGrain(ctx, w, h, 4, 0.024, 0.032);

    // Subtle dark-enamel recessed outer track for the color-coded inlay ring
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.885, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.lineWidth = 22;
    ctx.stroke();

    // Distinct muted color-coded outer inlay ring (unmistakable gem-color identity when empty!)
    if (color === 'black') {
      // Onyx: dark obsidian inlay band framed by crisp twin smoked-silver metallic hairlines
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.885, 0, Math.PI * 2);
      ctx.strokeStyle = '#1b1724';
      ctx.lineWidth = 14;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.916, 0, Math.PI * 2);
      ctx.strokeStyle = theme.ringHighlight;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.854, 0, Math.PI * 2);
      ctx.strokeStyle = theme.ringMain;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.885, 0, Math.PI * 2);
      ctx.strokeStyle = theme.ringMain;
      ctx.lineWidth = 13;
      ctx.stroke();

      // Delicate upper-edge catchlight hairline along the color inlay ring
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.904, 0, Math.PI * 2);
      ctx.strokeStyle = theme.ringHighlight;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // Subtle recessed inner brass-tinted hairline framing the engraved center ghost emblem
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.72, 0, Math.PI * 2);
    ctx.strokeStyle = theme.facetStroke;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([7, 7]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Engraved low-relief center ghost emblem of this exact gem's iconic 32x32 silhouette
    drawEngravedGhostGem(ctx, color, cx, cy, 8.8, theme);

    // Subtle perimeter ambient occlusion shadow tucked beneath the outer bronze tray collar
    const rimAO = ctx.createRadialGradient(cx, cy, R * 0.82, cx, cy, R);
    rimAO.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rimAO.addColorStop(0.7, 'rgba(0, 0, 0, 0.22)');
    rimAO.addColorStop(1, 'rgba(0, 0, 0, 0.72)');
    ctx.fillStyle = rimAO;
    ctx.fillRect(0, 0, w, h);
  }, { scale: getGpuProfile().chipWellScale });
}

interface StackBadgePalette {
  bgLight: string;
  bgMid: string;
  bgDeep: string;
  stagedLight: string;
  stagedMid: string;
  stagedDeep: string;
  emptyLight: string;
  emptyDeep: string;
  innerFiligree: string;
  cornerDot: string;
  text: string;
  stagedText: string;
  textShadow: string;
  emptyText: string;
  isLightEnamel?: boolean;
}

/**
 * Full-bleed Antique Venetian fired-enamel jewel tablet palettes designed to sit recessed
 * inside the physical 3D sloped cast-bronze tally escutcheon housing.
 */
const STACK_BADGE_PALETTES: Record<TokenColor, StackBadgePalette> = {
  // Kiln-fired antique ivory-alabaster porcelain (calibrated so overhead bank light never blows out white)
  white: {
    bgLight: '#e3dfd3',
    bgMid: '#cbc8be',
    bgDeep: '#9da3ae',
    stagedLight: '#f3ead6',
    stagedMid: '#ddd0b2',
    stagedDeep: '#b49f76',
    emptyLight: '#495361',
    emptyDeep: '#262d37',
    innerFiligree: 'rgba(54, 68, 86, 0.5)',
    cornerDot: 'rgba(66, 80, 98, 0.6)',
    text: '#111824',
    stagedText: '#1a150e',
    textShadow: 'rgba(255, 255, 255, 0.42)',
    emptyText: 'rgba(218, 226, 236, 0.78)',
    isLightEnamel: true,
  },
  // Deep Prussian royal sapphire fired enamel
  blue: {
    bgLight: '#2b5cbc',
    bgMid: '#173982',
    bgDeep: '#091a42',
    stagedLight: '#386fd4',
    stagedMid: '#1e4699',
    stagedDeep: '#0d2252',
    emptyLight: '#23365e',
    emptyDeep: '#0f1a33',
    innerFiligree: 'rgba(220, 204, 162, 0.48)',
    cornerDot: 'rgba(232, 214, 170, 0.64)',
    text: '#fdf8ec',
    stagedText: '#fff6d6',
    textShadow: 'rgba(4, 10, 28, 0.88)',
    emptyText: 'rgba(176, 202, 240, 0.78)',
  },
  // Deep Florentine pine-emerald fired enamel
  green: {
    bgLight: '#197952',
    bgMid: '#0d4e34',
    bgDeep: '#052518',
    stagedLight: '#228f63',
    stagedMid: '#125f40',
    stagedDeep: '#073020',
    emptyLight: '#194030',
    emptyDeep: '#0a1f17',
    innerFiligree: 'rgba(232, 208, 146, 0.5)',
    cornerDot: 'rgba(242, 220, 158, 0.66)',
    text: '#fdf8ec',
    stagedText: '#fff6d6',
    textShadow: 'rgba(2, 16, 10, 0.88)',
    emptyText: 'rgba(156, 208, 180, 0.78)',
  },
  // Deep Venetian carmine-ruby fired enamel
  red: {
    bgLight: '#a4223a',
    bgMid: '#701123',
    bgDeep: '#3a0610',
    stagedLight: '#bc2c46',
    stagedMid: '#86172c',
    stagedDeep: '#480a16',
    emptyLight: '#541d28',
    emptyDeep: '#260b11',
    innerFiligree: 'rgba(242, 204, 174, 0.5)',
    cornerDot: 'rgba(248, 216, 188, 0.66)',
    text: '#fdf8ec',
    stagedText: '#fff6d6',
    textShadow: 'rgba(30, 3, 8, 0.9)',
    emptyText: 'rgba(228, 168, 176, 0.78)',
  },
  // Deep smoked obsidian-plum fired enamel
  black: {
    bgLight: '#493f5e',
    bgMid: '#282236',
    bgDeep: '#120e1b',
    stagedLight: '#594d72',
    stagedMid: '#342c46',
    stagedDeep: '#191426',
    emptyLight: '#332d40',
    emptyDeep: '#17141f',
    innerFiligree: 'rgba(224, 210, 236, 0.46)',
    cornerDot: 'rgba(236, 222, 246, 0.6)',
    text: '#fbf5e8',
    stagedText: '#fff6d6',
    textShadow: 'rgba(0, 0, 0, 0.92)',
    emptyText: 'rgba(198, 190, 216, 0.78)',
  },
  // Rich burnished 22k ducat-gold fired enamel
  gold: {
    bgLight: '#e4be64',
    bgMid: '#b58429',
    bgDeep: '#6b470c',
    stagedLight: '#efd07e',
    stagedMid: '#c49234',
    stagedDeep: '#785010',
    emptyLight: '#5e471d',
    emptyDeep: '#2c200b',
    innerFiligree: 'rgba(50, 30, 4, 0.48)',
    cornerDot: 'rgba(60, 36, 6, 0.6)',
    text: '#190e02',
    stagedText: '#190e02',
    textShadow: 'rgba(255, 242, 198, 0.36)',
    emptyText: 'rgba(232, 204, 134, 0.78)',
    isLightEnamel: true,
  },
};

/** Traces a symmetric 45°-chamfered octagon matching our 3D cast-bronze tally pocket */
function traceChamferedOctagon(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  inset: number,
  chamfer: number,
): void {
  const x0 = inset;
  const y0 = inset;
  const x1 = w - inset;
  const y1 = h - inset;
  const c = chamfer;
  ctx.beginPath();
  ctx.moveTo(x0 + c, y0);
  ctx.lineTo(x1 - c, y0);
  ctx.lineTo(x1, y0 + c);
  ctx.lineTo(x1, y1 - c);
  ctx.lineTo(x1 - c, y1);
  ctx.lineTo(x0 + c, y1);
  ctx.lineTo(x0, y1 - c);
  ctx.lineTo(x0, y0 + c);
  ctx.closePath();
}

/**
 * Full-bleed Antique Venetian fired-enamel jewel tablet texture mapped cleanly onto the
 * recessed sloped octagonal face of each stack's physical 3D cast-bronze tally escutcheon.
 */
export function getTokenStackBadgeTexture(
  label: string,
  color: TokenColor,
  variant: 'default' | 'staged' | 'empty' = 'default',
): THREE.CanvasTexture {
  const w = 256;
  const h = 256;

  return createCachedTexture(
    `token-stack-badge-v8-${variant}-${color}-${label}`,
    w,
    h,
    (ctx, cw, ch) => {
      const pal = STACK_BADGE_PALETTES[color];
      const cx = cw / 2;
      const cy = ch / 2;

      // 1. Full-bleed kiln-fired jewel enamel base gradient (deep satin glaze, zero milky washout)
      if (variant === 'empty') {
        const bgGrad = ctx.createRadialGradient(
          cx - 18,
          cy - 24,
          12,
          cx,
          cy,
          cw * 0.72,
        );
        bgGrad.addColorStop(0, pal.emptyLight);
        bgGrad.addColorStop(1, pal.emptyDeep);
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, cw, ch);
      } else {
        const bgGrad = ctx.createRadialGradient(
          cx - 24,
          cy - 30,
          14,
          cx,
          cy,
          cw * 0.76,
        );
        bgGrad.addColorStop(0, pal.bgLight);
        bgGrad.addColorStop(0.54, pal.bgMid);
        bgGrad.addColorStop(1, pal.bgDeep);
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, cw, ch);
      }

      // Subtle tactile vitreous enamel micro-grain
      drawCeramicMicroGrain(ctx, cw, ch, 4, 0.018, 0.022);

      // 2. Recessed perimeter AO shadow cast by the surrounding physical 3D bronze pocket walls
      // Matches the exact 3D octagonal chamfer geometry (chamfer ≈ 28px on 256px)
      ctx.save();
      traceChamferedOctagon(ctx, cw, ch, 0, 28);
      ctx.strokeStyle = 'rgba(4, 3, 2, 0.26)';
      ctx.lineWidth = 24;
      ctx.stroke();

      traceChamferedOctagon(ctx, cw, ch, 0, 28);
      ctx.strokeStyle = 'rgba(4, 3, 2, 0.38)';
      ctx.lineWidth = 13;
      ctx.stroke();

      traceChamferedOctagon(ctx, cw, ch, 0, 28);
      ctx.strokeStyle = 'rgba(2, 2, 1, 0.56)';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();

      // 3. Delicate engraved octagonal champagne hairline frame + antique corner micro-pips
      if (variant === 'staged') {
        ctx.save();
        const goldGrad = ctx.createLinearGradient(16, 16, cw - 16, ch - 16);
        goldGrad.addColorStop(0, '#fff4ca');
        goldGrad.addColorStop(0.5, '#e8c268');
        goldGrad.addColorStop(1, '#b98d34');
        ctx.shadowColor = 'rgba(246, 208, 114, 0.65)';
        ctx.shadowBlur = 10;
        traceChamferedOctagon(ctx, cw, ch, 17, 22);
        ctx.strokeStyle = goldGrad;
        ctx.lineWidth = 3.4;
        ctx.stroke();
        ctx.restore();

        traceChamferedOctagon(ctx, cw, ch, 24, 19);
        ctx.strokeStyle = pal.isLightEnamel
          ? 'rgba(146, 106, 30, 0.45)'
          : 'rgba(255, 238, 182, 0.48)';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      } else {
        traceChamferedOctagon(ctx, cw, ch, 18, 22);
        ctx.strokeStyle =
          variant === 'empty'
            ? 'rgba(208, 196, 168, 0.22)'
            : pal.innerFiligree;
        ctx.lineWidth = variant === 'empty' ? 1.8 : 2.2;
        ctx.stroke();
      }

      // Four tiny engraved antique diamond corner micro-dots nestled cleanly inside each chamfer corner
      const dotInset = 36;
      const dotColor =
        variant === 'staged'
          ? pal.isLightEnamel
            ? '#a87d24'
            : '#fce6a6'
          : variant === 'empty'
            ? 'rgba(208, 196, 168, 0.26)'
            : pal.cornerDot;
      const dotR = variant === 'staged' ? 3.2 : 2.4;
      ctx.fillStyle = dotColor;
      for (const [dx, dy] of [
        [dotInset, dotInset],
        [cw - dotInset, dotInset],
        [cw - dotInset, ch - dotInset],
        [dotInset, ch - dotInset],
      ] as const) {
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-dotR, -dotR, dotR * 2, dotR * 2);
        ctx.restore();
      }

      // 4. Crisp classical Renaissance serif numeral optically centered inside the enamel tablet
      const isMultiChar = label.length >= 2;
      const fontSize =
        variant === 'staged'
          ? 122
          : variant === 'empty'
            ? 136
            : isMultiChar
              ? 122
              : 146;
      const fontWeight = variant === 'empty' ? '600' : '700';
      ctx.font = `${fontWeight} ${fontSize}px "Cinzel", "Times New Roman", "Baskerville", serif`;
      ctx.textAlign = 'center';

      // Exact optical vertical centering using actual glyph ink metrics (immune to font baseline variance)
      ctx.textBaseline = 'alphabetic';
      const metrics = ctx.measureText(label);
      const hasInkMetrics =
        typeof metrics.actualBoundingBoxAscent === 'number' &&
        metrics.actualBoundingBoxAscent > 0;
      const drawY = hasInkMetrics
        ? cy + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) * 0.5
        : cy + fontSize * 0.34;

      if (variant === 'empty') {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = pal.emptyText;
        ctx.fillText(label, cx, drawY);
        ctx.restore();
      } else {
        ctx.save();
        ctx.shadowColor =
          variant === 'staged' && !pal.isLightEnamel
            ? 'rgba(8, 4, 1, 0.94)'
            : pal.textShadow;
        ctx.shadowBlur = pal.isLightEnamel ? 2.5 : 8;
        ctx.shadowOffsetY = pal.isLightEnamel ? 1.2 : 3;
        if (!pal.isLightEnamel) {
          ctx.lineWidth = variant === 'staged' ? 5 : 3;
          ctx.strokeStyle = 'rgba(6, 4, 2, 0.62)';
          ctx.strokeText(label, cx, drawY);
        }
        ctx.fillStyle = variant === 'staged' ? pal.stagedText : pal.text;
        ctx.fillText(label, cx, drawY);
        ctx.restore();
      }
    },
    { scale: getGpuProfile().stackBadgeScale, redrawOnCinzelReady: true },
  );
}
