import * as THREE from 'three';
import {
  CardTier,
  DevelopmentCard,
  GEM_COLORS,
  GEM_META,
  GemColor,
  NobleTile,
  TokenColor,
} from '../../game-core';
import { getGpuProfile } from '../gpuProfile';

const textureCache = new Map<string, THREE.CanvasTexture>();

export interface PbrMapSet {
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

const pbrCache = new Map<string, PbrMapSet>();

function createCachedTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  options?: {
    wrapS?: THREE.Wrapping;
    wrapT?: THREE.Wrapping;
    colorSpace?: THREE.ColorSpace;
  },
): THREE.CanvasTexture {
  const existing = textureCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, width, height);
  }

  const tex = new THREE.CanvasTexture(canvas);
  const isColor = (options?.colorSpace ?? THREE.SRGBColorSpace) === THREE.SRGBColorSpace;
  tex.colorSpace = options?.colorSpace ?? THREE.SRGBColorSpace;
  tex.minFilter = isColor
    ? THREE.LinearMipmapNearestFilter
    : THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  const gpu = getGpuProfile();
  tex.anisotropy = isColor ? gpu.defaultAnisotropy : gpu.dataAnisotropy;
  if (options?.wrapS) tex.wrapS = options.wrapS;
  if (options?.wrapT) tex.wrapT = options.wrapT;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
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

const microGrainTileCache = new Map<string, HTMLCanvasElement>();

/** Fast 64x64 cached CanvasPattern micro-grain (100x+ faster than per-pixel fillRect loops) */
function drawMicroGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  step: number,
  lightAlpha: number,
  darkAlpha: number,
  crossWeave = true,
): void {
  const key = `${step}-${lightAlpha.toFixed(3)}-${darkAlpha.toFixed(3)}-${crossWeave ? 1 : 0}`;
  let tile = microGrainTileCache.get(key);
  if (!tile) {
    const T = 64;
    tile = document.createElement('canvas');
    tile.width = T;
    tile.height = T;
    const tCtx = tile.getContext('2d');
    if (tCtx) {
      if (crossWeave) {
        tCtx.fillStyle = `rgba(255, 255, 255, ${lightAlpha * 0.45})`;
        for (let y = 0; y < T; y += step * 2) {
          tCtx.fillRect(0, y, T, 1);
        }
        tCtx.fillStyle = `rgba(0, 0, 0, ${darkAlpha * 0.42})`;
        for (let x = 0; x < T; x += step * 2) {
          tCtx.fillRect(x, 0, 1, T);
        }
      }
      const count = Math.floor((T * T) / (step * step * 2.4));
      const dotSize = step > 2 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const x = (i * 173 + ((i * 29) % 19)) % T;
        const y = (i * 311 + Math.floor(i / 37) * 17) % T;
        const isLight = (i + (i >> 3)) % 2 === 0;
        tCtx.fillStyle = isLight
          ? `rgba(255, 255, 255, ${lightAlpha})`
          : `rgba(0, 0, 0, ${darkAlpha})`;
        tCtx.fillRect(x, y, dotSize, dotSize);
      }
    }
    microGrainTileCache.set(key, tile);
  }
  const pat = ctx.createPattern(tile, 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
  }
}

type Pt = readonly [number, number];

function fillGemPoly(
  ctx: CanvasRenderingContext2D,
  pts: readonly Pt[],
  fillStyle: string | CanvasGradient,
): void {
  ctx.beginPath();
  pts.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

function strokeGemPath(
  ctx: CanvasRenderingContext2D,
  pts: readonly Pt[],
  strokeStyle: string,
  lineWidth: number,
  closed = false,
): void {
  ctx.beginPath();
  pts.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  if (closed) ctx.closePath();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

function makeLinearGrad(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: readonly [number, string][],
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) {
    g.addColorStop(offset, color);
  }
  return g;
}

function makeRadialGrad(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r0: number,
  r1: number,
  stops: readonly [number, string][],
): CanvasGradient {
  const g = ctx.createRadialGradient(x, y, r0, x, y, r1);
  for (const [offset, color] of stops) {
    g.addColorStop(offset, color);
  }
  return g;
}

/**
 * Draw a museum-grade multi-faceted optical gemstone icon centered at (cx, cy) with radius r.
 * Uses the exact same 32x32 jewel facet geometry as GemCutIcon for 1:1 visual unity
 * across 3D chips, development cards, and 2D HUD badges.
 */
export function drawGemIcon(
  ctx: CanvasRenderingContext2D,
  color: TokenColor,
  cx: number,
  cy: number,
  r: number,
): void {
  ctx.save();
  const s = r / 13.4;
  ctx.translate(cx - 16 * s, cy - 16 * s);
  ctx.scale(s, s);

  const setDropShadow = () => {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.56)';
    ctx.shadowBlur = r * 0.26;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = r * 0.1;
  };
  const clearShadow = () => {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  };

  switch (color) {
    case 'white': {
      const outline: Pt[] = [
        [9, 5],
        [23, 5],
        [29.2, 12],
        [16, 28.5],
        [2.8, 12],
      ];
      setDropShadow();
      fillGemPoly(ctx, outline, '#6d84a0');
      clearShadow();

      // Crown facets
      fillGemPoly(
        ctx,
        [
          [9, 5],
          [23, 5],
          [20.4, 8.6],
          [11.6, 8.6],
        ],
        makeLinearGrad(ctx, 11, 5, 21, 9, [
          [0, '#ffffff'],
          [0.55, '#f1f8ff'],
          [1, '#d7e8f8'],
        ]),
      );
      fillGemPoly(
        ctx,
        [
          [9, 5],
          [11.6, 8.6],
          [11.2, 12],
          [2.8, 12],
        ],
        makeLinearGrad(ctx, 3, 5, 11.6, 12, [
          [0, '#ffffff'],
          [1, '#dbeeff'],
        ]),
      );
      fillGemPoly(
        ctx,
        [
          [11.6, 8.6],
          [20.4, 8.6],
          [20.8, 12],
          [11.2, 12],
        ],
        '#e8f5ff',
      );
      fillGemPoly(
        ctx,
        [
          [23, 5],
          [29.2, 12],
          [20.8, 12],
          [20.4, 8.6],
        ],
        makeLinearGrad(ctx, 21, 5, 29, 12, [
          [0, '#cfdce9'],
          [1, '#859bb5'],
        ]),
      );

      // Pavilion facets (kept luminous crisp alabaster-silver so White Diamond never darkens to slate!)
      fillGemPoly(
        ctx,
        [
          [2.8, 12],
          [11.2, 12],
          [16, 28.5],
        ],
        makeLinearGrad(ctx, 4, 12, 15, 28, [
          [0, '#dcebfa'],
          [0.6, '#b0c8e0'],
          [1, '#849fb9'],
        ]),
      );
      fillGemPoly(
        ctx,
        [
          [11.2, 12],
          [20.8, 12],
          [16, 28.5],
        ],
        makeLinearGrad(ctx, 13, 12, 18, 28.5, [
          [0, '#ffffff'],
          [0.45, '#e2f1fc'],
          [0.82, '#bcd3ea'],
          [1, '#92acc6'],
        ]),
      );
      fillGemPoly(
        ctx,
        [
          [20.8, 12],
          [29.2, 12],
          [16, 28.5],
        ],
        makeLinearGrad(ctx, 21, 12, 26, 28, [
          [0, '#a6bdd4'],
          [0.58, '#7c95af'],
          [1, '#5d748d'],
        ]),
      );

      // Prismatic ivory/cyan internal caustic fire
      fillGemPoly(
        ctx,
        [
          [11.2, 12],
          [16.4, 12],
          [16, 23.2],
        ],
        'rgba(255, 253, 244, 0.48)',
      );
      fillGemPoly(
        ctx,
        [
          [11.2, 12],
          [20.8, 12],
          [16, 28.5],
        ],
        makeRadialGrad(ctx, 15.6, 17.4, 0.4, 7.6, [
          [0, 'rgba(255, 255, 255, 0.95)'],
          [0.45, 'rgba(224, 247, 255, 0.65)'],
          [1, 'rgba(186, 230, 253, 0)'],
        ]),
      );

      // Crisp facet ridges
      strokeGemPath(ctx, [[3.4, 12], [28.6, 12]], 'rgba(255, 255, 255, 0.85)', 0.52);
      strokeGemPath(
        ctx,
        [
          [9, 5],
          [11.6, 8.6],
          [11.2, 12],
          [16, 28.2],
          [20.8, 12],
          [20.4, 8.6],
          [23, 5],
        ],
        'rgba(255, 255, 255, 0.65)',
        0.44,
      );
      strokeGemPath(ctx, [[11.6, 8.6], [20.4, 8.6]], 'rgba(255, 255, 255, 0.9)', 0.48);

      // Recessed metallic rim & sunlit upper-left bevel
      strokeGemPath(ctx, outline, '#485e78', 0.78, true);
      strokeGemPath(
        ctx,
        [
          [3.2, 11.7],
          [9, 5],
          [23, 5],
        ],
        'rgba(255, 255, 255, 0.92)',
        0.62,
      );
      break;
    }

    case 'blue': {
      const outline: Pt[] = [
        [16, 2.6],
        [26.4, 8.6],
        [26.4, 23.4],
        [16, 29.4],
        [5.6, 23.4],
        [5.6, 8.6],
      ];
      const table: Pt[] = [
        [16, 7.8],
        [21.6, 11],
        [21.6, 21],
        [16, 24.2],
        [10.4, 21],
        [10.4, 11],
      ];
      setDropShadow();
      fillGemPoly(ctx, outline, '#0c1740');
      clearShadow();

      // 6 directional crown/pavilion bevels
      fillGemPoly(
        ctx,
        [outline[0], table[0], table[5], outline[5]],
        makeLinearGrad(ctx, 6, 3, 16, 11, [
          [0, '#bae6fd'],
          [0.52, '#60a5fa'],
          [1, '#2563eb'],
        ]),
      );
      fillGemPoly(
        ctx,
        [outline[0], outline[1], table[1], table[0]],
        makeLinearGrad(ctx, 16, 3, 26, 11, [
          [0, '#3b82f6'],
          [1, '#1d4ed8'],
        ]),
      );
      fillGemPoly(
        ctx,
        [outline[5], table[5], table[4], outline[4]],
        makeLinearGrad(ctx, 5.6, 9, 10.4, 23, [
          [0, '#2563eb'],
          [1, '#172f7a'],
        ]),
      );
      fillGemPoly(
        ctx,
        [outline[1], outline[2], table[2], table[1]],
        makeLinearGrad(ctx, 21.6, 9, 26.4, 23, [
          [0, '#182e75'],
          [1, '#0a1336'],
        ]),
      );
      fillGemPoly(
        ctx,
        [outline[4], table[4], table[3], outline[3]],
        makeLinearGrad(ctx, 6, 21, 16, 29, [
          [0, '#1e3a8a'],
          [1, '#0c1a4a'],
        ]),
      );
      fillGemPoly(ctx, [outline[2], outline[3], table[3], table[2]], '#070e29');

      // Table + luminous cobalt-cyan caustic glow
      fillGemPoly(
        ctx,
        table,
        makeLinearGrad(ctx, 11, 9, 21, 23, [
          [0, '#0d2163'],
          [0.48, '#1d4ed8'],
          [1, '#38bdf8'],
        ]),
      );
      fillGemPoly(
        ctx,
        table,
        makeRadialGrad(ctx, 17.5, 19.2, 0.5, 8.2, [
          [0, 'rgba(125, 211, 252, 0.92)'],
          [0.48, 'rgba(56, 189, 248, 0.42)'],
          [1, 'rgba(29, 78, 216, 0)'],
        ]),
      );

      // Diagonal crown glass reflection
      fillGemPoly(
        ctx,
        [
          [16, 7.8],
          [20.6, 10.4],
          [12.2, 18.8],
          [10.4, 16.4],
          [10.4, 11],
        ],
        makeLinearGrad(ctx, 10.4, 7.8, 20.6, 18.8, [
          [0, 'rgba(255, 255, 255, 0.88)'],
          [0.65, 'rgba(186, 230, 253, 0.25)'],
          [1, 'rgba(255, 255, 255, 0)'],
        ]),
      );

      // Ridge catchlights & setting rim
      strokeGemPath(
        ctx,
        [table[4], table[5], table[0], table[1]],
        'rgba(224, 242, 254, 0.84)',
        0.48,
      );
      strokeGemPath(ctx, [[16, 2.8], [16, 7.8]], 'rgba(224, 242, 254, 0.72)', 0.42);
      strokeGemPath(ctx, [[5.8, 8.7], [10.4, 11]], 'rgba(186, 230, 253, 0.75)', 0.42);
      strokeGemPath(ctx, outline, '#091333', 0.78, true);
      strokeGemPath(
        ctx,
        [outline[4], outline[5], outline[0], outline[1]],
        'rgba(147, 197, 253, 0.82)',
        0.56,
      );
      break;
    }

    case 'green': {
      const outer: Pt[] = [
        [9.6, 3],
        [22.4, 3],
        [27.6, 8.2],
        [27.6, 23.8],
        [22.4, 29],
        [9.6, 29],
        [4.4, 23.8],
        [4.4, 8.2],
      ];
      const step1: Pt[] = [
        [11.5, 6.2],
        [20.5, 6.2],
        [24.4, 10.1],
        [24.4, 21.9],
        [20.5, 25.8],
        [11.5, 25.8],
        [7.6, 21.9],
        [7.6, 10.1],
      ];
      const table: Pt[] = [
        [13.1, 9],
        [18.9, 9],
        [21.6, 11.7],
        [21.6, 20.3],
        [18.9, 23],
        [13.1, 23],
        [10.4, 20.3],
        [10.4, 11.7],
      ];

      setDropShadow();
      fillGemPoly(ctx, outer, '#022c22');
      clearShadow();

      // Outer step bevels
      fillGemPoly(
        ctx,
        [outer[0], outer[1], step1[1], step1[0]],
        makeLinearGrad(ctx, 9.6, 3, 22.4, 6.2, [
          [0, '#a7f3d0'],
          [1, '#34d399'],
        ]),
      );
      fillGemPoly(ctx, [outer[7], outer[0], step1[0], step1[7]], '#d1fae5');
      fillGemPoly(
        ctx,
        [outer[7], step1[7], step1[6], outer[6]],
        makeLinearGrad(ctx, 4.4, 8.2, 4.4, 23.8, [
          [0, '#34d399'],
          [1, '#059669'],
        ]),
      );
      fillGemPoly(ctx, [outer[1], outer[2], step1[2], step1[1]], '#0d9468');
      fillGemPoly(
        ctx,
        [outer[2], outer[3], step1[3], step1[2]],
        makeLinearGrad(ctx, 27.6, 8.2, 27.6, 23.8, [
          [0, '#065f46'],
          [1, '#022c22'],
        ]),
      );
      fillGemPoly(ctx, [outer[6], step1[6], step1[5], outer[5]], '#046c4e');
      fillGemPoly(ctx, [step1[5], step1[4], outer[4], outer[5]], '#023628');
      fillGemPoly(ctx, [step1[3], outer[3], outer[4], step1[4]], '#012119');

      // Concentric step 1 stair-cut reflections
      fillGemPoly(ctx, step1, '#033d2c');
      fillGemPoly(ctx, [step1[7], step1[0], table[0], table[7]], '#6ee7b7');
      fillGemPoly(ctx, [step1[7], table[7], table[6], step1[6]], '#059669');
      fillGemPoly(ctx, [table[5], table[4], step1[4], step1[5]], '#10b981');
      fillGemPoly(ctx, [table[4], table[3], step1[3], step1[4]], '#34d399');
      fillGemPoly(ctx, [table[2], step1[2], step1[3], table[3]], '#065f46');

      // Inner table & luminous emerald caustic core
      fillGemPoly(
        ctx,
        table,
        makeLinearGrad(ctx, 10.4, 9, 21.6, 23, [
          [0, '#033b2a'],
          [0.5, '#059669'],
          [1, '#34d399'],
        ]),
      );
      fillGemPoly(
        ctx,
        table,
        makeRadialGrad(ctx, 16.8, 18.2, 0.5, 7.8, [
          [0, 'rgba(167, 243, 208, 0.92)'],
          [0.45, 'rgba(52, 211, 153, 0.52)'],
          [1, 'rgba(4, 120, 87, 0)'],
        ]),
      );

      // Bright mint-white step reflection
      fillGemPoly(
        ctx,
        [table[0], [18.6, 9], [10.4, 17.2], table[7]],
        makeLinearGrad(ctx, 10.4, 9, 18.6, 17.2, [
          [0, 'rgba(236, 253, 245, 0.92)'],
          [0.7, 'rgba(110, 231, 183, 0.22)'],
          [1, 'rgba(255, 255, 255, 0)'],
        ]),
      );

      // Step ridge lines & setting rim
      strokeGemPath(
        ctx,
        [step1[6], step1[7], step1[0], step1[1]],
        'rgba(167, 243, 208, 0.72)',
        0.44,
      );
      strokeGemPath(
        ctx,
        [table[6], table[7], table[0], table[1]],
        'rgba(236, 253, 245, 0.88)',
        0.48,
      );
      strokeGemPath(ctx, outer, '#022119', 0.78, true);
      strokeGemPath(
        ctx,
        [outer[6], outer[7], outer[0], outer[1]],
        'rgba(167, 243, 208, 0.85)',
        0.56,
      );
      break;
    }

    case 'red': {
      const outline: Pt[] = [
        [16, 2.6],
        [26.8, 11.6],
        [22.6, 24.8],
        [16, 29.4],
        [9.4, 24.8],
        [5.2, 11.6],
      ];
      const table: Pt[] = [
        [16, 8],
        [21.4, 13],
        [19.2, 20.8],
        [16, 23.4],
        [12.8, 20.8],
        [10.6, 13],
      ];

      setDropShadow();
      fillGemPoly(ctx, outline, '#4c0519');
      clearShadow();

      // Directional pigeon-blood & deep wine facets
      fillGemPoly(
        ctx,
        [outline[0], table[0], table[5], outline[5]],
        makeLinearGrad(ctx, 6, 3, 16, 13, [
          [0, '#fecdd3'],
          [0.48, '#fb7185'],
          [1, '#e11d48'],
        ]),
      );
      fillGemPoly(
        ctx,
        [outline[0], outline[1], table[1], table[0]],
        makeLinearGrad(ctx, 16, 3, 26.8, 13, [
          [0, '#e11d48'],
          [1, '#9f1239'],
        ]),
      );
      fillGemPoly(
        ctx,
        [outline[5], table[5], table[4], outline[4]],
        makeLinearGrad(ctx, 5.2, 11.6, 12.8, 24.8, [
          [0, '#dc2626'],
          [1, '#881337'],
        ]),
      );
      fillGemPoly(
        ctx,
        [outline[1], outline[2], table[2], table[1]],
        makeLinearGrad(ctx, 21.4, 11.6, 26.8, 24.8, [
          [0, '#6f0920'],
          [1, '#38030e'],
        ]),
      );
      fillGemPoly(ctx, [outline[4], table[4], table[3], outline[3]], '#7a0d27');
      fillGemPoly(ctx, [outline[2], outline[3], table[3], table[2]], '#33020d');

      // Table & blazing rose-coral internal fire
      fillGemPoly(
        ctx,
        table,
        makeLinearGrad(ctx, 11, 9, 21, 23, [
          [0, '#66071b'],
          [0.48, '#c81633'],
          [1, '#ff5c7c'],
        ]),
      );
      fillGemPoly(
        ctx,
        table,
        makeRadialGrad(ctx, 17, 18.4, 0.5, 7.8, [
          [0, 'rgba(255, 158, 181, 0.95)'],
          [0.42, 'rgba(251, 113, 133, 0.58)'],
          [1, 'rgba(190, 18, 60, 0)'],
        ]),
      );

      // Diagonal glass highlight
      fillGemPoly(
        ctx,
        [table[0], [20.2, 11.9], [12.8, 19.3], table[5]],
        makeLinearGrad(ctx, 10.6, 8, 20.2, 19.3, [
          [0, 'rgba(255, 241, 242, 0.9)'],
          [0.65, 'rgba(253, 164, 175, 0.22)'],
          [1, 'rgba(255, 255, 255, 0)'],
        ]),
      );

      // Ridge catchlights & setting rim
      strokeGemPath(
        ctx,
        [table[4], table[5], table[0], table[1]],
        'rgba(255, 228, 230, 0.84)',
        0.48,
      );
      strokeGemPath(ctx, [[16, 2.8], [16, 8]], 'rgba(254, 205, 211, 0.74)', 0.42);
      strokeGemPath(ctx, outline, '#36030f', 0.78, true);
      strokeGemPath(
        ctx,
        [outline[5], outline[0], outline[1]],
        'rgba(253, 164, 175, 0.82)',
        0.56,
      );
      break;
    }

    case 'black': {
      const outline: Pt[] = [
        [16, 2],
        [27.4, 16],
        [16, 30],
        [4.6, 16],
      ];
      const table: Pt[] = [
        [16, 8.2],
        [21.4, 16],
        [16, 23.8],
        [10.6, 16],
      ];

      setDropShadow();
      fillGemPoly(ctx, outline, '#09070e');
      clearShadow();

      // High-gloss volcanic obsidian mirror bevels (deep jet-black body + crisp chrome catchlights)
      fillGemPoly(
        ctx,
        [outline[0], table[0], table[3], outline[3]],
        makeLinearGrad(ctx, 5, 2, 16, 16, [
          [0, '#dad6ec'],
          [0.36, '#5c5373'],
          [1, '#1d1829'],
        ]),
      );
      fillGemPoly(
        ctx,
        [outline[0], outline[1], table[1], table[0]],
        makeLinearGrad(ctx, 16, 2, 27.4, 16, [
          [0, '#443c57'],
          [0.58, '#1a1524'],
          [1, '#090710'],
        ]),
      );
      fillGemPoly(
        ctx,
        [outline[3], table[3], table[2], outline[2]],
        makeLinearGrad(ctx, 4.6, 16, 16, 30, [
          [0, '#2e273e'],
          [1, '#0b0912'],
        ]),
      );
      fillGemPoly(ctx, [outline[1], outline[2], table[2], table[1]], '#050408');

      // Jet-black obsidian core + subtle smoked-silver internal reflection
      fillGemPoly(
        ctx,
        table,
        makeLinearGrad(ctx, 11, 9, 21, 23, [
          [0, '#030205'],
          [0.62, '#0a0810'],
          [1, '#201a30'],
        ]),
      );
      fillGemPoly(
        ctx,
        table,
        makeRadialGrad(ctx, 17.4, 19.4, 0.4, 7.2, [
          [0, 'rgba(205, 196, 238, 0.38)'],
          [0.5, 'rgba(116, 104, 148, 0.16)'],
          [1, 'rgba(6, 5, 10, 0)'],
        ]),
      );

      // Razor-sharp diagonal chrome-white obsidian reflection slash
      fillGemPoly(
        ctx,
        [table[0], [19.2, 12.8], [12.6, 18.9], table[3]],
        makeLinearGrad(ctx, 10.6, 8.2, 19.2, 18.9, [
          [0, 'rgba(255, 255, 255, 0.94)'],
          [0.5, 'rgba(226, 222, 246, 0.28)'],
          [1, 'rgba(255, 255, 255, 0)'],
        ]),
      );

      // Mirror ridge catchlights & crisp smoked-chrome rim
      strokeGemPath(
        ctx,
        [table[3], table[0], table[1]],
        'rgba(244, 241, 255, 0.92)',
        0.54,
      );
      strokeGemPath(ctx, [[4.8, 16], [10.6, 16]], 'rgba(226, 222, 245, 0.72)', 0.45);
      strokeGemPath(ctx, [[16, 2.3], [16, 8.2]], 'rgba(255, 255, 255, 0.9)', 0.48);
      strokeGemPath(ctx, outline, '#544b69', 0.74, true);
      strokeGemPath(
        ctx,
        [outline[3], outline[0], outline[1]],
        'rgba(238, 234, 252, 0.94)',
        0.64,
      );
      break;
    }

    case 'gold': {
      const rimGrad = makeLinearGrad(ctx, 5, 4, 27, 28, [
        [0, '#fff9d6'],
        [0.32, '#f5cb52'],
        [0.68, '#c58918'],
        [1, '#6c4004'],
      ]);
      const grooveGrad = makeLinearGrad(ctx, 6, 6, 26, 26, [
        [0, '#4f2d03'],
        [0.48, '#a1650b'],
        [1, '#fef08a'],
      ]);
      const faceGrad = makeRadialGrad(ctx, 12.8, 11.4, 0.8, 11.6, [
        [0, '#fff7c8'],
        [0.35, '#f0bd3c'],
        [0.76, '#a86b0d'],
        [1, '#5e3704'],
      ]);

      // Outer sculpted bullion coin disc
      setDropShadow();
      ctx.beginPath();
      ctx.arc(16, 16, 13, 0, Math.PI * 2);
      ctx.fillStyle = rimGrad;
      ctx.fill();
      clearShadow();
      ctx.lineWidth = 0.78;
      ctx.strokeStyle = '#422403';
      ctx.stroke();

      // Milled coin beads around outer rim
      for (let i = 0; i < 16; i++) {
        const ang = (i * Math.PI) / 8;
        const bx = 16 + Math.cos(ang) * 11.65;
        const by = 16 + Math.sin(ang) * 11.65;
        ctx.beginPath();
        ctx.arc(bx, by, 0.42, 0, Math.PI * 2);
        ctx.fillStyle =
          Math.cos(ang + Math.PI * 0.75) > 0
            ? 'rgba(255, 250, 218, 0.72)'
            : 'rgba(72, 40, 3, 0.62)';
        ctx.fill();
      }

      // Recessed inverted-light engraved groove
      ctx.beginPath();
      ctx.arc(16, 16, 10.4, 0, Math.PI * 2);
      ctx.fillStyle = grooveGrad;
      ctx.fill();

      // Satin brushed inner bullion medallion
      ctx.beginPath();
      ctx.arc(16, 16, 9.5, 0, Math.PI * 2);
      ctx.fillStyle = faceGrad;
      ctx.fill();

      // Subtle engraved sunburst rays
      fillGemPoly(
        ctx,
        [
          [16, 7.4],
          [17.3, 12.4],
          [22.1, 10.2],
          [18.8, 14.4],
          [23.6, 16.2],
          [18.7, 17.7],
          [21.4, 22.2],
          [16, 19.4],
          [10.6, 22.2],
          [13.3, 17.7],
          [8.4, 16.2],
          [13.2, 14.4],
          [9.9, 10.2],
          [14.7, 12.4],
        ],
        'rgba(255, 247, 204, 0.22)',
      );

      // Deep bronze engraving shadow under embossed crown
      fillGemPoly(
        ctx,
        [
          [10.4, 20.9],
          [9.3, 13.6],
          [13.2, 16.3],
          [16.6, 10.6],
          [20.0, 16.3],
          [23.9, 13.6],
          [22.8, 20.9],
        ],
        'rgba(62, 33, 2, 0.74)',
      );

      // Raised sculpted crown — sunlit left & antique shaded right halves
      fillGemPoly(
        ctx,
        [
          [9.8, 20.1],
          [8.8, 12.9],
          [12.7, 15.6],
          [16, 9.8],
          [16, 20.1],
        ],
        makeLinearGrad(ctx, 9, 9.8, 16, 20.1, [
          [0, '#fffef2'],
          [0.55, '#fde047'],
          [1, '#d99714'],
        ]),
      );
      fillGemPoly(
        ctx,
        [
          [16, 9.8],
          [19.3, 15.6],
          [23.2, 12.9],
          [22.2, 20.1],
          [16, 20.1],
        ],
        makeLinearGrad(ctx, 16, 9.8, 23.2, 20.1, [
          [0, '#e5a722'],
          [1, '#7a4604'],
        ]),
      );

      // Embossed crown base band + engraved bronze jewel notches
      drawRoundedRectPath(ctx, 9.9, 18.6, 12.2, 2.1, 0.7);
      ctx.fillStyle = rimGrad;
      ctx.fill();
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = '#593204';
      ctx.stroke();

      for (const [jx, jr] of [
        [16, 0.65],
        [12.8, 0.52],
        [19.2, 0.52],
      ] as const) {
        ctx.beginPath();
        ctx.arc(jx, 19.65, jr, 0, Math.PI * 2);
        ctx.fillStyle = '#4f2a03';
        ctx.fill();
      }

      // Crown finial pearls
      for (const [fx, fy, fr, fc, sc] of [
        [16, 9.4, 1.05, '#fffbeb', '#784405'],
        [8.8, 12.5, 0.85, '#fef3c7', '#784405'],
        [23.2, 12.5, 0.85, '#f5c443', '#633703'],
      ] as const) {
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fillStyle = fc;
        ctx.fill();
        ctx.lineWidth = 0.38;
        ctx.strokeStyle = sc;
        ctx.stroke();
      }

      // Clipped diagonal brushed bullion sheen
      ctx.save();
      ctx.beginPath();
      ctx.arc(16, 16, 12.2, 0, Math.PI * 2);
      ctx.clip();
      fillGemPoly(
        ctx,
        [
          [2, 14],
          [14, 2],
          [22.5, 2],
          [2, 22.5],
        ],
        makeLinearGrad(ctx, 4, 4, 18, 18, [
          [0, 'rgba(255, 255, 255, 0.46)'],
          [0.55, 'rgba(254, 243, 199, 0.08)'],
          [1, 'rgba(255, 255, 255, 0)'],
        ]),
      );
      ctx.restore();

      // Sunlit upper-left coin rim highlight
      ctx.beginPath();
      ctx.arc(16, 16, 12.1, -Math.PI * 0.89, -Math.PI * 0.34);
      ctx.strokeStyle = 'rgba(255, 251, 235, 0.88)';
      ctx.lineWidth = 0.62;
      ctx.lineCap = 'round';
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

function normalToRgb(nx: number, ny: number, nz: number): string {
  const len = Math.hypot(nx, ny, nz) || 1;
  const r = Math.max(0, Math.min(255, Math.round(((nx / len) * 0.5 + 0.5) * 255)));
  const g = Math.max(0, Math.min(255, Math.round(((ny / len) * 0.5 + 0.5) * 255)));
  const b = Math.max(0, Math.min(255, Math.round(((nz / len) * 0.5 + 0.5) * 255)));
  return `rgb(${r},${g},${b})`;
}

/**
 * Computes outward tangent-space normal for a bevel quad connecting outer edge (o0->o1)
 * to inner edge (t0->t1) in 32x32 canvas space (+x right, +y down -> +ny points UP/-Z in GL).
 */
function computeBevelNormalRgb(
  o0: Pt,
  o1: Pt,
  t0: Pt,
  t1: Pt,
  tiltRad: number,
): string {
  const omx = (o0[0] + o1[0]) * 0.5;
  const omy = (o0[1] + o1[1]) * 0.5;
  const tmx = (t0[0] + t1[0]) * 0.5;
  const tmy = (t0[1] + t1[1]) * 0.5;
  // Direction pointing outward from inner table toward outer girdle
  const dx = omx - tmx;
  const dyCanvas = omy - tmy;
  const len = Math.hypot(dx, dyCanvas) || 1;
  const sinT = Math.sin(tiltRad);
  const cosT = Math.cos(tiltRad);
  // Canvas +y points down (+Z in 3D), whereas OpenGL normalMap +G points up (-Z in 3D)
  return normalToRgb((dx / len) * sinT, (-dyCanvas / len) * sinT, cosT);
}

/**
 * Draws the exact outer silhouette polygon of `drawGemIcon` (0.000px alignment)
 * for masking roughnessMap / clearcoatMap strictly inside the cut gemstone.
 */
export function drawGemSilhouetteMask(
  ctx: CanvasRenderingContext2D,
  color: GemColor,
  cx: number,
  cy: number,
  r: number,
  fillStyle: string,
): void {
  ctx.save();
  const s = r / 13.4;
  ctx.translate(cx - 16 * s, cy - 16 * s);
  ctx.scale(s, s);

  const outlines: Record<GemColor, Pt[]> = {
    white: [
      [9, 5],
      [23, 5],
      [29.2, 12],
      [16, 28.5],
      [2.8, 12],
    ],
    blue: [
      [16, 2.6],
      [26.4, 8.6],
      [26.4, 23.4],
      [16, 29.4],
      [5.6, 23.4],
      [5.6, 8.6],
    ],
    green: [
      [9.6, 3],
      [22.4, 3],
      [27.6, 8.2],
      [27.6, 23.8],
      [22.4, 29],
      [9.6, 29],
      [4.4, 23.8],
      [4.4, 8.2],
    ],
    red: [
      [16, 2.6],
      [26.8, 11.6],
      [22.6, 24.8],
      [16, 29.4],
      [9.4, 24.8],
      [5.2, 11.6],
    ],
    black: [
      [16, 2],
      [27.4, 16],
      [16, 30],
      [4.6, 16],
    ],
  };

  fillGemPoly(ctx, outlines[color], fillStyle);
  ctx.restore();
}

/**
 * Paints an exact pixel-aligned tangent-space OpenGL normal map for every crown bevel,
 * stair step, and pavilion facet of `drawGemIcon` so a dielectric MeshPhysicalMaterial
 * with clearcoat produces genuine multi-facet, angle-dependent gemstone sparkle while
 * preserving 100% of the crisp painted lapidary beauty underneath.
 */
export function drawGemFacetNormalMap(
  ctx: CanvasRenderingContext2D,
  color: GemColor,
  cx: number,
  cy: number,
  r: number,
): void {
  ctx.save();
  const s = r / 13.4;
  ctx.translate(cx - 16 * s, cy - 16 * s);
  ctx.scale(s, s);

  switch (color) {
    case 'white': {
      // 11-facet Brilliant-Cut Diamond: opposing crown kites, split star table, & two-tier pavilion
      // Top crown bevel split left/right for distinct specular switching during orbit
      fillGemPoly(
        ctx,
        [
          [9, 5],
          [16, 5],
          [16, 8.6],
          [11.6, 8.6],
        ],
        normalToRgb(-0.24, 0.56, 0.79),
      );
      fillGemPoly(
        ctx,
        [
          [16, 5],
          [23, 5],
          [20.4, 8.6],
          [16, 8.6],
        ],
        normalToRgb(0.24, 0.56, 0.79),
      );
      // Upper-left & upper-right steep crown kites
      fillGemPoly(
        ctx,
        [
          [9, 5],
          [11.6, 8.6],
          [11.2, 12],
          [2.8, 12],
        ],
        normalToRgb(-0.6, 0.36, 0.71),
      );
      fillGemPoly(
        ctx,
        [
          [23, 5],
          [29.2, 12],
          [20.8, 12],
          [20.4, 8.6],
        ],
        normalToRgb(0.6, 0.36, 0.71),
      );
      // Split center star table (gentle opposing 13° facets catch top-down & classic scintillation)
      fillGemPoly(
        ctx,
        [
          [11.6, 8.6],
          [20.4, 8.6],
          [11.2, 12],
        ],
        normalToRgb(-0.18, 0.16, 0.97),
      );
      fillGemPoly(
        ctx,
        [
          [20.4, 8.6],
          [20.8, 12],
          [11.2, 12],
        ],
        normalToRgb(0.16, -0.1, 0.98),
      );
      // Left, center, and right pavilion facets split into crisp upper-girdle & lower-culet planes
      fillGemPoly(
        ctx,
        [
          [2.8, 12],
          [11.2, 12],
          [9.4, 20.2],
        ],
        normalToRgb(-0.56, -0.22, 0.8),
      );
      fillGemPoly(
        ctx,
        [
          [9.4, 20.2],
          [11.2, 12],
          [16, 28.5],
        ],
        normalToRgb(-0.34, -0.44, 0.83),
      );
      fillGemPoly(
        ctx,
        [
          [11.2, 12],
          [20.8, 12],
          [16, 28.5],
        ],
        normalToRgb(0.04, -0.34, 0.94),
      );
      fillGemPoly(
        ctx,
        [
          [20.8, 12],
          [29.2, 12],
          [22.6, 20.2],
        ],
        normalToRgb(0.56, -0.22, 0.8),
      );
      fillGemPoly(
        ctx,
        [
          [20.8, 12],
          [22.6, 20.2],
          [16, 28.5],
        ],
        normalToRgb(0.34, -0.44, 0.83),
      );
      break;
    }

    case 'blue': {
      // 14-facet Royal Hexagonal Sapphire: steep 40° outer crown + shallow 20° inner star ring + split table
      const outline: Pt[] = [
        [16, 2.6],
        [26.4, 8.6],
        [26.4, 23.4],
        [16, 29.4],
        [5.6, 23.4],
        [5.6, 8.6],
      ];
      const midRing: Pt[] = [
        [16, 5.4],
        [23.8, 9.9],
        [23.8, 22.1],
        [16, 26.6],
        [8.2, 22.1],
        [8.2, 9.9],
      ];
      const table: Pt[] = [
        [16, 7.8],
        [21.6, 11],
        [21.6, 21],
        [16, 24.2],
        [10.4, 21],
        [10.4, 11],
      ];
      for (let i = 0; i < 6; i++) {
        const j = (i + 1) % 6;
        // Steep outer girdle bevel (catches classic/low-angle/orbit flashes)
        fillGemPoly(
          ctx,
          [outline[i], outline[j], midRing[j], midRing[i]],
          computeBevelNormalRgb(outline[i], outline[j], midRing[i], midRing[j], 0.72),
        );
        // Shallow inner star crown bevel (catches top-down & moderate hover glints)
        fillGemPoly(
          ctx,
          [midRing[i], midRing[j], table[j], table[i]],
          computeBevelNormalRgb(midRing[i], midRing[j], table[i], table[j], 0.36),
        );
      }
      // Subtle split diagonal crown table (11° opposing facets for living internal shimmer)
      fillGemPoly(
        ctx,
        [table[5], table[0], table[1], table[4]],
        normalToRgb(-0.15, 0.14, 0.978),
      );
      fillGemPoly(
        ctx,
        [table[1], table[2], table[3], table[4]],
        normalToRgb(0.14, -0.12, 0.983),
      );
      break;
    }

    case 'green': {
      // 18-facet Hall-of-Mirrors Step-Cut Emerald: 41° outer step + 21° inner step + split table
      const outer: Pt[] = [
        [9.6, 3],
        [22.4, 3],
        [27.6, 8.2],
        [27.6, 23.8],
        [22.4, 29],
        [9.6, 29],
        [4.4, 23.8],
        [4.4, 8.2],
      ];
      const step1: Pt[] = [
        [11.5, 6.2],
        [20.5, 6.2],
        [24.4, 10.1],
        [24.4, 21.9],
        [20.5, 25.8],
        [11.5, 25.8],
        [7.6, 21.9],
        [7.6, 10.1],
      ];
      const table: Pt[] = [
        [13.1, 9],
        [18.9, 9],
        [21.6, 11.7],
        [21.6, 20.3],
        [18.9, 23],
        [13.1, 23],
        [10.4, 20.3],
        [10.4, 11.7],
      ];
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        fillGemPoly(
          ctx,
          [outer[i], outer[j], step1[j], step1[i]],
          computeBevelNormalRgb(outer[i], outer[j], step1[i], step1[j], 0.72),
        );
        fillGemPoly(
          ctx,
          [step1[i], step1[j], table[j], table[i]],
          computeBevelNormalRgb(step1[i], step1[j], table[i], table[j], 0.37),
        );
      }
      fillGemPoly(
        ctx,
        [table[6], table[7], table[0], table[1], table[2]],
        normalToRgb(-0.14, 0.14, 0.98),
      );
      fillGemPoly(
        ctx,
        [table[2], table[3], table[4], table[5], table[6]],
        normalToRgb(0.14, -0.12, 0.983),
      );
      break;
    }

    case 'red': {
      // 14-facet Pigeon-Blood Cushion Ruby: 40° outer crown + 20° inner star ring + split table
      const outline: Pt[] = [
        [16, 2.6],
        [26.8, 11.6],
        [22.6, 24.8],
        [16, 29.4],
        [9.4, 24.8],
        [5.2, 11.6],
      ];
      const midRing: Pt[] = [
        [16, 5.5],
        [23.9, 12.3],
        [20.8, 22.6],
        [16, 26.2],
        [11.2, 22.6],
        [8.1, 12.3],
      ];
      const table: Pt[] = [
        [16, 8],
        [21.4, 13],
        [19.2, 20.8],
        [16, 23.4],
        [12.8, 20.8],
        [10.6, 13],
      ];
      for (let i = 0; i < 6; i++) {
        const j = (i + 1) % 6;
        fillGemPoly(
          ctx,
          [outline[i], outline[j], midRing[j], midRing[i]],
          computeBevelNormalRgb(outline[i], outline[j], midRing[i], midRing[j], 0.71),
        );
        fillGemPoly(
          ctx,
          [midRing[i], midRing[j], table[j], table[i]],
          computeBevelNormalRgb(midRing[i], midRing[j], table[i], table[j], 0.36),
        );
      }
      fillGemPoly(
        ctx,
        [table[5], table[0], table[1], table[4]],
        normalToRgb(-0.15, 0.14, 0.978),
      );
      fillGemPoly(
        ctx,
        [table[1], table[2], table[3], table[4]],
        normalToRgb(0.14, -0.12, 0.983),
      );
      break;
    }

    case 'black': {
      // 10-facet Volcanic Obsidian Diamond: 8 octant-spanning kite/star bevels + 2 opposing mirror table halves
      // Guarantees sharp chrome-obsidian glint switching across every 360° orbit & card hover angle!
      const outline: Pt[] = [
        [16, 2],
        [27.4, 16],
        [16, 30],
        [4.6, 16],
      ];
      const table: Pt[] = [
        [16, 8.2],
        [21.4, 16],
        [16, 23.8],
        [10.6, 16],
      ];
      // Split each of the 4 diamond bevel edges into 2 distinct azimuth triangular mirror facets
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        const om: Pt = [
          (outline[i][0] + outline[j][0]) * 0.5,
          (outline[i][1] + outline[j][1]) * 0.5,
        ];
        const tm: Pt = [
          (table[i][0] + table[j][0]) * 0.5,
          (table[i][1] + table[j][1]) * 0.5,
        ];
        // First octant sub-facet (slightly steeper outer star plane)
        fillGemPoly(
          ctx,
          [outline[i], om, tm, table[i]],
          computeBevelNormalRgb(outline[i], om, table[i], tm, 0.68),
        );
        // Second octant sub-facet (slightly shallower azimuth-shifted mirror plane)
        fillGemPoly(
          ctx,
          [om, outline[j], table[j], tm],
          computeBevelNormalRgb(om, outline[j], tm, table[j], 0.44),
        );
      }
      // Split inner obsidian mirror table along the diagonal catchlight slash (17° opposing planes)
      fillGemPoly(
        ctx,
        [table[3], table[0], table[1]],
        normalToRgb(-0.22, 0.18, 0.958),
      );
      fillGemPoly(
        ctx,
        [table[1], table[2], table[3]],
        normalToRgb(0.2, -0.16, 0.966),
      );
      break;
    }
  }

  ctx.restore();
}

/**
 * Watch-dial guilloche enamel well texture for the center dish of sculpted 3D poker chips.
 * Intentionally omits any 2D painted gemstone so the fitted 3D faceted crystal + conformal
 * bezel setting sit cleanly inside with zero clashing outlines or visual gaps.
 */
export function getChipWellTexture(color: TokenColor): THREE.CanvasTexture {
  return createCachedTexture(`chip-well-guilloche-v1-${color}`, 512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const R = w / 2;

    // Deep luxury enamel dial palettes tailored to make each 3D gemstone pop
    const palettes: Record<
      TokenColor,
      { center: string; mid: string; edge: string; ray: string; ring: string }
    > = {
      white: {
        center: '#364152',
        mid: '#1f2836',
        edge: '#111722',
        ray: 'rgba(219, 234, 254, 0.12)',
        ring: 'rgba(203, 213, 225, 0.35)',
      },
      blue: {
        center: '#132854',
        mid: '#0b1836',
        edge: '#060d1f',
        ray: 'rgba(147, 197, 253, 0.12)',
        ring: 'rgba(147, 197, 253, 0.32)',
      },
      green: {
        center: '#0c3525',
        mid: '#072017',
        edge: '#04120d',
        ray: 'rgba(110, 231, 183, 0.12)',
        ring: 'rgba(110, 231, 183, 0.3)',
      },
      red: {
        center: '#420d19',
        mid: '#26070f',
        edge: '#140307',
        ray: 'rgba(253, 164, 175, 0.12)',
        ring: 'rgba(253, 186, 116, 0.32)',
      },
      black: {
        center: '#252130',
        mid: '#16131d',
        edge: '#0a080f',
        ray: 'rgba(216, 206, 238, 0.12)',
        ring: 'rgba(196, 185, 220, 0.34)',
      },
      gold: {
        center: '#593d0c',
        mid: '#332206',
        edge: '#1a1102',
        ray: 'rgba(254, 240, 138, 0.16)',
        ring: 'rgba(254, 240, 138, 0.42)',
      },
    };

    const pal = palettes[color];

    // Base recessed radial enamel gradient
    const bg = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, R);
    bg.addColorStop(0, pal.center);
    bg.addColorStop(0.62, pal.mid);
    bg.addColorStop(1, pal.edge);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle watchmaker's sunburst guilloche rays radiating from setting center
    ctx.save();
    ctx.translate(cx, cy);
    const rayCount = 36;
    for (let i = 0; i < rayCount; i++) {
      const a0 = (i * Math.PI * 2) / rayCount;
      const a1 = a0 + (Math.PI * 2) / (rayCount * 2.2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R * 0.96, a0, a1);
      ctx.closePath();
      ctx.fillStyle = pal.ray;
      ctx.fill();
    }
    ctx.restore();

    // Fine engine-turned concentric rings framing the gemstone setting
    ctx.strokeStyle = pal.ring;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.87, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.91, 0, Math.PI * 2);
    ctx.stroke();

    // Soft ambient occlusion darkening right where the bezel seat walls meet the dish floor
    const ao = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    ao.addColorStop(0, 'rgba(0, 0, 0, 0)');
    ao.addColorStop(0.75, 'rgba(0, 0, 0, 0.18)');
    ao.addColorStop(1, 'rgba(0, 0, 0, 0.65)');
    ctx.fillStyle = ao;
    ctx.fillRect(0, 0, w, h);
  });
}

/** Paired non-color PBR maps for the watch-dial guilloche chip well */
export function getChipWellPbrMaps(): PbrMapSet {
  const key = 'chip-well-pbr-v1';
  const cached = pbrCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 512;
  const cx = w / 2;
  const cy = h / 2;
  const R = w / 2;

  const metalnessMap = createCachedDataTexture(`${key}-metal`, w, h, (ctx) => {
    ctx.fillStyle = '#242424';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#d8d8d8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.87, 0, Math.PI * 2);
    ctx.stroke();
  });

  const roughnessMap = createCachedDataTexture(`${key}-rough`, w, h, (ctx) => {
    // Satin lacquered watch-dial enamel (~0.36) with subtle radial guilloche ridges
    ctx.fillStyle = '#5c5c5c';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 36; i++) {
      const a0 = (i * Math.PI * 2) / 36;
      const a1 = a0 + (Math.PI * 2) / 72;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R, a0, a1);
      ctx.closePath();
      ctx.fillStyle = '#484848';
      ctx.fill();
    }
    ctx.restore();
  });

  const bumpMap = createCachedDataTexture(`${key}-bump`, w, h, (ctx) => {
    ctx.fillStyle = '#787878';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI * 2) / 36;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
      ctx.strokeStyle = '#929292';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = '#b4b4b4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.87, 0, Math.PI * 2);
    ctx.stroke();
  });

  const bundle: PbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  pbrCache.set(key, bundle);
  return bundle;
}

/** Poker-chip style top face texture for gem & gold tokens */
export function getTokenTopTexture(color: TokenColor): THREE.CanvasTexture {
  return createCachedTexture(`token-top-${color}`, 512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const R = w / 2 - 4;
    const meta = GEM_META[color];

    // Base ceramic disc
    ctx.fillStyle = color === 'white' ? '#f1f5f9' : meta.hex;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    // Alternating luxury poker-chip edge stripes (6 pairs)
    const stripeColor =
      color === 'white'
        ? '#475569'
        : color === 'gold'
          ? '#fff8d6'
          : '#f8fafc';
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 6; i++) {
      const a0 = (i * Math.PI) / 3 - 0.16;
      const a1 = (i * Math.PI) / 3 + 0.16;
      ctx.beginPath();
      ctx.arc(0, 0, R, a0, a1);
      ctx.arc(0, 0, R * 0.77, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = stripeColor;
      ctx.fill();
    }
    ctx.restore();

    // Dashed inner ceramic ring
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.75, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Recessed center medallion
    const medGrad = ctx.createRadialGradient(
      cx - 35,
      cy - 45,
      20,
      cx,
      cy,
      R * 0.67,
    );
    if (color === 'white') {
      medGrad.addColorStop(0, '#ffffff');
      medGrad.addColorStop(1, '#dbe6f2');
    } else if (color === 'gold') {
      medGrad.addColorStop(0, '#3a2708');
      medGrad.addColorStop(0.6, '#241704');
      medGrad.addColorStop(1, '#120b02');
    } else {
      medGrad.addColorStop(0, '#1e293b');
      medGrad.addColorStop(1, '#090d14');
    }
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.67, 0, Math.PI * 2);
    ctx.fillStyle = medGrad;
    ctx.fill();

    // Metallic rim accent
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.67, 0, Math.PI * 2);
    ctx.strokeStyle = color === 'gold' ? '#fef08a' : meta.rimHex;
    ctx.lineWidth = 9;
    ctx.stroke();

    // Decorative filigree dots around medallion
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6;
      const dx = cx + Math.cos(ang) * R * 0.56;
      const dy = cy + Math.sin(ang) * R * 0.56;
      ctx.beginPath();
      ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle =
        color === 'white'
          ? 'rgba(71, 85, 105, 0.35)'
          : 'rgba(255, 255, 255, 0.35)';
      ctx.fill();
    }

    // Center gemstone emblem
    drawGemIcon(ctx, color, cx, cy, R * 0.4);
  });
}

/** Side & beveled rim texture for sculpted stacked poker chips */
export function getTokenSideTexture(color: TokenColor): THREE.CanvasTexture {
  return createCachedTexture(
    `token-side-v2-${color}`,
    512,
    128,
    (ctx, w, h) => {
      const meta = GEM_META[color];
      ctx.fillStyle = color === 'white' ? '#edf2f7' : meta.hex;
      ctx.fillRect(0, 0, w, h);

      // Subtle vertical ceramic shading (brighter top rim, richer outer wall, grounded bottom)
      const bandGrad = ctx.createLinearGradient(0, 0, 0, h);
      bandGrad.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
      bandGrad.addColorStop(0.26, 'rgba(255, 255, 255, 0.06)');
      bandGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.10)');
      bandGrad.addColorStop(0.84, 'rgba(0, 0, 0, 0.22)');
      bandGrad.addColorStop(1, 'rgba(0, 0, 0, 0.30)');
      ctx.fillStyle = bandGrad;
      ctx.fillRect(0, 0, w, h);

      // 6 vertical poker-chip edge stripes wrapping seamlessly over chamfer onto top rim
      const stripeColor =
        color === 'white'
          ? '#475569'
          : color === 'gold'
            ? '#fff6cc'
            : '#f8fafc';
      const step = w / 6;
      const stripeW = step * 0.31;
      for (let i = 0; i < 6; i++) {
        const sx = i * step + step * 0.345;
        ctx.fillStyle = stripeColor;
        ctx.fillRect(sx, 0, stripeW, h);

        // Crisp subtle inlay seam lines beside each ceramic stripe
        ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
        ctx.fillRect(sx - 2, 0, 2, h);
        ctx.fillRect(sx + stripeW, 0, 2, h);
      }

      // Subtle top inner lip highlight line just outside metallic bezel
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fillRect(0, 6, w, 4);
    },
    { wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping },
  );
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const CARD_THEMES: Record<
  GemColor,
  { topBg: string; midBg: string; botBg: string; accent: string }
> = {
  white: {
    topBg: '#36485e',
    midBg: '#223042',
    botBg: '#121a26',
    accent: '#e2eefb',
  },
  blue: {
    topBg: '#193a75',
    midBg: '#10244d',
    botBg: '#09142c',
    accent: '#60a5fa',
  },
  green: {
    topBg: '#0f4c36',
    midBg: '#0a3123',
    botBg: '#061d15',
    accent: '#34d399',
  },
  red: {
    topBg: '#661826',
    midBg: '#3e0e18',
    botBg: '#22070d',
    accent: '#fb7185',
  },
  black: {
    topBg: '#3b3347',
    midBg: '#211c29',
    botBg: '#110e16',
    accent: '#c4b5fd',
  },
};

/** High-DPI Renaissance gemstone development card front face */
export function getCardFrontTexture(card: DevelopmentCard): THREE.CanvasTexture {
  return createCachedTexture(`card-front-${card.id}`, 512, 704, (ctx, w, h) => {
    const theme = CARD_THEMES[card.bonus];

    // Base rich parchment-gold outer edge
    ctx.fillStyle = '#181410';
    ctx.fillRect(0, 0, w, h);

    // Card inner body
    const pad = 16;
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    const bgGrad = ctx.createLinearGradient(0, 0, w * 0.7, h);
    bgGrad.addColorStop(0, theme.topBg);
    bgGrad.addColorStop(0.55, theme.midBg);
    bgGrad.addColorStop(1, theme.botBg);
    ctx.fillStyle = bgGrad;
    ctx.fill();

    // Stylized Renaissance arch / gemstone cavern filigree background artwork
    ctx.save();
    drawRoundedRectPath(ctx, pad + 6, pad + 6, w - (pad + 6) * 2, h - (pad + 6) * 2, 22);
    ctx.clip();

    // Subtle radial radiance behind illustration
    const glow = ctx.createRadialGradient(
      w * 0.55,
      h * 0.45,
      20,
      w * 0.55,
      h * 0.45,
      w * 0.72,
    );
    glow.addColorStop(0, `${theme.accent}44`);
    glow.addColorStop(0.55, `${theme.accent}12`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Architectural Renaissance gothic arch & geometric facets (varies by tier + artVariant)
    ctx.strokeStyle = `${theme.accent}35`;
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const rx = w * (0.28 + i * 0.14);
      const ry = h * (0.42 + i * 0.12);
      ctx.beginPath();
      ctx.ellipse(w * 0.56, h * 0.56, rx, ry, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
    }

    // Decorative crystal prisms silhouette in lower-right illustration zone
    ctx.fillStyle = `${theme.accent}22`;
    ctx.beginPath();
    ctx.moveTo(w * 0.34, h);
    ctx.lineTo(w * 0.58, h * (0.38 + (card.artVariant % 3) * 0.04));
    ctx.lineTo(w * 0.84, h * 0.52);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.beginPath();
    ctx.moveTo(w * 0.58, h * (0.38 + (card.artVariant % 3) * 0.04));
    ctx.lineTo(w * 0.74, h * 0.78);
    ctx.lineTo(w * 0.42, h);
    ctx.closePath();
    ctx.fill();

    // Metallic tier stars on right center
    for (let t = 0; t < card.tier; t++) {
      const sy = h - 58 - t * 28;
      const starGrad = ctx.createRadialGradient(w - 60, sy - 2, 1, w - 58, sy, 8);
      starGrad.addColorStop(0, '#fff7cc');
      starGrad.addColorStop(0.65, '#eab308');
      starGrad.addColorStop(1, '#92600a');
      ctx.fillStyle = starGrad;
      ctx.beginPath();
      ctx.arc(w - 58, sy, 7.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Translucent frosted header banner (authentic Splendor layout!)
    const headerH = 148;
    const headerGrad = ctx.createLinearGradient(0, pad, 0, pad + headerH);
    headerGrad.addColorStop(0, 'rgba(255, 255, 255, 0.30)');
    headerGrad.addColorStop(1, 'rgba(255, 255, 255, 0.12)');
    ctx.fillStyle = headerGrad;
    ctx.fillRect(pad, pad, w - pad * 2, headerH);

    // Gold divider under header
    const divGrad = ctx.createLinearGradient(pad, 0, w - pad, 0);
    divGrad.addColorStop(0, '#b8892a');
    divGrad.addColorStop(0.5, '#fae08c');
    divGrad.addColorStop(1, '#b8892a');
    ctx.fillStyle = divGrad;
    ctx.fillRect(pad, pad + headerH, w - pad * 2, 4);

    ctx.restore();

    // Outer gilded border
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    ctx.strokeStyle =
      card.tier === 3
        ? '#f7d76b'
        : card.tier === 2
          ? '#e2b04a'
          : '#c0d2e4';
    ctx.lineWidth = 8;
    ctx.stroke();

    // Top-left prestige points (big, crisp, readable from 3D angle!)
    if (card.points > 0) {
      ctx.save();
      ctx.font = '900 106px Georgia, "Times New Roman", serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(10, 14, 22, 0.82)';
      ctx.strokeText(String(card.points), 52, pad + 78);
      ctx.fillStyle = '#fff9e6';
      ctx.fillText(String(card.points), 52, pad + 78);
      ctx.restore();
    }

    // Top-right permanent gem bonus emblem
    drawGemIcon(ctx, card.bonus, w - 88, pad + 74, 48);

    // Bottom-left cost bubbles (stacked vertically like official Splendor!)
    const costs = GEM_COLORS.map((c) => [c, card.cost[c]] as const).filter(
      ([, amt]) => amt > 0,
    );
    const bubbleRadius = 42;
    const stepY = 92;
    const startY = h - 74;

    costs.forEach(([gemColor, amount], idx) => {
      const bx = 80;
      const by = startY - idx * stepY;
      const gMeta = GEM_META[gemColor];

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;

      const cGrad = ctx.createRadialGradient(
        bx - 12,
        by - 12,
        4,
        bx,
        by,
        bubbleRadius,
      );
      cGrad.addColorStop(0, gMeta.lightHex);
      cGrad.addColorStop(0.7, gMeta.hex);
      cGrad.addColorStop(1, gMeta.darkHex);

      ctx.beginPath();
      ctx.arc(bx, by, bubbleRadius, 0, Math.PI * 2);
      ctx.fillStyle = cGrad;
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 5;
      ctx.strokeStyle = gemColor === 'white' ? '#334155' : '#f8fafc';
      ctx.stroke();

      // Cost number
      ctx.font = '800 50px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = gMeta.textHex;
      if (gemColor !== 'white') {
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.strokeText(String(amount), bx, by + 2);
      }
      ctx.fillText(String(amount), bx, by + 2);
      ctx.restore();
    });
  });
}

const DECK_STYLES: Record<
  CardTier,
  { bg1: string; bg2: string; accent: string; label: string }
> = {
  1: { bg1: '#155e43', bg2: '#09291e', accent: '#6ee7b7', label: 'I' },
  2: { bg1: '#854d0e', bg2: '#3b2005', accent: '#fcd34d', label: 'II' },
  3: { bg1: '#3b2475', bg2: '#180e36', accent: '#c4b5fd', label: 'III' },
};

/** Ornate deck card-back texture per tier */
export function getCardBackTexture(tier: CardTier): THREE.CanvasTexture {
  return createCachedTexture(`card-back-t${tier}`, 512, 704, (ctx, w, h) => {
    const style = DECK_STYLES[tier];
    ctx.fillStyle = '#14110e';
    ctx.fillRect(0, 0, w, h);

    const pad = 16;
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, style.bg1);
    grad.addColorStop(1, style.bg2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Ornate double gold frame
    ctx.strokeStyle = '#d9a441';
    ctx.lineWidth = 8;
    ctx.stroke();

    drawRoundedRectPath(ctx, pad + 22, pad + 22, w - (pad + 22) * 2, h - (pad + 22) * 2, 16);
    ctx.strokeStyle = `${style.accent}66`;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Center diamond medallion
    const cx = w / 2;
    const cy = h * 0.44;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(12, 14, 22, 0.55)';
    ctx.strokeStyle = '#e4b43a';
    ctx.lineWidth = 6;
    ctx.fillRect(-86, -86, 172, 172);
    ctx.strokeRect(-86, -86, 172, 172);
    ctx.restore();

    // Roman numeral tier
    ctx.font = '700 96px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(style.label, cx, cy + 4);

    // Tier dots at bottom (classic Splendor tier pips)
    const dotY = h - 115;
    const dotSpacing = 44;
    const startX = cx - ((tier - 1) * dotSpacing) / 2;
    for (let i = 0; i < tier; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * dotSpacing, dotY, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#fde68a';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#78350f';
      ctx.stroke();
    }

    // Subtle "SPLENDOR" engraving
    ctx.font = '600 28px Georgia, serif';
    ctx.fillStyle = 'rgba(254, 243, 199, 0.65)';
    ctx.fillText('SPLENDOR', cx, 96);
  });
}

/** High-DPI Noble square plaque texture */
export function getNobleTexture(noble: NobleTile): THREE.CanvasTexture {
  return createCachedTexture(`noble-${noble.id}`, 512, 512, (ctx, w, h) => {
    const palettes = [
      ['#5b1e31', '#260b14', '#f4c868'],
      ['#1d385c', '#0b182a', '#e9c46a'],
      ['#1b4d3e', '#092119', '#f2cc8f'],
      ['#4a2559', '#1e0d26', '#f4d35e'],
      ['#633417', '#291306', '#ffd166'],
    ];
    const [p1, p2, gold] = palettes[noble.crestVariant % palettes.length];

    ctx.fillStyle = '#1d160c';
    ctx.fillRect(0, 0, w, h);

    const pad = 16;
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, p1);
    bg.addColorStop(1, p2);
    ctx.fillStyle = bg;
    ctx.fill();

    // Right side heraldic crest illustration
    ctx.save();
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    ctx.clip();

    // Frosted left vertical requirement panel
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(pad, pad, 162, h - pad * 2);
    ctx.fillStyle = `${gold}99`;
    ctx.fillRect(pad + 162, pad, 3, h - pad * 2);

    // Crown / royal medallion in right section
    const rx = pad + 165 + (w - pad * 2 - 165) / 2;
    const ry = h * 0.44;
    const radGrad = ctx.createRadialGradient(rx, ry, 10, rx, ry, 130);
    radGrad.addColorStop(0, `${gold}40`);
    radGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = radGrad;
    ctx.beginPath();
    ctx.arc(rx, ry, 130, 0, Math.PI * 2);
    ctx.fill();

    // Stylized royal crown icon
    ctx.fillStyle = gold;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(rx - 64, ry + 36);
    ctx.lineTo(rx - 74, ry - 26);
    ctx.lineTo(rx - 30, ry + 6);
    ctx.lineTo(rx, ry - 48);
    ctx.lineTo(rx + 30, ry + 6);
    ctx.lineTo(rx + 74, ry - 26);
    ctx.lineTo(rx + 64, ry + 36);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crown base band
    ctx.fillStyle = '#fff5cc';
    ctx.fillRect(rx - 64, ry + 42, 128, 16);

    // Noble Name at bottom right
    ctx.font = '700 32px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff7df';
    ctx.fillText(noble.name, rx, h - 98);

    ctx.font = '500 22px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(255, 243, 199, 0.72)';
    ctx.fillText(noble.title, rx, h - 58);

    ctx.restore();

    // Gilded square frame
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 9;
    ctx.stroke();

    // Top-left "3" points
    ctx.font = '900 94px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 9;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.strokeText(String(noble.points), pad + 80, pad + 78);
    ctx.fillStyle = '#fff9e6';
    ctx.fillText(String(noble.points), pad + 80, pad + 78);

    // Bottom-left card requirement squares (rectangles like official Splendor!)
    const reqs = GEM_COLORS.map((c) => [c, noble.requirements[c]] as const).filter(
      ([, amt]) => amt > 0,
    );
    const boxW = 68;
    const boxH = 82;
    const gap = 14;
    const totalH = reqs.length * boxH + (reqs.length - 1) * gap;
    const startY = h - 38 - totalH;

    reqs.forEach(([gemColor, amt], idx) => {
      const x = pad + 80 - boxW / 2;
      const y = startY + idx * (boxH + gap);
      const gMeta = GEM_META[gemColor];

      drawRoundedRectPath(ctx, x, y, boxW, boxH, 12);
      ctx.fillStyle = gMeta.hex;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = gemColor === 'white' ? '#334155' : '#f8fafc';
      ctx.stroke();

      ctx.font = '800 46px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = gMeta.textHex;
      ctx.fillText(String(amt), x + boxW / 2, y + boxH / 2 + 2);
    });
  });
}

export interface CarpetMapSet {
  albedoMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

let baseCarpetMaps: CarpetMapSet | null = null;

function hash2DPeriodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function periodicValueNoise(
  u: number,
  v: number,
  period: number,
  seed: number,
): number {
  const fx = u * period;
  const fy = v * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const n00 = hash2DPeriodic(x0, y0, period, seed);
  const n10 = hash2DPeriodic(x0 + 1, y0, period, seed);
  const n01 = hash2DPeriodic(x0, y0 + 1, period, seed);
  const n11 = hash2DPeriodic(x0 + 1, y0 + 1, period, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/**
 * Generates seamless tileable woven wool-carpet / plush baize PBR maps
 * (albedo + tangent-space normalMap + dry wool roughnessMap) preserving the
 * deep emerald-midnight palette while completely eliminating plastic sheen.
 */
export function getCarpetMaterialMaps(
  repeatX = 10,
  repeatY = 7,
): CarpetMapSet {
  if (!baseCarpetMaps) {
    const S = getGpuProfile().carpetWeaveSize;
    const height = new Float32Array(S * S);
    const nap = new Float32Array(S * S);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const idx = y * S + x;

        // Soft macro carpet nap brush patches (like brushed wool / casino baize)
        const macroNap =
          periodicValueNoise(u, v, 4, 11) * 0.62 +
          periodicValueNoise(u, v, 8, 29) * 0.38;
        nap[idx] = macroNap;

        // Dense tufted wool-carpet knots + organic felt clusters
        const tuftMedium =
          periodicValueNoise(u, v, 24, 53) * 0.55 +
          periodicValueNoise(u, v, 48, 97) * 0.45;

        // Interlocking fine diagonal twill cloth weave
        const diagA = Math.sin((u + v) * Math.PI * 2 * 44);
        const diagB = Math.cos((u - v) * Math.PI * 2 * 44);
        const weave = 0.5 + 0.5 * (diagA * 0.55 + diagB * 0.45);

        // Fine individual short wool fiber micro-grain
        const microFiber = hash2DPeriodic(x, y, S, 173);
        const strandX = hash2DPeriodic(Math.floor(x / 2), y, S, 211);
        const strandY = hash2DPeriodic(x, Math.floor(y / 2), S, 257);
        const fibers = microFiber * 0.45 + strandX * 0.28 + strandY * 0.27;

        height[idx] =
          macroNap * 0.16 +
          tuftMedium * 0.36 +
          weave * 0.18 +
          fibers * 0.30;
      }
    }

    const albedoCanvas = document.createElement('canvas');
    albedoCanvas.width = S;
    albedoCanvas.height = S;
    const albedoCtx = albedoCanvas.getContext('2d')!;
    const albedoImg = albedoCtx.createImageData(S, S);

    const normalCanvas = document.createElement('canvas');
    normalCanvas.width = S;
    normalCanvas.height = S;
    const normalCtx = normalCanvas.getContext('2d')!;
    const normalImg = normalCtx.createImageData(S, S);

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = S;
    roughCanvas.height = S;
    const roughCtx = roughCanvas.getContext('2d')!;
    const roughImg = roughCtx.createImageData(S, S);

    const normalStrength = 4.6;

    for (let y = 0; y < S; y++) {
      const ym = (y - 1 + S) % S;
      const yp = (y + 1) % S;
      for (let x = 0; x < S; x++) {
        const xm = (x - 1 + S) % S;
        const xp = (x + 1) % S;
        const idx = y * S + x;
        const p = idx * 4;

        const hVal = height[idx];
        const napVal = nap[idx];

        // Multi-tone dyed wool emerald-teal yarn modulation (keeps original #143832/#0e2826 palette)
        const tuftLift = (hVal - 0.5) * 1.45;
        const napShift = (napVal - 0.5) * 0.42;
        const woolFlecks = (hash2DPeriodic(x, y, S, 313) - 0.5) * 0.26;
        const shade = 1.0 + tuftLift * 0.42 + napShift * 0.28 + woolFlecks;

        // Base lush deep emerald-pine wool RGB ≈ (24, 68, 59) so fiber texture stays vivid & rich
        const r = Math.max(7, Math.min(255, Math.round(24 * shade + tuftLift * 6)));
        const g = Math.max(18, Math.min(255, Math.round(68 * shade + tuftLift * 16)));
        const b = Math.max(16, Math.min(255, Math.round(59 * shade + tuftLift * 13)));

        albedoImg.data[p] = r;
        albedoImg.data[p + 1] = g;
        albedoImg.data[p + 2] = b;
        albedoImg.data[p + 3] = 255;

        // Tangent-space normal via periodic Sobel-like gradient
        const hL = height[y * S + xm];
        const hR = height[y * S + xp];
        const hU = height[ym * S + x];
        const hD = height[yp * S + x];
        const dx = (hR - hL) * normalStrength;
        const dy = (hD - hU) * normalStrength;
        const nx = -dx;
        const ny = -dy;
        const nz = 1.0;
        const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);

        normalImg.data[p] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
        normalImg.data[p + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
        normalImg.data[p + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
        normalImg.data[p + 3] = 255;

        // Ultra-dry wool roughness (0.87 on raised yarn tips -> 1.0 in deep fiber crevices)
        const roughByte = Math.max(
          220,
          Math.min(255, Math.round(252 - hVal * 28)),
        );
        roughImg.data[p] = roughByte;
        roughImg.data[p + 1] = roughByte;
        roughImg.data[p + 2] = roughByte;
        roughImg.data[p + 3] = 255;
      }
    }

    albedoCtx.putImageData(albedoImg, 0, 0);
    normalCtx.putImageData(normalImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    const makeTiled = (
      canvas: HTMLCanvasElement,
      isColor: boolean,
    ): THREE.CanvasTexture => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.minFilter = isColor
        ? THREE.LinearMipmapNearestFilter
        : THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      const gpu = getGpuProfile();
  tex.anisotropy = isColor ? gpu.defaultAnisotropy : gpu.dataAnisotropy;
      tex.needsUpdate = true;
      return tex;
    };

    baseCarpetMaps = {
      albedoMap: makeTiled(albedoCanvas, true),
      normalMap: makeTiled(normalCanvas, false),
      roughnessMap: makeTiled(roughCanvas, false),
    };
  }

  // Clone lightweight texture wrappers with independent repeat scales sharing the same GPU image
  const withRepeat = (src: THREE.CanvasTexture): THREE.CanvasTexture => {
    const tex = src.clone();
    tex.repeat.set(repeatX, repeatY);
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedoMap: withRepeat(baseCarpetMaps.albedoMap),
    normalMap: withRepeat(baseCarpetMaps.normalMap),
    roughnessMap: withRepeat(baseCarpetMaps.roughnessMap),
  };
}

/**
 * Transparent edge-vignette + stitched antique-gold embroidery trim overlay
 * resting seamlessly over the high-frequency tiled wool carpet.
 */
export function getCarpetTrimOverlayTexture(): THREE.CanvasTexture {
  return createCachedTexture('table-carpet-trim-v1', 1024, 716, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);

    // Subtle plush edge vignette where the wool carpet tucks into the walnut brass frame
    const vig = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.24,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.62,
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(0.68, 'rgba(3, 12, 13, 0.14)');
    vig.addColorStop(1, 'rgba(2, 9, 10, 0.36)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Recessed perimeter seam shadow right along brass inlay edge
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = 14;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // Outer stitched antique-gold embroidery border (dashed thread stitches + subtle groove)
    const pad1 = 30;
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.lineWidth = 6;
    ctx.strokeRect(pad1, pad1, w - pad1 * 2, h - pad1 * 2);

    ctx.strokeStyle = 'rgba(214, 178, 86, 0.42)';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([10, 5]);
    ctx.strokeRect(pad1, pad1, w - pad1 * 2, h - pad1 * 2);

    // Inner delicate stitched hairline
    const pad2 = 46;
    ctx.strokeStyle = 'rgba(214, 178, 86, 0.22)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 6]);
    ctx.strokeRect(pad2, pad2, w - pad2 * 2, h - pad2 * 2);
    ctx.setLineDash([]);

    // Small woven corner diamond motifs
    const corners: [number, number][] = [
      [pad2, pad2],
      [w - pad2, pad2],
      [pad2, h - pad2],
      [w - pad2, h - pad2],
    ];
    for (const [cx, cy] of corners) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(214, 178, 86, 0.34)';
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
    }
    ctx.restore();
  });
}

/** Legacy alias preserved for compatibility */
export function getVelvetFeltTexture(): THREE.CanvasTexture {
  return getCarpetMaterialMaps().albedoMap;
}

/**
 * Procedural soft volumetric golden-champagne caustic halo texture for lifted/selected chips.
 * Designed for AdditiveBlending with seamless fade to zero alpha well before quad edges.
 */
export function getSelectionHaloTexture(): THREE.CanvasTexture {
  return createCachedTexture('selection-halo-volumetric-v1', 512, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const R = w * 0.485;

    // 1. Wide atmospheric golden-champagne velvet radiance
    const outerGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    outerGlow.addColorStop(0, 'rgba(255, 241, 198, 0.34)');
    outerGlow.addColorStop(0.26, 'rgba(246, 214, 134, 0.28)');
    outerGlow.addColorStop(0.48, 'rgba(232, 188, 92, 0.16)');
    outerGlow.addColorStop(0.68, 'rgba(198, 148, 56, 0.065)');
    outerGlow.addColorStop(0.86, 'rgba(162, 114, 36, 0.015)');
    outerGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = outerGlow;
    ctx.fillRect(0, 0, w, h);

    // 2. Soft refracted caustic ring pooling gently around the chip perimeter
    const causticRing = ctx.createRadialGradient(cx, cy, R * 0.34, cx, cy, R * 0.92);
    causticRing.addColorStop(0, 'rgba(246, 214, 134, 0)');
    causticRing.addColorStop(0.3, 'rgba(255, 232, 168, 0.24)');
    causticRing.addColorStop(0.46, 'rgba(246, 214, 134, 0.36)');
    causticRing.addColorStop(0.62, 'rgba(222, 174, 80, 0.13)');
    causticRing.addColorStop(0.84, 'rgba(180, 128, 42, 0.02)');
    causticRing.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = causticRing;
    ctx.fillRect(0, 0, w, h);

    // 3. Subtle organic radial caustic light rays
    const rayCount = 24;
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < rayCount; i++) {
      const ang = (i / rayCount) * Math.PI * 2;
      const harmonic = 0.5 + 0.5 * Math.sin(i * 2.3 + 0.6);
      const innerR = R * (0.38 + (i % 2) * 0.05);
      const outerR = R * (0.76 + harmonic * 0.17);
      const halfSpread = 0.022 + harmonic * 0.02;
      const peakAlpha = 0.045 + harmonic * 0.055;

      ctx.save();
      ctx.rotate(ang);
      const rayGrad = ctx.createLinearGradient(innerR, 0, outerR, 0);
      rayGrad.addColorStop(0, 'rgba(255, 240, 192, 0)');
      rayGrad.addColorStop(0.32, `rgba(246, 214, 134, ${peakAlpha.toFixed(3)})`);
      rayGrad.addColorStop(0.68, `rgba(232, 186, 88, ${(peakAlpha * 0.38).toFixed(3)})`);
      rayGrad.addColorStop(1, 'rgba(210, 158, 60, 0)');

      ctx.beginPath();
      ctx.moveTo(innerR, 0);
      ctx.lineTo(outerR, -outerR * halfSpread);
      ctx.lineTo(outerR, outerR * halfSpread);
      ctx.closePath();
      ctx.fillStyle = rayGrad;
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 4. Whisper-thin engraved double filigree ring
    const outerFiligreeR = R * 0.65;
    const innerFiligreeR = R * 0.595;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerFiligreeR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(246, 214, 134, 0.14)';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, outerFiligreeR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 239, 190, 0.44)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, innerFiligreeR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(246, 214, 134, 0.28)';
    ctx.lineWidth = 1.05;
    ctx.stroke();

    // Delicate cardinal diamond engravings & midpoint micro-beads between the filigree rings
    const midTrackR = (outerFiligreeR + innerFiligreeR) * 0.5;
    for (let i = 0; i < 16; i++) {
      const ang = (i * Math.PI) / 8;
      const px = cx + Math.cos(ang) * midTrackR;
      const py = cy + Math.sin(ang) * midTrackR;
      if (i % 2 === 0) {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(4.2, 0);
        ctx.lineTo(0, 2.3);
        ctx.lineTo(-4.2, 0);
        ctx.lineTo(0, -2.3);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 244, 208, 0.44)';
        ctx.fill();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(px, py, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(246, 214, 134, 0.26)';
        ctx.fill();
      }
    }
    ctx.restore();

    // 5. Soft radial vignette mask guarantees 100% seamless zero-alpha edges
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(cx, cy, R * 0.78, cx, cy, R);
    mask.addColorStop(0, 'rgba(255, 255, 255, 1)');
    mask.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  });
}

/** Crisp 3D tabletop circular/pill badge texture (replaces drei <Html> for zero React-19 warnings) */
export function getCountBadgeTexture(
  label: string,
  variant: 'default' | 'staged' | 'empty' | 'deck' = 'default',
): THREE.CanvasTexture {
  const isPill = variant === 'staged' && label.length > 3;
  const w = isPill ? 384 : 256;
  const h = 256;

  return createCachedTexture(`badge-v3-${variant}-${label}`, w, h, (ctx, cw, ch) => {
    ctx.clearRect(0, 0, cw, ch);

    const pad = 18;
    const radius = (ch - pad * 2) / 2;
    drawRoundedRectPath(ctx, pad, pad, cw - pad * 2, ch - pad * 2, radius);

    if (variant === 'staged' || variant === 'deck') {
      // Dark smoked-obsidian round medallion with warm champagne inner luster
      const bgGrad = ctx.createRadialGradient(
        cw * 0.42,
        ch * 0.34,
        12,
        cw * 0.5,
        ch * 0.5,
        cw * 0.56,
      );
      bgGrad.addColorStop(0, 'rgba(30, 33, 44, 0.97)');
      bgGrad.addColorStop(0.62, 'rgba(13, 16, 25, 0.98)');
      bgGrad.addColorStop(1, 'rgba(5, 7, 12, 0.99)');
      ctx.fillStyle = bgGrad;
      ctx.fill();

      // Subtle warm golden top-edge internal sheen
      ctx.save();
      ctx.clip();
      const topSheen = ctx.createRadialGradient(
        cw * 0.5,
        pad,
        8,
        cw * 0.5,
        pad + 34,
        cw * 0.48,
      );
      topSheen.addColorStop(
        0,
        variant === 'staged'
          ? 'rgba(246, 214, 134, 0.28)'
          : 'rgba(246, 214, 134, 0.22)',
      );
      topSheen.addColorStop(1, 'rgba(246, 214, 134, 0)');
      ctx.fillStyle = topSheen;
      ctx.fillRect(0, 0, cw, ch);
      ctx.restore();

      // Outer antique-champagne gold rim
      const goldRim = ctx.createLinearGradient(pad, pad, cw - pad, ch - pad);
      goldRim.addColorStop(0, '#fff2c2');
      goldRim.addColorStop(0.45, '#e2b857');
      goldRim.addColorStop(1, '#8c661c');
      drawRoundedRectPath(ctx, pad, pad, cw - pad * 2, ch - pad * 2, radius);
      ctx.lineWidth = 8.5;
      ctx.strokeStyle = goldRim;
      ctx.stroke();

      // Recessed inner hairline gold filigree rim (double-gold medallion!)
      const inset = pad + 17;
      const innerR = (ch - inset * 2) / 2;
      drawRoundedRectPath(ctx, inset, inset, cw - inset * 2, ch - inset * 2, innerR);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(246, 214, 134, 0.56)';
      ctx.stroke();
    } else if (variant === 'empty') {
      const bgGrad = ctx.createRadialGradient(
        cw * 0.45,
        ch * 0.36,
        10,
        cw * 0.5,
        ch * 0.5,
        cw * 0.55,
      );
      bgGrad.addColorStop(0, 'rgba(20, 27, 42, 0.86)');
      bgGrad.addColorStop(1, 'rgba(8, 12, 22, 0.90)');
      ctx.fillStyle = bgGrad;
      ctx.fill();
      ctx.lineWidth = 7.5;
      ctx.strokeStyle = 'rgba(138, 148, 166, 0.46)';
      ctx.stroke();

      const inset = pad + 16;
      const innerR = (ch - inset * 2) / 2;
      drawRoundedRectPath(ctx, inset, inset, cw - inset * 2, ch - inset * 2, innerR);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.stroke();
    } else {
      const bgGrad = ctx.createRadialGradient(
        cw * 0.42,
        ch * 0.34,
        12,
        cw * 0.5,
        ch * 0.5,
        Math.max(cw, ch) * 0.58,
      );
      bgGrad.addColorStop(0, 'rgba(20, 26, 38, 0.95)');
      bgGrad.addColorStop(1, 'rgba(6, 10, 17, 0.97)');
      ctx.fillStyle = bgGrad;
      ctx.fill();
      ctx.lineWidth = 8.5;
      ctx.strokeStyle = 'rgba(218, 180, 74, 0.62)';
      ctx.stroke();
    }

    const isTwoDigit = label.length >= 2;
    ctx.font =
      variant === 'deck'
        ? `800 ${isTwoDigit ? 104 : 114}px -apple-system, BlinkMacSystemFont, sans-serif`
        : variant === 'staged'
          ? '700 104px -apple-system, BlinkMacSystemFont, sans-serif'
          : `800 ${isTwoDigit ? 102 : 114}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (variant === 'staged' || variant === 'deck') {
      ctx.save();
      ctx.shadowColor = 'rgba(246, 214, 134, 0.42)';
      ctx.shadowBlur = 16;
      const textGrad = ctx.createLinearGradient(0, ch * 0.24, 0, ch * 0.78);
      textGrad.addColorStop(0, '#fff9df');
      textGrad.addColorStop(0.55, '#f2cf78');
      textGrad.addColorStop(1, '#cf9d3a');
      ctx.fillStyle = textGrad;
      ctx.fillText(label, cw / 2, ch / 2 + 4);
      ctx.restore();
    } else {
      ctx.fillStyle = variant === 'empty' ? '#7b8aa0' : '#fef3c7';
      ctx.fillText(label, cw / 2, ch / 2 + 4);
    }
  });
}

/** Stacked gilt-edged card layers texture for 3D deck box sides */
export function getDeckSideTexture(tier: CardTier): THREE.CanvasTexture {
  return createCachedTexture(`deck-side-t${tier}`, 256, 256, (ctx, w, h) => {
    const baseHex = tier === 3 ? '#c8a654' : tier === 2 ? '#c2a46c' : '#b8b09c';
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);

    // Horizontal stacked cardstock slices with micro-shadows and gilt highlights
    const sliceCount = 26;
    const sliceH = h / sliceCount;
    for (let i = 0; i < sliceCount; i++) {
      const y = i * sliceH;
      const shade = ((i * 37) % 11) - 5;
      ctx.fillStyle =
        shade > 0
          ? `rgba(255, 245, 215, ${(shade * 0.045).toFixed(3)})`
          : `rgba(24, 16, 8, ${(-shade * 0.055).toFixed(3)})`;
      ctx.fillRect(0, y, w, sliceH);

      // Crisp seam line between cards
      ctx.fillStyle = 'rgba(20, 14, 8, 0.42)';
      ctx.fillRect(0, y, w, 1.4);
      ctx.fillStyle = 'rgba(255, 244, 200, 0.28)';
      ctx.fillRect(0, y + 1.4, w, 1.0);
    }

    // Subtle vertical ambient vignette at left/right card corners
    const edgeGrad = ctx.createLinearGradient(0, 0, w, 0);
    edgeGrad.addColorStop(0, 'rgba(0, 0, 0, 0.25)');
    edgeGrad.addColorStop(0.12, 'rgba(0, 0, 0, 0)');
    edgeGrad.addColorStop(0.88, 'rgba(0, 0, 0, 0)');
    edgeGrad.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, w, h);
  });
}

/**
 * Shared procedural PBR maps (roughness, metalness, bump) for Development Card front faces.
 * Non-color maps strictly use THREE.NoColorSpace for physically accurate specular & foil response.
 */
export function getCardPbrMaps(tier: CardTier): PbrMapSet {
  const key = `card-pbr-v2-t${tier}`;
  const cached = pbrCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 704;
  const pad = 16;
  const headerH = 148;
  const gemX = w - 88;
  const gemY = pad + 74;

  // 1. Metalness map (NoColorSpace): strictly ONLY real gold foil features (never dark artwork lines!)
  const metalnessMap = createCachedDataTexture(`${key}-metal`, w, h, (ctx) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    // Pure metallic gold divider bar under header
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(pad, pad + headerH - 1, w - pad * 2, 4);

    // Metallic tier stars on right
    ctx.fillStyle = '#e8e8e8';
    for (let t = 0; t < tier; t++) {
      ctx.beginPath();
      ctx.arc(w - 58, h - 58 - t * 28, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer gilded foil border (matches exact stroke width of albedo border)
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    ctx.strokeStyle = '#f2f2f2';
    ctx.lineWidth = 8;
    ctx.stroke();

    // Subtle specular sheen on top-right gem cut emblem
    const gemGrad = ctx.createRadialGradient(gemX, gemY, 6, gemX, gemY, 46);
    gemGrad.addColorStop(0, '#787878');
    gemGrad.addColorStop(0.75, '#484848');
    gemGrad.addColorStop(1, '#000000');
    ctx.beginPath();
    ctx.arc(gemX, gemY, 46, 0, Math.PI * 2);
    ctx.fillStyle = gemGrad;
    ctx.fill();
  });

  // 2. Roughness map (NoColorSpace): rich velvety linen cardstock (0.78) vs brushed satin gold (0.24) & glossy jewel (0.16)
  const roughnessMap = createCachedDataTexture(`${key}-rough`, w, h, (ctx) => {
    ctx.fillStyle = '#c8c8c8';
    ctx.fillRect(0, 0, w, h);
    drawMicroGrain(ctx, w, h, 3, 0.05, 0.06, true);

    // Subtle satin header band
    ctx.save();
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    ctx.clip();
    ctx.fillStyle = '#888888';
    ctx.fillRect(pad, pad, w - pad * 2, headerH);
    ctx.restore();

    // Satin brushed gold divider bar & tier stars
    ctx.fillStyle = '#3c3c3c';
    ctx.fillRect(pad, pad + headerH - 1, w - pad * 2, 4);
    for (let t = 0; t < tier; t++) {
      ctx.beginPath();
      ctx.arc(w - 58, h - 58 - t * 28, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Satin brushed gold outer frame
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    ctx.strokeStyle = '#3a3a3a';
    ctx.lineWidth = 9;
    ctx.stroke();

    // Glossy top-right gem medallion
    ctx.beginPath();
    ctx.arc(gemX, gemY, 46, 0, Math.PI * 2);
    ctx.fillStyle = '#282828';
    ctx.fill();
  });

  // 3. Bump map (NoColorSpace): clean subtle embossing ONLY on frame, divider, and gem dome
  const bumpMap = createCachedDataTexture(`${key}-bump`, w, h, (ctx) => {
    ctx.fillStyle = '#505050';
    ctx.fillRect(0, 0, w, h);

    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    ctx.fillStyle = '#787878';
    ctx.fill();

    // Gently elevated divider & outer border
    ctx.fillStyle = '#c8c8c8';
    ctx.fillRect(pad, pad + headerH - 1, w - pad * 2, 4);

    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    ctx.strokeStyle = '#d8d8d8';
    ctx.lineWidth = 8;
    ctx.stroke();

    // Smooth embossed dome on top-right gem medallion
    const gemBump = ctx.createRadialGradient(gemX, gemY, 4, gemX, gemY, 46);
    gemBump.addColorStop(0, '#dedede');
    gemBump.addColorStop(0.65, '#a8a8a8');
    gemBump.addColorStop(1, '#787878');
    ctx.beginPath();
    ctx.arc(gemX, gemY, 46, 0, Math.PI * 2);
    ctx.fillStyle = gemBump;
    ctx.fill();
  });

  const bundle: PbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  pbrCache.set(key, bundle);
  return bundle;
}

/**
 * Shared procedural PBR maps for ornate Development Card / Deck backs.
 * Gives gleaming metallic gold diamond frames, Roman numerals, and embossed borders
 * against matte emerald/amber/royal velvet stock.
 */
export function getCardBackPbrMaps(tier: CardTier = 1): PbrMapSet {
  const key = `card-back-pbr-t${tier}`;
  const cached = pbrCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 704;
  const pad = 16;
  const cx = w / 2;
  const cy = h * 0.44;
  const label = DECK_STYLES[tier].label;
  const dotY = h - 115;
  const dotSpacing = 44;
  const startX = cx - ((tier - 1) * dotSpacing) / 2;

  const drawFoilElements = (
    ctx: CanvasRenderingContext2D,
    primary: string,
    secondary: string,
    diamondFill: string,
    outerW: number,
  ) => {
    // Outer gold frame
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    ctx.strokeStyle = primary;
    ctx.lineWidth = outerW;
    ctx.stroke();

    // Inner filigree frame
    drawRoundedRectPath(ctx, pad + 22, pad + 22, w - (pad + 22) * 2, h - (pad + 22) * 2, 16);
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // Center diamond medallion
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = diamondFill;
    ctx.fillRect(-86, -86, 172, 172);
    ctx.strokeStyle = primary;
    ctx.lineWidth = 9;
    ctx.strokeRect(-86, -86, 172, 172);
    ctx.restore();

    // Roman numeral tier
    ctx.font = '700 96px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = primary;
    ctx.fillText(label, cx, cy + 4);

    // Tier pips at bottom
    for (let i = 0; i < tier; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * dotSpacing, dotY, 14, 0, Math.PI * 2);
      ctx.fillStyle = primary;
      ctx.fill();
    }

    // "SPLENDOR" engraving
    ctx.font = '600 28px Georgia, serif';
    ctx.fillStyle = secondary;
    ctx.fillText('SPLENDOR', cx, 96);
  };

  const metalnessMap = createCachedDataTexture(`${key}-metal`, w, h, (ctx) => {
    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, w, h);
    drawFoilElements(ctx, '#ffffff', '#dcdcdc', '#242424', 11);
  });

  const roughnessMap = createCachedDataTexture(`${key}-rough`, w, h, (ctx) => {
    // Matte velvet cardstock (~0.70) with fine suede micro-grain
    ctx.fillStyle = '#b4b4b4';
    ctx.fillRect(0, 0, w, h);
    drawMicroGrain(ctx, w, h, 3, 0.08, 0.09, true);
    drawFoilElements(ctx, '#181818', '#242424', '#383838', 12);
  });

  const bumpMap = createCachedDataTexture(`${key}-bump`, w, h, (ctx) => {
    ctx.fillStyle = '#2c2c2c';
    ctx.fillRect(0, 0, w, h);
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
    ctx.fillStyle = '#646464';
    ctx.fill();
    ctx.save();
    ctx.clip();
    drawMicroGrain(ctx, w, h, 3, 0.05, 0.05, true);
    ctx.restore();

    drawFoilElements(ctx, '#f6f6f6', '#cccccc', '#484848', 11);
  });

  const bundle: PbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  pbrCache.set(key, bundle);
  return bundle;
}

/**
 * Shared procedural PBR maps for Noble square plaques (512x512).
 * Embossed 24k gold outer frame, vertical divider, and royal crown crest.
 */
export function getNoblePbrMaps(): PbrMapSet {
  const key = 'noble-pbr-v1';
  const cached = pbrCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 512;
  const pad = 16;
  const rx = pad + 165 + (w - pad * 2 - 165) / 2;
  const ry = h * 0.44;

  const drawCrownShape = (ctx: CanvasRenderingContext2D, fillStyle: string | CanvasGradient) => {
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    ctx.moveTo(rx - 64, ry + 36);
    ctx.lineTo(rx - 74, ry - 26);
    ctx.lineTo(rx - 30, ry + 6);
    ctx.lineTo(rx, ry - 48);
    ctx.lineTo(rx + 30, ry + 6);
    ctx.lineTo(rx + 74, ry - 26);
    ctx.lineTo(rx + 64, ry + 36);
    ctx.closePath();
    ctx.fill();

    // Crown base band
    ctx.fillRect(rx - 64, ry + 42, 128, 16);
  };

  const metalnessMap = createCachedDataTexture(`${key}-metal`, w, h, (ctx) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    ctx.clip();

    // Vertical gold divider bar
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(pad + 161, pad, 4, h - pad * 2);

    // 24k gold crown crest
    drawCrownShape(ctx, '#f2f2f2');
    ctx.restore();

    // Gilded outer frame
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    ctx.strokeStyle = '#f2f2f2';
    ctx.lineWidth = 9;
    ctx.stroke();
  });

  const roughnessMap = createCachedDataTexture(`${key}-rough`, w, h, (ctx) => {
    // Rich velvety tapestry matte body (~0.76) so Nobles never bleach in overhead light
    ctx.fillStyle = '#c4c4c4';
    ctx.fillRect(0, 0, w, h);
    drawMicroGrain(ctx, w, h, 3, 0.05, 0.06, true);

    ctx.save();
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    ctx.clip();

    // Satin frosted left panel
    ctx.fillStyle = '#868686';
    ctx.fillRect(pad, pad, 162, h - pad * 2);

    // Brushed satin gold bar & royal crown
    ctx.fillStyle = '#3c3c3c';
    ctx.fillRect(pad + 161, pad, 4, h - pad * 2);
    drawCrownShape(ctx, '#383838');
    ctx.restore();

    // Brushed satin gilded outer frame
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    ctx.strokeStyle = '#3a3a3a';
    ctx.lineWidth = 10;
    ctx.stroke();
  });

  const bumpMap = createCachedDataTexture(`${key}-bump`, w, h, (ctx) => {
    ctx.fillStyle = '#505050';
    ctx.fillRect(0, 0, w, h);

    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    ctx.fillStyle = '#747474';
    ctx.fill();

    ctx.save();
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    ctx.clip();

    // Gently elevated divider & embossed 24k crown
    ctx.fillStyle = '#c8c8c8';
    ctx.fillRect(pad + 161, pad, 4, h - pad * 2);
    drawCrownShape(ctx, '#dedede');
    ctx.restore();

    // Clean raised gilded outer frame
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 24);
    ctx.strokeStyle = '#d4d4d4';
    ctx.lineWidth = 9;
    ctx.stroke();
  });

  const bundle: PbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  pbrCache.set(key, bundle);
  return bundle;
}

/**
 * Shared procedural PBR maps for Poker-Chip token top/medallion faces (512x512).
 * Tactile matte clay outer stripes (~0.58 roughness), gleaming metallic bezel ring
 * (metalness 1.0, roughness 0.14), and recessed center dish with real bump depth.
 */
export function getTokenTopPbrMaps(): PbrMapSet {
  const key = 'token-top-pbr-v1';
  const cached = pbrCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 512;
  const cx = w / 2;
  const cy = h / 2;
  const R = w / 2 - 4;

  const metalnessMap = createCachedDataTexture(`${key}-metal`, w, h, (ctx) => {
    // Low metalness tactile ceramic outer rim
    ctx.fillStyle = '#121212';
    ctx.fillRect(0, 0, w, h);

    // Subtle inlaid inner ceramic ring accent
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.75, 0, Math.PI * 2);
    ctx.strokeStyle = '#b0b0b0';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Recessed enamel dish interior
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.67, 0, Math.PI * 2);
    ctx.fillStyle = '#282828';
    ctx.fill();

    // Pure metallic bezel ring (metalness 1.0)
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.67, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 13;
    ctx.stroke();

    // 12 metallic filigree studs around dish
    ctx.fillStyle = '#f2f2f2';
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6;
      const dx = cx + Math.cos(ang) * R * 0.56;
      const dy = cy + Math.sin(ang) * R * 0.56;
      ctx.beginPath();
      ctx.arc(dx, dy, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center gemstone emblem specular bed
    const gemBed = ctx.createRadialGradient(cx, cy, 8, cx, cy, R * 0.42);
    gemBed.addColorStop(0, '#d8d8d8');
    gemBed.addColorStop(0.75, '#a8a8a8');
    gemBed.addColorStop(1, '#282828');
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = gemBed;
    ctx.fill();
  });

  const roughnessMap = createCachedDataTexture(`${key}-rough`, w, h, (ctx) => {
    // Tactile matte ceramic clay (~0.58)
    ctx.fillStyle = '#949494';
    ctx.fillRect(0, 0, w, h);

    // Slightly smoother glazed stripe inlays (~0.48)
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 6; i++) {
      const a0 = (i * Math.PI) / 3 - 0.16;
      const a1 = (i * Math.PI) / 3 + 0.16;
      ctx.beginPath();
      ctx.arc(0, 0, R, a0, a1);
      ctx.arc(0, 0, R * 0.77, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = '#7a7a7a';
      ctx.fill();
    }
    ctx.restore();

    // Fine ceramic clay grain on outer ring
    drawMicroGrain(ctx, w, h, 3, 0.085, 0.095, false);

    // Smooth satin recessed center dish (~0.22)
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.67, 0, Math.PI * 2);
    ctx.fillStyle = '#383838';
    ctx.fill();

    // Gleaming polished metallic bezel ring (~0.14)
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.67, 0, Math.PI * 2);
    ctx.strokeStyle = '#242424';
    ctx.lineWidth = 14;
    ctx.stroke();

    // Glossy filigree studs & gem emblem
    ctx.fillStyle = '#1c1c1c';
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6;
      const dx = cx + Math.cos(ang) * R * 0.56;
      const dy = cy + Math.sin(ang) * R * 0.56;
      ctx.beginPath();
      ctx.arc(dx, dy, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#1a1a1a';
    ctx.fill();
  });

  const bumpMap = createCachedDataTexture(`${key}-bump`, w, h, (ctx) => {
    ctx.fillStyle = '#585858';
    ctx.fillRect(0, 0, w, h);

    // Outer beveled ceramic rim sloping gently down at the outer lip
    const rimGrad = ctx.createRadialGradient(cx, cy, R * 0.7, cx, cy, R);
    rimGrad.addColorStop(0, '#dcdcdc');
    rimGrad.addColorStop(0.75, '#d6d6d6');
    rimGrad.addColorStop(0.92, '#a8a8a8');
    rimGrad.addColorStop(1, '#505050');
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();

    // Subtle engraved seams around ceramic edge stripes
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 6; i++) {
      const a0 = (i * Math.PI) / 3 - 0.16;
      const a1 = (i * Math.PI) / 3 + 0.16;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.96, a0, a1);
      ctx.arc(0, 0, R * 0.77, a1, a0, true);
      ctx.closePath();
      ctx.strokeStyle = '#929292';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();

    drawMicroGrain(ctx, w, h, 3, 0.045, 0.045, false);

    // Physically recessed center dish bowl
    const dishGrad = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 0.67);
    dishGrad.addColorStop(0, '#444444');
    dishGrad.addColorStop(0.84, '#4c4c4c');
    dishGrad.addColorStop(0.95, '#787878');
    dishGrad.addColorStop(1, '#c8c8c8');
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.67, 0, Math.PI * 2);
    ctx.fillStyle = dishGrad;
    ctx.fill();

    // Raised machined bezel ring ridge
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.67, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 11;
    ctx.stroke();

    // Raised filigree dots
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6;
      const dx = cx + Math.cos(ang) * R * 0.56;
      const dy = cy + Math.sin(ang) * R * 0.56;
      ctx.beginPath();
      ctx.arc(dx, dy, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#cfcfcf';
      ctx.fill();
    }

    // Subtle embossed center medallion gem relief
    const gemBump = ctx.createRadialGradient(cx, cy, 4, cx, cy, R * 0.38);
    gemBump.addColorStop(0, '#c8c8c8');
    gemBump.addColorStop(0.7, '#949494');
    gemBump.addColorStop(1, '#484848');
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = gemBump;
    ctx.fill();
  });

  const bundle: PbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  pbrCache.set(key, bundle);
  return bundle;
}

/**
 * Shared procedural PBR maps for the sculpted beveled poker-chip outer rim & side wall.
 * Aligns seamlessly with getTokenSideTexture's 6 ceramic stripes.
 */
export function getTokenSidePbrMaps(): PbrMapSet {
  const key = 'token-side-pbr-v1';
  const cached = pbrCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 128;
  const step = w / 6;
  const stripeW = step * 0.31;

  const metalnessMap = createCachedDataTexture(
    `${key}-metal`,
    w,
    h,
    (ctx) => {
      ctx.fillStyle = '#101010';
      ctx.fillRect(0, 0, w, h);
      // Subtle metallic sheen along top inner lip right beside bezel
      ctx.fillStyle = '#484848';
      ctx.fillRect(0, 0, w, 14);
    },
    { wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping },
  );

  const roughnessMap = createCachedDataTexture(
    `${key}-rough`,
    w,
    h,
    (ctx) => {
      // Matte tactile ceramic body (~0.58)
      ctx.fillStyle = '#949494';
      ctx.fillRect(0, 0, w, h);
      // Slightly smoother glazed ceramic stripes (~0.45)
      ctx.fillStyle = '#737373';
      for (let i = 0; i < 6; i++) {
        ctx.fillRect(i * step + step * 0.345, 0, stripeW, h);
      }
      drawMicroGrain(ctx, w, h, 2, 0.08, 0.09, false);
    },
    { wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping },
  );

  const bumpMap = createCachedDataTexture(
    `${key}-bump`,
    w,
    h,
    (ctx) => {
      ctx.fillStyle = '#909090';
      ctx.fillRect(0, 0, w, h);
      // Subtle inlaid stripe grooves & milled edge grip micro-ridges
      for (let i = 0; i < 6; i++) {
        const sx = i * step + step * 0.345;
        ctx.fillStyle = '#9e9e9e';
        ctx.fillRect(sx, 0, stripeW, h);
        ctx.fillStyle = '#484848';
        ctx.fillRect(sx - 2, 0, 2, h);
        ctx.fillRect(sx + stripeW, 0, 2, h);
      }
      // Fine knurled ceramic grip texture along outer vertical middle wall
      for (let x = 0; x < w; x += 4) {
        ctx.fillStyle = x % 8 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect(x, h * 0.36, 2, h * 0.28);
      }
    },
    { wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping },
  );

  const bundle: PbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  pbrCache.set(key, bundle);
  return bundle;
}
