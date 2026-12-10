/**
 * Automatic GPU tier detection & memory/fillrate budgeting.
 *
 * Integrated GPUs (especially Windows AMD Vega / RDNA 600M-800M & Intel UHD/Iris
 * running over ANGLE D3D11 with shared system RAM and 512MB UMA aperture) suffer
 * severely from 300MB+ uncompressed textures, 4x MSAA at 2x 2.5K/4K DPR, 16x
 * anisotropy with negative LOD bias, PCFSoftShadowMap 9-tap shadow blur, and
 * live `backdrop-filter: blur()` over animating WebGL canvases.
 *
 * This module classifies the host GPU once before Canvas mount so DPR, shadow
 * filtering, anisotropy, texture supersampling, and HUD compositing lock in
 * cleanly with zero mid-load swapchain reallocations.
 */

import { detectIsMobileUserAgent, detectIsTouchDevice } from '../utils/device';

export type GpuTier = 'high' | 'balanced';

export interface GpuProfile {
  tier: GpuTier;
  isMobile: boolean;
  rendererName: string;
  /** Maximum effective Canvas pixel ratio */
  maxDpr: number;
  /** Hard ceiling on total WebGL backbuffer pixels (width * height) */
  maxCanvasPixels: number;
  /** Shadow map mode: 'percentage' (4-tap PCF) vs 'basic' (1-tap) */
  shadowMode: 'percentage' | 'basic';
  /** Directional shadow map resolution (static baked once) */
  shadowMapSize: 1024 | 512;
  /** Card & noble front CanvasTexture supersample factor (base 512x704 / 512x512) */
  cardSupersample: number;
  /** Card back CanvasTexture supersample factor */
  cardBackSupersample: number;
  /** Card gem normal map resolution scale (base 512x704) */
  cardNormalScale: number;
  /** Carpet trim overlay resolution scale (base 1210x740) */
  carpetTrimScale: number;
  /** Chip center well resolution scale (base 512x512) */
  chipWellScale: number;
  /** Anisotropy caps (clamped against hardware maxAnisotropy by Three.js) */
  cardAnisotropy: number;
  defaultAnisotropy: number;
  dataAnisotropy: number;
  /** Subtle negative mipmap LOD bias for card/noble faces */
  mapLodBias: number;
  /** Enable pointer camera parallax in tilted views (disabled on integrated GPUs to save frames) */
  enableCameraParallax: boolean;
}

const INTEGRATED_OR_SOFTWARE_RE =
  /swiftshader|llvmpipe|software|microsoft basic render|vmware|virtualbox|intel|uhd graphics|iris|hd graphics|mali-g[35]|adreno \(tm\) [345]/i;

const AMD_DISCRETE_RE =
  /radeon\s*(rx|pro|vii|r9|r7|hd\s*[789]|w[56789]\d{3}|instinct|frontier)|firepro/i;

const AMD_INTEGRATED_RE =
  /amd|radeon|vega|renoir|cezanne|barcelo|rembrandt|phoenix|hawk\s*point|strix|lucienne|picasso|raven|mendocino|610m|660m|680m|740m|760m|780m|880m|890m/i;

const HIGH_END_GPU_RE =
  /apple\s*(m[1-9]|gpu)|nvidia|geforce|rtx|gtx|quadro|tesla/i;

function readQueryOverride(): GpuTier | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = new URLSearchParams(window.location.search).get('gpu');
    if (val === 'high' || val === 'balanced') return val;
  } catch {
    // ignore malformed URLs
  }
  return null;
}

function probeWebGLRendererName(): string {
  if (typeof document === 'undefined') return 'ssr';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const gl =
      canvas.getContext('webgl2', {
        failIfMajorPerformanceCaveat: false,
        powerPreference: 'high-performance',
      }) ||
      canvas.getContext('webgl', {
        failIfMajorPerformanceCaveat: false,
        powerPreference: 'high-performance',
      });
    if (!gl) return 'unknown';

    let renderer = String(gl.getParameter(gl.RENDERER) ?? 'unknown');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.trim()) {
        renderer = unmasked.trim();
      }
    }
    // Immediately release probe context so we never hold an extra WebGL context slot
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return renderer;
  } catch {
    return 'unknown';
  }
}

function detectIsMobileHardware(): boolean {
  if (typeof window === 'undefined') return false;
  if (detectIsMobileUserAgent()) return true;
  const minSide = Math.min(window.innerWidth || 1280, window.innerHeight || 720);
  return detectIsTouchDevice() && minSide <= 540;
}

function classifyGpuTier(rendererName: string, isMobile: boolean): GpuTier {
  const override = readQueryOverride();
  if (override) return override;

  if (isMobile) {
    return 'balanced';
  }
  if (INTEGRATED_OR_SOFTWARE_RE.test(rendererName)) {
    return 'balanced';
  }
  if (HIGH_END_GPU_RE.test(rendererName) || AMD_DISCRETE_RE.test(rendererName)) {
    return 'high';
  }
  // Any remaining AMD / Radeon string (e.g. "ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 ...)")
  // is an APU / integrated GPU.
  if (AMD_INTEGRATED_RE.test(rendererName)) {
    return 'balanced';
  }

  // Fallback heuristic when renderer string is masked (e.g. privacy browsers on Windows/Linux)
  if (typeof navigator !== 'undefined') {
    const cores = navigator.hardwareConcurrency || 4;
    const ua = navigator.userAgent || '';
    const isApple = /Mac|iPhone|iPad/i.test(ua);
    if (!isApple && cores <= 6) {
      return 'balanced';
    }
  }
  return 'high';
}

let cachedProfile: GpuProfile | null = null;

export function getGpuProfile(): GpuProfile {
  if (cachedProfile) return cachedProfile;

  const isMobile = detectIsMobileHardware();
  const rendererName = probeWebGLRendererName();
  const tier = classifyGpuTier(rendererName, isMobile);

  cachedProfile =
    tier === 'balanced'
      ? {
          tier: 'balanced',
          isMobile,
          rendererName,
          // Phones have small logical screens (~390x844), so 1.75x DPR stays razor-sharp (~1.0M-1.8M px)
          // while desktop integrated GPUs stay capped at 1.25x (~2.35M px) to avoid 4K MSAA stalls.
          maxDpr: isMobile ? 1.75 : 1.25,
          maxCanvasPixels: isMobile ? 2_100_000 : 2_350_000,
          shadowMode: 'basic',
          shadowMapSize: 512,
          cardSupersample: 1.0,
          cardBackSupersample: 0.75,
          cardNormalScale: 0.75,
          carpetTrimScale: 0.8,
          chipWellScale: 0.5,
          cardAnisotropy: 4,
          defaultAnisotropy: 2,
          dataAnisotropy: 1,
          mapLodBias: isMobile ? -0.25 : -0.15,
          enableCameraParallax: false,
        }
      : {
          tier: 'high',
          isMobile: false,
          rendererName,
          maxDpr: 2.0,
          maxCanvasPixels: 6_000_000,
          shadowMode: 'percentage',
          shadowMapSize: 1024,
          cardSupersample: 1.5,
          cardBackSupersample: 1.0,
          cardNormalScale: 1.0,
          carpetTrimScale: 1.0,
          chipWellScale: 0.75,
          cardAnisotropy: 8,
          defaultAnisotropy: 4,
          dataAnisotropy: 2,
          mapLodBias: -0.4,
          enableCameraParallax: true,
        };

  if (typeof document !== 'undefined') {
    document.documentElement.dataset.gpuTier = cachedProfile.tier;
  }

  return cachedProfile;
}

/**
 * Computes a pixel-budgeted DPR for the current viewport so high-DPI 2.5K/4K
 * integrated-GPU laptops never allocate 8M-16M pixel 4x MSAA framebuffers.
 */
export function computeSafeCanvasDpr(profile: GpuProfile): number {
  if (typeof window === 'undefined') return 1;
  const nativeDpr = Math.max(1, window.devicePixelRatio || 1);
  const w = Math.max(320, window.innerWidth || 1280);
  const h = Math.max(240, window.innerHeight || 720);
  const budgetDpr = Math.sqrt(profile.maxCanvasPixels / (w * h));
  const clamped = Math.min(nativeDpr, profile.maxDpr, budgetDpr);
  return Math.max(1, Math.round(clamped * 20) / 20);
}
