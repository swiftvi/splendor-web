import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { OrbitControls as ThreeOrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CameraPreset, useGameStore } from '../store/useGameStore';
import { useDeviceLayout } from '../utils/device';
import { getGpuProfile } from './gpuProfile';
import { requestRenderFrame } from './renderScheduler';

const DESKTOP_TARGET_CENTER = new THREE.Vector3(0.0, 0.0, 0.11);
const _targetCenter = new THREE.Vector3();
const _desiredPos = new THREE.Vector3();

const PRESET_ANGLES: Record<
  CameraPreset,
  { polarDeg: number; scale: number; parallax: number }
> = {
  top: { polarDeg: 0.8, scale: 1.0, parallax: 0.0 },
  classic: { polarDeg: 32, scale: 0.99, parallax: 1.0 },
  dramatic: { polarDeg: 47, scale: 1.03, parallax: 1.0 },
};

export function CameraRig() {
  const { camera, gl, size, pointer } = useThree();
  const controlsRef = useRef<ThreeOrbitControls | null>(null);
  const cameraPreset = useGameStore((s) => s.cameraPreset);
  const { mode: layoutMode, isMobilePortrait, isMobileLandscape } =
    useDeviceLayout();

  // Once the user manually orbits or zooms, OrbitControls owns the camera persistently
  // until the user explicitly chooses a camera preset or rotates device orientation.
  const hasUserOrbitedRef = useRef(false);
  const needsSnapRef = useRef(true);
  const firstTransitionFrameRef = useRef(true);
  const parallaxOffsetRef = useRef({ x: 0, z: 0 });
  const allowParallax = getGpuProfile().enableCameraParallax;

  useEffect(() => {
    const controls = new ThreeOrbitControls(camera, gl.domElement);
    controls.target.copy(DESKTOP_TARGET_CENTER);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.rotateSpeed = 0.82;
    controls.zoomSpeed = 0.9;
    controls.panSpeed = 0.9;
    controls.enablePan = false;
    controls.screenSpacePanning = false;
    controls.minDistance = 6.2;
    controls.maxDistance = 54;
    controls.minPolarAngle = THREE.MathUtils.degToRad(0.5);
    controls.maxPolarAngle = THREE.MathUtils.degToRad(68);
    controls.minAzimuthAngle = -THREE.MathUtils.degToRad(68);
    controls.maxAzimuthAngle = THREE.MathUtils.degToRad(68);

    const onChange = () => requestRenderFrame();
    const onStart = () => {
      hasUserOrbitedRef.current = true;
      needsSnapRef.current = false;
      requestRenderFrame(300);
    };
    controls.addEventListener('change', onChange);
    controls.addEventListener('start', onStart);
    controls.update();
    controlsRef.current = controls;

    return () => {
      controls.removeEventListener('change', onChange);
      controls.removeEventListener('start', onStart);
      controls.dispose();
      controlsRef.current = null;
    };
  }, [camera, gl]);

  // Configure ergonomic touch & distance bounds cleanly whenever orientation or preset changes
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    controls.maxDistance = isMobilePortrait ? 56 : isMobileLandscape ? 28 : 22;
    controls.minDistance = isMobilePortrait ? 10 : 6.2;
    controls.enablePan = isMobilePortrait;

    if (isMobilePortrait && cameraPreset === 'top') {
      // In portrait top-down view, 1-finger drag pans across cards/chips & 2-finger pinch zooms!
      controls.touches = {
        ONE: THREE.TOUCH.PAN,
        TWO: THREE.TOUCH.DOLLY_ROTATE,
      };
    } else {
      controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
    }
  }, [isMobilePortrait, isMobileLandscape, cameraPreset]);

  // Snap cleanly on preset switch or mobile orientation change
  useEffect(() => {
    hasUserOrbitedRef.current = false;
    needsSnapRef.current = true;
    firstTransitionFrameRef.current = true;
    parallaxOffsetRef.current.x = 0;
    parallaxOffsetRef.current.z = 0;
    requestRenderFrame(700);
  }, [cameraPreset, layoutMode]);

  useEffect(() => {
    if (!hasUserOrbitedRef.current) {
      needsSnapRef.current = true;
      requestRenderFrame(300);
    }
  }, [size.width, size.height]);

  useFrame((_, delta) => {
    if (hasUserOrbitedRef.current) {
      const controls = controlsRef.current;
      if (controls) {
        if (isMobilePortrait) {
          // Keep user pan cleanly bounded within the mahogany tabletop so the board never drifts away
          controls.target.x = THREE.MathUtils.clamp(controls.target.x, -4.4, 4.4);
          controls.target.y = 0;
          controls.target.z = THREE.MathUtils.clamp(controls.target.z, -2.6, 3.2);
        }
        if (controls.update()) {
          requestRenderFrame();
        }
      }
      return;
    }

    // Under frameloop="demand", waking from idle yields a multi-second delta on frame 1;
    // cap the opening transition frame to a single 60Hz tick (16.67ms) so camera glides never jump.
    const dt = firstTransitionFrameRef.current
      ? 1 / 60
      : Math.min(delta, 0.033);
    firstTransitionFrameRef.current = false;

    const persp = camera as THREE.PerspectiveCamera;
    const aspect = Math.max(0.35, size.width / Math.max(1, size.height));
    const fovRad = THREE.MathUtils.degToRad(persp.fov || 38);
    const tanHalfFov = Math.tan(fovRad / 2);

    const { polarDeg, scale, parallax } = PRESET_ANGLES[cameraPreset];
    const polarRad = THREE.MathUtils.degToRad(polarDeg);

    // Responsive HUD-aware framing bounds across Desktop, Mobile Portrait, and Mobile Landscape:
    // - Desktop: exact 1.57:1 table framing leaving symmetric wing space for side merchant seats.
    // - Mobile Portrait: fits complete table width (all 3 decks + 12 cards + 4 nobles + 6 chip stacks)
    //   shifted slightly upward into the open band above the quick-chip bar + bottom player dock.
    // - Mobile Landscape: fits full table height cleanly between slim 40px top bar and 50px bottom dock.
    let desiredHalfHeight = 4.96;
    let desiredHalfWidth = 6.72;
    let targetZ = 0.11;

    if (isMobilePortrait) {
      desiredHalfWidth = 6.62;
      desiredHalfHeight = 5.4;
      // Positive targetZ shifts the rendered board upward toward the visual midpoint
      // between the ~92px top HUD and ~166px bottom dock + quick-chip strip.
      targetZ = size.height < 720 ? 0.95 : 1.18;
    } else if (isMobileLandscape) {
      desiredHalfHeight = 5.62;
      desiredHalfWidth = 6.95;
      targetZ = 0.24;
    }

    _targetCenter.set(0.0, 0.0, targetZ);

    const distForHeight = desiredHalfHeight / tanHalfFov;
    const distForWidth = desiredHalfWidth / (tanHalfFov * aspect);
    const dist = Math.max(distForHeight, distForWidth) * scale;

    // Subtle pointer parallax ONLY on desktop high-tier GPUs when settled
    let targetParallaxX = 0;
    let targetParallaxZ = 0;
    if (
      allowParallax &&
      !isMobilePortrait &&
      !isMobileLandscape &&
      parallax > 0 &&
      !needsSnapRef.current &&
      Math.abs(pointer.y) < 0.78
    ) {
      const yFade = 1 - THREE.MathUtils.smoothstep(Math.abs(pointer.y), 0.54, 0.78);
      const xFade = 1 - THREE.MathUtils.smoothstep(Math.abs(pointer.x), 0.8, 0.98);
      const weight = parallax * yFade * xFade;
      targetParallaxX = pointer.x * 0.38 * weight;
      targetParallaxZ = -pointer.y * 0.22 * weight;
    }

    const parallaxSpeed = parallax > 0 ? 5.5 : 10.0;
    parallaxOffsetRef.current.x = THREE.MathUtils.damp(
      parallaxOffsetRef.current.x,
      targetParallaxX,
      parallaxSpeed,
      dt,
    );
    parallaxOffsetRef.current.z = THREE.MathUtils.damp(
      parallaxOffsetRef.current.z,
      targetParallaxZ,
      parallaxSpeed,
      dt,
    );

    _desiredPos.set(
      _targetCenter.x + parallaxOffsetRef.current.x,
      _targetCenter.y + Math.cos(polarRad) * dist,
      _targetCenter.z + Math.sin(polarRad) * dist + parallaxOffsetRef.current.z,
    );

    // Snap immediately on very first mobile portrait mount so board never flies in from dist=14.4
    const snapImmediate =
      isMobilePortrait &&
      Math.abs(camera.position.y - _desiredPos.y) > 12 &&
      needsSnapRef.current;

    const speed = needsSnapRef.current ? 7.8 : 5.0;
    const prevX = camera.position.x;
    const prevY = camera.position.y;
    const prevZ = camera.position.z;

    if (snapImmediate) {
      camera.position.copy(_desiredPos);
      if (controlsRef.current) {
        controlsRef.current.target.copy(_targetCenter);
        controlsRef.current.update();
      } else {
        camera.lookAt(_targetCenter);
      }
      needsSnapRef.current = false;
      requestRenderFrame();
      return;
    }

    camera.position.x = THREE.MathUtils.damp(
      camera.position.x,
      _desiredPos.x,
      speed,
      dt,
    );
    camera.position.y = THREE.MathUtils.damp(
      camera.position.y,
      _desiredPos.y,
      speed,
      dt,
    );
    camera.position.z = THREE.MathUtils.damp(
      camera.position.z,
      _desiredPos.z,
      speed,
      dt,
    );

    let moved =
      Math.abs(camera.position.x - prevX) +
        Math.abs(camera.position.y - prevY) +
        Math.abs(camera.position.z - prevZ) >
      0.0004;

    if (controlsRef.current) {
      const tx0 = controlsRef.current.target.x;
      const ty0 = controlsRef.current.target.y;
      const tz0 = controlsRef.current.target.z;
      controlsRef.current.target.x = THREE.MathUtils.damp(
        controlsRef.current.target.x,
        _targetCenter.x,
        7.8,
        dt,
      );
      controlsRef.current.target.y = THREE.MathUtils.damp(
        controlsRef.current.target.y,
        _targetCenter.y,
        7.8,
        dt,
      );
      controlsRef.current.target.z = THREE.MathUtils.damp(
        controlsRef.current.target.z,
        _targetCenter.z,
        7.8,
        dt,
      );
      if (
        Math.abs(controlsRef.current.target.x - tx0) +
          Math.abs(controlsRef.current.target.y - ty0) +
          Math.abs(controlsRef.current.target.z - tz0) >
        0.0004
      ) {
        moved = true;
      }
      controlsRef.current.update();
    } else {
      camera.lookAt(_targetCenter);
    }

    if (camera.position.distanceTo(_desiredPos) < 0.015) {
      needsSnapRef.current = false;
    }

    if (moved || needsSnapRef.current) {
      requestRenderFrame();
    }
  });

  return null;
}
