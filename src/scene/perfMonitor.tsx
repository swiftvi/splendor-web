import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

export interface SplendorPerfSample {
  elapsedSec: number;
  rafCount: number;
  renderedFrames: number;
  rafFps: number;
  rendersPerSec: number;
  frameMsAvg: number;
  frameMsP95: number;
  frameMsMax: number;
  renderCpuMsAvg: number;
  renderCpuMsP95: number;
  renderCpuMsMax: number;
  passesPerRenderAvg: number;
  drawCallsPerRenderAvg: number;
  trianglesPerRenderAvg: number;
  drawCallsPerSec: number;
  trianglesPerSec: number;
  passesPerSec: number;
  shadowMapUpdatesPerSec: number;
  memory: {
    geometries: number;
    textures: number;
    programs: number;
  };
  pixelRatio: number;
  canvasPixels: number;
  usedJsHeapMB: number | null;
}

interface InternalPerfState {
  gl: THREE.WebGLRenderer | null;
  firstFrameMs: number | null;
  recording: boolean;
  startTs: number;
  lastRafTs: number;
  rafId: number | null;
  rafCount: number;
  frameIntervals: number[];
  frameRenderCpuMs: number[];
  framePasses: number[];
  frameDrawCalls: number[];
  frameTriangles: number[];
  curPasses: number;
  curDrawCalls: number;
  curTriangles: number;
  curRenderCpuMs: number;
  curHadRender: boolean;
  shadowMapUpdates: number;
}

const perfState: InternalPerfState = {
  gl: null,
  firstFrameMs: null,
  recording: false,
  startTs: 0,
  lastRafTs: 0,
  rafId: null,
  rafCount: 0,
  frameIntervals: [],
  frameRenderCpuMs: [],
  framePasses: [],
  frameDrawCalls: [],
  frameTriangles: [],
  curPasses: 0,
  curDrawCalls: 0,
  curTriangles: 0,
  curRenderCpuMs: 0,
  curHadRender: false,
  shadowMapUpdates: 0,
};

export function isPerfModeEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('perf') === '1';
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

function avg(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function flushFrameCounters() {
  if (perfState.curHadRender) {
    perfState.frameRenderCpuMs.push(perfState.curRenderCpuMs);
    perfState.framePasses.push(perfState.curPasses);
    perfState.frameDrawCalls.push(perfState.curDrawCalls);
    perfState.frameTriangles.push(perfState.curTriangles);
  }
  perfState.curPasses = 0;
  perfState.curDrawCalls = 0;
  perfState.curTriangles = 0;
  perfState.curRenderCpuMs = 0;
  perfState.curHadRender = false;
}

export function startPerfRecording() {
  if (perfState.rafId !== null) cancelAnimationFrame(perfState.rafId);
  perfState.recording = true;
  perfState.startTs = performance.now();
  perfState.lastRafTs = perfState.startTs;
  perfState.rafCount = 0;
  perfState.frameIntervals = [];
  perfState.frameRenderCpuMs = [];
  perfState.framePasses = [];
  perfState.frameDrawCalls = [];
  perfState.frameTriangles = [];
  perfState.curPasses = 0;
  perfState.curDrawCalls = 0;
  perfState.curTriangles = 0;
  perfState.curRenderCpuMs = 0;
  perfState.curHadRender = false;
  perfState.shadowMapUpdates = 0;

  const tick = (now: number) => {
    if (!perfState.recording) return;
    const dt = now - perfState.lastRafTs;
    perfState.lastRafTs = now;
    if (perfState.rafCount > 0) {
      perfState.frameIntervals.push(dt);
    }
    perfState.rafCount++;
    flushFrameCounters();
    perfState.rafId = requestAnimationFrame(tick);
  };
  perfState.rafId = requestAnimationFrame(tick);
}

export function stopPerfRecording(): SplendorPerfSample {
  perfState.recording = false;
  if (perfState.rafId !== null) {
    cancelAnimationFrame(perfState.rafId);
    perfState.rafId = null;
  }
  flushFrameCounters();

  const elapsedSec = Math.max(0.001, (performance.now() - perfState.startTs) / 1000);
  const renderedFrames = perfState.framePasses.length;
  const totalDrawCalls = perfState.frameDrawCalls.reduce((a, b) => a + b, 0);
  const totalTriangles = perfState.frameTriangles.reduce((a, b) => a + b, 0);
  const totalPasses = perfState.framePasses.reduce((a, b) => a + b, 0);

  const gl = perfState.gl;
  const canvas = gl?.domElement;
  const mem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;

  return {
    elapsedSec: round2(elapsedSec),
    rafCount: perfState.rafCount,
    renderedFrames,
    rafFps: round2(perfState.rafCount / elapsedSec),
    rendersPerSec: round2(renderedFrames / elapsedSec),
    frameMsAvg: round2(avg(perfState.frameIntervals)),
    frameMsP95: round2(percentile(perfState.frameIntervals, 0.95)),
    frameMsMax: round2(
      perfState.frameIntervals.length ? Math.max(...perfState.frameIntervals) : 0,
    ),
    renderCpuMsAvg: round2(avg(perfState.frameRenderCpuMs)),
    renderCpuMsP95: round2(percentile(perfState.frameRenderCpuMs, 0.95)),
    renderCpuMsMax: round2(
      perfState.frameRenderCpuMs.length ? Math.max(...perfState.frameRenderCpuMs) : 0,
    ),
    passesPerRenderAvg: round2(avg(perfState.framePasses)),
    drawCallsPerRenderAvg: round2(avg(perfState.frameDrawCalls)),
    trianglesPerRenderAvg: Math.round(avg(perfState.frameTriangles)),
    drawCallsPerSec: Math.round(totalDrawCalls / elapsedSec),
    trianglesPerSec: Math.round(totalTriangles / elapsedSec),
    passesPerSec: round2(totalPasses / elapsedSec),
    shadowMapUpdatesPerSec: round2(perfState.shadowMapUpdates / elapsedSec),
    memory: {
      geometries: gl?.info.memory.geometries ?? 0,
      textures: gl?.info.memory.textures ?? 0,
      programs: gl?.info.programs?.length ?? 0,
    },
    pixelRatio: round2(gl?.getPixelRatio() ?? 1),
    canvasPixels: canvas ? canvas.width * canvas.height : 0,
    usedJsHeapMB:
      typeof mem?.usedJSHeapSize === 'number'
        ? round2(mem.usedJSHeapSize / (1024 * 1024))
        : null,
  };
}

export function getPerfSnapshot() {
  const gl = perfState.gl;
  return {
    firstFrameMs: perfState.firstFrameMs,
    memory: {
      geometries: gl?.info.memory.geometries ?? 0,
      textures: gl?.info.memory.textures ?? 0,
      programs: gl?.info.programs?.length ?? 0,
    },
    pixelRatio: round2(gl?.getPixelRatio() ?? 1),
    canvasWidth: gl?.domElement.width ?? 0,
    canvasHeight: gl?.domElement.height ?? 0,
    shadowAutoUpdate: gl?.shadowMap.autoUpdate ?? false,
  };
}

export function PerfTelemetryBridge() {
  const { gl } = useThree();

  useEffect(() => {
    if (!isPerfModeEnabled()) return;
    perfState.gl = gl;

    const origRender = gl.render.bind(gl);
    const wrappedRender = (scene: THREE.Object3D, camera: THREE.Camera) => {
      const willUpdateShadow =
        gl.shadowMap.enabled && (gl.shadowMap.autoUpdate || gl.shadowMap.needsUpdate);
      const t0 = performance.now();
      origRender(scene, camera);
      const elapsed = performance.now() - t0;

      if (perfState.firstFrameMs === null) {
        perfState.firstFrameMs = round2(performance.now());
      }
      if (perfState.recording) {
        perfState.curHadRender = true;
        perfState.curPasses += 1;
        perfState.curDrawCalls += gl.info.render.calls;
        perfState.curTriangles += gl.info.render.triangles;
        perfState.curRenderCpuMs += elapsed;
        if (willUpdateShadow && gl.getRenderTarget() === null) {
          perfState.shadowMapUpdates += 1;
        }
      }
    };

    gl.render = wrappedRender as typeof gl.render;

    return () => {
      gl.render = origRender;
      if (perfState.rafId !== null) {
        cancelAnimationFrame(perfState.rafId);
        perfState.rafId = null;
      }
      perfState.recording = false;
    };
  }, [gl]);

  return null;
}

/**
 * Zero-overhead benchmark harness mounted ONLY when `?perf=1` is present in the URL.
 * Auto-captures a 3.0s settled-idle baseline after initial deal settles, and exposes
 * start/stop buttons for scripted active-interaction stress tests.
 */
export function PerfDomHarness() {
  const enabled = isPerfModeEnabled();
  const [idleJson, setIdleJson] = useState<string>('PENDING');
  const [activeJson, setActiveJson] = useState<string>('PENDING');
  const [recordingActive, setRecordingActive] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let stopTimer: number | null = null;
    let pollTimer: number | null = null;

    // Wait until initial frame has painted + 2.2s for initial deal cascade & baked ContactShadows to settle
    const checkReady = () => {
      if (perfState.firstFrameMs !== null) {
        pollTimer = window.setTimeout(() => {
          startPerfRecording();
          stopTimer = window.setTimeout(() => {
            const idle = stopPerfRecording();
            setIdleJson(
              JSON.stringify({
                snapshot: getPerfSnapshot(),
                idle,
              }),
            );
          }, 3000);
        }, 2200);
      } else {
        pollTimer = window.setTimeout(checkReady, 150);
      }
    };
    checkReady();

    return () => {
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (stopTimer !== null) window.clearTimeout(stopTimer);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div
      data-testid="perf-harness"
      className="fixed bottom-1 left-1 z-[9999] flex flex-col gap-1 max-w-[420px] bg-black/90 text-[9px] font-mono text-amber-200 px-2 py-1.5 rounded border border-amber-400/40"
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          data-testid="perf-start-active"
          onClick={() => {
            setRecordingActive(true);
            startPerfRecording();
          }}
          className="px-1.5 py-0.5 bg-emerald-700 text-white rounded cursor-pointer"
        >
          StartActive
        </button>
        <button
          type="button"
          data-testid="perf-stop-active"
          onClick={() => {
            const active = stopPerfRecording();
            setRecordingActive(false);
            setActiveJson(
              JSON.stringify({
                snapshot: getPerfSnapshot(),
                active,
              }),
            );
          }}
          className="px-1.5 py-0.5 bg-rose-700 text-white rounded cursor-pointer"
        >
          StopActive
        </button>
        <span data-testid="perf-state">{recordingActive ? 'REC' : 'IDLE'}</span>
      </div>
      <div data-testid="perf-idle" className="break-all leading-tight text-emerald-300">
        {idleJson}
      </div>
      <div data-testid="perf-active" className="break-all leading-tight text-sky-300">
        {activeJson}
      </div>
    </div>
  );
}
