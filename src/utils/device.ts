import { useSyncExternalStore } from 'react';

export type DeviceLayoutMode = 'desktop' | 'mobile-portrait' | 'mobile-landscape';

export interface DeviceLayoutInfo {
  mode: DeviceLayoutMode;
  isMobile: boolean;
  isMobilePortrait: boolean;
  isMobileLandscape: boolean;
  isTouch: boolean;
  width: number;
  height: number;
}

const MOBILE_UA_RE =
  /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

export function detectIsTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'ontouchstart' in window ||
    (navigator.maxTouchPoints ?? 0) > 0 ||
    window.matchMedia?.('(pointer: coarse)').matches === true
  );
}

export function detectIsMobileUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  return MOBILE_UA_RE.test(navigator.userAgent || '');
}

function computeSnapshot(): DeviceLayoutInfo {
  if (typeof window === 'undefined') {
    return {
      mode: 'desktop',
      isMobile: false,
      isMobilePortrait: false,
      isMobileLandscape: false,
      isTouch: false,
      width: 1440,
      height: 900,
    };
  }

  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const isTouch = detectIsTouchDevice();
  const isMobileUa = detectIsMobileUserAgent();

  // Classify mobile portrait vs mobile landscape cleanly across real phones,
  // foldables, and narrow mobile browser viewports while keeping desktop >= 900x520 untouched.
  const isPortrait = height >= width;
  const isMobilePortrait = width < 768 && isPortrait;
  const isMobileLandscape =
    !isPortrait && (height < 520 || (isMobileUa && height < 600 && width < 1024));
  const mode: DeviceLayoutMode = isMobilePortrait
    ? 'mobile-portrait'
    : isMobileLandscape
      ? 'mobile-landscape'
      : 'desktop';
  const isMobile = mode !== 'desktop';

  if (typeof document !== 'undefined') {
    document.documentElement.dataset.device = mode;
    document.documentElement.dataset.mobile = isMobile ? 'true' : 'false';
  }

  return {
    mode,
    isMobile,
    isMobilePortrait,
    isMobileLandscape,
    isTouch,
    width,
    height,
  };
}

let currentSnapshot: DeviceLayoutInfo = computeSnapshot();
const listeners = new Set<() => void>();
let listening = false;

function handleViewportChange() {
  const next = computeSnapshot();
  if (
    next.mode !== currentSnapshot.mode ||
    next.width !== currentSnapshot.width ||
    next.height !== currentSnapshot.height ||
    next.isTouch !== currentSnapshot.isTouch
  ) {
    currentSnapshot = next;
    for (const cb of listeners) cb();
  }
}

function ensureListening() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('resize', handleViewportChange, { passive: true });
  window.addEventListener('orientationchange', handleViewportChange, { passive: true });
  window.visualViewport?.addEventListener('resize', handleViewportChange, {
    passive: true,
  });
}

function subscribe(cb: () => void): () => void {
  ensureListening();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getDeviceLayout(): DeviceLayoutInfo {
  return currentSnapshot;
}

export function useDeviceLayout(): DeviceLayoutInfo {
  return useSyncExternalStore(subscribe, getDeviceLayout, getDeviceLayout);
}
