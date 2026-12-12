import { useEffect, useMemo, useRef, useState } from 'react';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { soundEngine } from '../audio/soundEngine';
import { NobleTile } from '../game-core';
import { selectCanLocalHumanAct, useGameStore } from '../store/useGameStore';
import { NOBLE_SIZE, NOBLE_THICKNESS, getNobleWorldPos } from './layout';
import {
  applyCrispMapLodBias,
  getCardAuraTexture,
  getNoblePbrMapsV2,
  getNobleTextureV2,
  sharedRoundedNobleGeo,
} from './textures/cardArtTextures';
import { getSoftRectShadowTexture } from './textures/shadowTextures';
import { requestRenderFrame } from './renderScheduler';

const nobleSideMat = new THREE.MeshStandardMaterial({
  color: '#d4a948',
  roughness: 0.26,
  metalness: 0.88,
  envMapIntensity: 1.15,
});

const sharedNobleTightShadowGeo = new THREE.PlaneGeometry(
  NOBLE_SIZE / 0.68,
  NOBLE_SIZE / 0.68,
);
const sharedNobleLiftShadowGeo = new THREE.PlaneGeometry(
  NOBLE_SIZE / 0.46,
  NOBLE_SIZE / 0.46,
);
const sharedNobleAuraGeo = new THREE.PlaneGeometry(
  NOBLE_SIZE + 0.46,
  NOBLE_SIZE + 0.46,
);

interface NobleTileMeshProps {
  noble: NobleTile;
  index: number;
  total: number;
}

export function NobleTileMesh({ noble, index, total }: NobleTileMeshProps) {
  const ref = useRef<THREE.Mesh>(null);
  const auraMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const contactShadowRef = useRef<THREE.Mesh>(null);
  const contactShadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const liftShadowRef = useRef<THREE.Mesh>(null);
  const liftShadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const [hovered, setHovered] = useState(false);
  const hoveredRef = useRef(false);
  const tiltRef = useRef({ x: 0, z: 0 });

  const phase = useGameStore((s) => s.game.phase);
  const eligibleNobleIds = useGameStore((s) => s.game.eligibleNobleIds);
  const canLocalAct = useGameStore(selectCanLocalHumanAct);
  const chooseNoble = useGameStore((s) => s.chooseNoble);
  const inspected = useGameStore((s) => s.inspected);
  const inspectTarget = useGameStore((s) => s.inspectTarget);

  const isEligibleChoice =
    canLocalAct && phase === 'CHOOSE_NOBLE' && eligibleNobleIds.includes(noble.id);
  const isInspected =
    inspected?.kind === 'noble' && inspected.noble.id === noble.id;

  const pos = getNobleWorldPos(index, total);
  const auraTex = useMemo(() => getCardAuraTexture('noble'), []);
  const tightShadowTex = useMemo(() => getSoftRectShadowTexture('tight'), []);
  const liftedShadowTex = useMemo(() => getSoftRectShadowTexture('lifted'), []);

  // 2-group rounded slab material array: [faceMat (+Y), nobleSideMat (bevel/sides)]
  const materials = useMemo(() => {
    const tex = getNobleTextureV2(noble);
    const pbr = getNoblePbrMapsV2();
    const faceMat = applyCrispMapLodBias(
      new THREE.MeshStandardMaterial({
        map: tex,
        roughnessMap: pbr.roughnessMap,
        metalnessMap: pbr.metalnessMap,
        bumpMap: pbr.bumpMap,
        bumpScale: 0.0028,
        roughness: 1.0,
        metalness: 1.0,
        envMapIntensity: 0.34,
      }),
    );
    return [faceMat, nobleSideMat];
  }, [noble]);

  useEffect(() => {
    const faceMat = materials[0];
    return () => {
      faceMat.dispose();
    };
  }, [materials]);

  useEffect(() => {
    return () => {
      if (hoveredRef.current) {
        document.body.style.cursor = 'auto';
      }
    };
  }, []);

  useFrame((_, delta) => {
    const mesh = ref.current;
    if (!mesh) return;
    const dt = Math.min(delta, 0.05);

    // During a noble's departure charge + initial lift-off, keep remaining nobles anchored
    // in their pre-departure slots so the top row never snaps sideways on frame 0.
    let targetPos = pos;
    let holdingDepartureSlot = false;
    const storeState = useGameStore.getState();
    const activeNobleEffects = storeState.nobleVisitEffects;
    if (activeNobleEffects.length > 0) {
      const latest = activeNobleEffects[activeNobleEffects.length - 1];
      const vfxElapsedMs = latest.pendingReveal
        ? 0
        : (performance.now() - latest.createdAt) *
          Math.max(0.05, storeState.vfxTimeScale);
      if (latest.pendingReveal || vfxElapsedMs < latest.startDelayMs + 560) {
        const prevIdx = latest.prevNobleIds.indexOf(noble.id);
        if (prevIdx >= 0 && latest.prevNobleIds.length > 0) {
          targetPos = getNobleWorldPos(prevIdx, latest.prevNobleIds.length);
          holdingDepartureSlot = true;
        }
      }
    }

    const baseLift = isEligibleChoice
      ? 0.26
      : isInspected
        ? 0.34
        : hovered
          ? 0.14
          : 0;

    const targetTiltX = isInspected
      ? 0.2 + (hovered ? tiltRef.current.z * 0.07 : 0)
      : hovered
        ? tiltRef.current.z * 0.12 + 0.065
        : isEligibleChoice
          ? 0.17
          : 0;
    const targetTiltZ = isInspected
      ? hovered
        ? -tiltRef.current.x * 0.07
        : 0
      : hovered
        ? -tiltRef.current.x * 0.11
        : 0;

    const prevPx = mesh.position.x;
    const prevPy = mesh.position.y;
    const prevPz = mesh.position.z;
    const prevRx = mesh.rotation.x;
    const prevRz = mesh.rotation.z;
    const prevS = mesh.scale.x;

    mesh.rotation.x = THREE.MathUtils.damp(mesh.rotation.x, targetTiltX, 10, dt);
    mesh.rotation.z = THREE.MathUtils.damp(mesh.rotation.z, targetTiltZ, 10, dt);

    const targetScale = isInspected
      ? 1.08
      : isEligibleChoice
        ? 1.065
        : hovered
          ? 1.04
          : 1.0;
    const ns = THREE.MathUtils.damp(mesh.scale.x, targetScale, 10, dt);
    mesh.scale.set(ns, 1, ns);

    const maxSinX = Math.max(
      Math.abs(Math.sin(mesh.rotation.x)),
      Math.abs(Math.sin(targetTiltX)),
    );
    const maxSinZ = Math.max(
      Math.abs(Math.sin(mesh.rotation.z)),
      Math.abs(Math.sin(targetTiltZ)),
    );
    const cornerDrop =
      Math.max(ns, targetScale) * (NOBLE_SIZE * 0.5 * (maxSinX + maxSinZ)) +
      NOBLE_THICKNESS * 0.5;
    const minSafeY =
      isEligibleChoice || isInspected || hovered ? cornerDrop + 0.052 : targetPos[1];
    const desiredY = Math.max(targetPos[1] + baseLift, minSafeY);

    mesh.position.x = THREE.MathUtils.damp(mesh.position.x, targetPos[0], 8.5, dt);
    mesh.position.y = THREE.MathUtils.damp(mesh.position.y, desiredY, 12, dt);
    mesh.position.z = THREE.MathUtils.damp(mesh.position.z, targetPos[2], 8.5, dt);

    const transformMoved =
      Math.abs(mesh.position.x - prevPx) +
        Math.abs(mesh.position.y - prevPy) +
        Math.abs(mesh.position.z - prevPz) +
        Math.abs(mesh.rotation.x - prevRx) +
        Math.abs(mesh.rotation.z - prevRz) +
        Math.abs(mesh.scale.x - prevS) >
      0.0005;

    if (!transformMoved) {
      mesh.position.set(targetPos[0], desiredY, targetPos[2]);
      mesh.rotation.set(targetTiltX, 0, targetTiltZ);
      mesh.scale.set(targetScale, 1, targetScale);
    }

    const liveLift = Math.max(0, mesh.position.y - targetPos[1]);
    const liftT = THREE.MathUtils.clamp(liveLift / 0.36, 0, 1);

    if (contactShadowRef.current && contactShadowMatRef.current) {
      contactShadowRef.current.position.set(
        mesh.position.x + liveLift * 0.05,
        0.014,
        mesh.position.z + liveLift * 0.06,
      );
      contactShadowMatRef.current.opacity = THREE.MathUtils.lerp(
        0.44,
        0.05,
        Math.min(1, liftT * 1.4),
      );
    }
    if (liftShadowRef.current && liftShadowMatRef.current) {
      liftShadowRef.current.visible = liftT > 0.01;
      liftShadowRef.current.position.set(
        mesh.position.x + liveLift * 0.28,
        0.0138,
        mesh.position.z + liveLift * 0.34,
      );
      const lScale = 0.98 + liftT * 0.22;
      liftShadowRef.current.scale.set(lScale, lScale, 1);
      liftShadowMatRef.current.opacity = liftT * 0.6;
    }

    if (transformMoved || holdingDepartureSlot) {
      requestRenderFrame();
    }

    if (auraMatRef.current) {
      const targetOp = isEligibleChoice ? 0.78 : isInspected ? 0.66 : 0;
      const nextOp = THREE.MathUtils.damp(auraMatRef.current.opacity, targetOp, 10, dt);
      if (Math.abs(nextOp - targetOp) <= 0.004) {
        if (auraMatRef.current.opacity !== targetOp) {
          auraMatRef.current.opacity = targetOp;
          requestRenderFrame();
        }
      } else {
        auraMatRef.current.opacity = nextOp;
        requestRenderFrame();
      }
    }
  });

  const updatePointerTilt = (e: ThreeEvent<PointerEvent>) => {
    const localX = THREE.MathUtils.clamp(
      (e.point.x - pos[0]) / (NOBLE_SIZE * 0.5),
      -1,
      1,
    );
    const localZ = THREE.MathUtils.clamp(
      (e.point.z - pos[2]) / (NOBLE_SIZE * 0.5),
      -1,
      1,
    );
    tiltRef.current.x = localX;
    tiltRef.current.z = localZ;
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (isEligibleChoice) {
      chooseNoble(noble.id);
    } else {
      inspectTarget(isInspected ? null : { kind: 'noble', noble });
    }
  };

  return (
    <group>
      {/* 2-layer height-reactive soft gallery penumbra shadow */}
      <mesh
        ref={contactShadowRef}
        geometry={sharedNobleTightShadowGeo}
        position={[pos[0], 0.014, pos[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={1}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={contactShadowMatRef}
          map={tightShadowTex}
          transparent
          opacity={0.44}
          depthWrite={false}
        />
      </mesh>
      <mesh
        ref={liftShadowRef}
        visible={false}
        geometry={sharedNobleLiftShadowGeo}
        position={[pos[0], 0.0138, pos[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={1}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={liftShadowMatRef}
          map={liftedShadowTex}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>

      {(isEligibleChoice || isInspected) && (
        <mesh
          geometry={sharedNobleAuraGeo}
          position={[pos[0], 0.0155, pos[2]]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={2}
          raycast={() => null}
        >
          <meshBasicMaterial
            ref={auraMatRef}
            map={auraTex}
            color="#f6cc68"
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      )}
      <mesh
        ref={ref}
        geometry={sharedRoundedNobleGeo}
        material={materials}
        position={pos}
        onClick={handleClick}
        onPointerOver={(e) => {
          e.stopPropagation();
          if (!hoveredRef.current) {
            hoveredRef.current = true;
            setHovered(true);
            soundEngine.playNobleHover();
          }
          updatePointerTilt(e);
          document.body.style.cursor = 'pointer';
          requestRenderFrame();
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          updatePointerTilt(e);
          requestRenderFrame();
        }}
        onPointerOut={() => {
          if (hoveredRef.current) {
            hoveredRef.current = false;
            setHovered(false);
          }
          tiltRef.current.x = 0;
          tiltRef.current.z = 0;
          document.body.style.cursor = 'auto';
          requestRenderFrame();
        }}
      />
    </group>
  );
}
