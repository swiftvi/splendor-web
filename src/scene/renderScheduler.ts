import * as THREE from 'three';

type InvalidateFn = (frames?: number) => void;

let rendererRef: THREE.WebGLRenderer | null = null;
let invalidateRef: InvalidateFn | null = null;
let holdUntilMs = 0;

/**
 * Attaches the active Three.js renderer and R3F demand-frameloop invalidator.
 * Configures shadow maps for on-demand updates so static scenes incur ZERO shadow-pass cost.
 */
export function attachSceneRenderer(
  gl: THREE.WebGLRenderer,
  invalidate: InvalidateFn,
): void {
  rendererRef = gl;
  invalidateRef = invalidate;
  gl.shadowMap.autoUpdate = false;
  gl.shadowMap.needsUpdate = true;
}

export function detachSceneRenderer(gl: THREE.WebGLRenderer): void {
  if (rendererRef === gl) {
    rendererRef = null;
    invalidateRef = null;
  }
}

/**
 * Schedules a WebGL frame render under `frameloop="demand"`.
 * Optionally extends a continuous wakeup window (`holdMs`) for multi-frame transitions.
 */
export function requestRenderFrame(holdMs = 0): void {
  if (holdMs > 0) {
    const target = performance.now() + holdMs;
    if (target > holdUntilMs) holdUntilMs = target;
  }
  invalidateRef?.();
}

/**
 * Marks the directional shadow map dirty so Three.js updates shadows on the next rendered frame,
 * and ensures at least one frame is scheduled.
 */
export function markShadowsDirty(holdMs = 0): void {
  if (rendererRef && rendererRef.shadowMap.enabled) {
    rendererRef.shadowMap.needsUpdate = true;
  }
  requestRenderFrame(holdMs);
}

/** Returns true while a timed wakeup window (e.g., initial deal / camera glide) is active */
export function isRenderHoldActive(): boolean {
  return performance.now() < holdUntilMs;
}
