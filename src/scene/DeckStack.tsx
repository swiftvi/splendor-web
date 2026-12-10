import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { soundEngine } from '../audio/soundEngine';
import { CardTier } from '../game-core';
import { useGameStore } from '../store/useGameStore';
import { CARD_HEIGHT, CARD_WIDTH, getDeckWorldPos } from './layout';
import {
  DECK_CARD_PITCH,
  DECK_TOP_CARD_THICKNESS,
  getDeckStackHeight,
  getDeckTrayTexture,
  getSharedCardBackMaterial,
  sharedRoundedDeckSliceGeo,
  sharedRoundedDeckTopCardGeo,
  sharedRoundedDeckTrayGeo,
} from './textures/cardArtTextures';
import { getCountBadgeTexture } from './textures/textureFactory';
import { getSoftRectShadowTexture } from './textures/shadowTextures';
import { requestRenderFrame } from './renderScheduler';

const MAX_STRATA_INSTANCES = 44;
const sharedDeckShadowPlaneGeo = new THREE.PlaneGeometry(1, 1);
const sharedDeckBadgePlaneGeo = new THREE.PlaneGeometry(0.36, 0.36);

/** Deterministic pseudo-random in [-1, 1] seeded by (tier, sliceIndex, channel) */
function seededSigned(tier: number, index: number, channel: number): number {
  let h =
    (tier * 374761393 + index * 668265263 + channel * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

const SLICE_EDGE_PALETTE = [
  new THREE.Color('#f7edd6'), // warm antique ivory cardstock
  new THREE.Color('#e2c892'), // soft brushed champagne gilt
  new THREE.Color('#d2c09a'), // toasted linen parchment
  new THREE.Color('#efe0be'), // cream deckle paper
  new THREE.Color('#c8ae7c'), // aged brass-tinted edge
];

interface DeckStackProps {
  tier: CardTier;
  count: number;
}

export function DeckStack({ tier, count }: DeckStackProps) {
  const [hovered, setHovered] = useState(false);
  const hoveredRef = useRef(false);
  const lastHoverSfxRef = useRef(0);
  const topCardGroupRef = useRef<THREE.Group>(null);
  const strataMeshRef = useRef<THREE.InstancedMesh>(null);
  const inspectTarget = useGameStore((s) => s.inspectTarget);

  const pos = getDeckWorldPos(tier);
  const lowerCount = Math.max(0, Math.min(MAX_STRATA_INSTANCES, count - 1));
  const stackHeight = getDeckStackHeight(count);

  // Exact rest center-Y of the topmost card sitting right above the lower strata
  const restTopCardY =
    count <= 0
      ? 0
      : lowerCount * DECK_CARD_PITCH + DECK_TOP_CARD_THICKNESS * 0.5;

  // Keep an initial ref so first mount starts immediately at the exact stack height
  const initializedYRef = useRef(false);

  const badgeTex = useMemo(
    () => getCountBadgeTexture(String(count), count > 0 ? 'deck' : 'empty'),
    [count],
  );
  const trayTex = useMemo(() => getDeckTrayTexture(), []);
  const deckShadowTex = useMemo(() => getSoftRectShadowTexture('lifted'), []);

  // 2-group materials for the topmost card-back slab: [backFace(+Y), beveledEdge]
  const topCardMaterials = useMemo(() => {
    const backFaceMat = getSharedCardBackMaterial(tier);
    const edgeMat = new THREE.MeshStandardMaterial({
      color: tier === 3 ? '#d8b45c' : tier === 2 ? '#cfa95e' : '#c9ba9b',
      roughness: 0.28,
      metalness: 0.8,
      envMapIntensity: 1.1,
    });
    return [backFaceMat, edgeMat];
  }, [tier]);

  // 2-group materials for the lower physical card slices: [cap(+Y), beveledEdge]
  const sliceMaterials = useMemo(() => {
    const capColor =
      tier === 3 ? '#1e1242' : tier === 2 ? '#4a2808' : '#0d3b2b';
    const sliceCapMat = new THREE.MeshStandardMaterial({
      color: capColor,
      roughness: 0.82,
      metalness: 0.08,
    });
    const sliceEdgeMat = new THREE.MeshStandardMaterial({
      color: '#e5d6b6',
      roughness: 0.42,
      metalness: 0.45,
      envMapIntensity: 0.9,
    });
    return [sliceCapMat, sliceEdgeMat];
  }, [tier]);

  useEffect(() => {
    return () => {
      topCardMaterials[1].dispose();
    };
  }, [topCardMaterials]);

  useEffect(() => {
    return () => {
      sliceMaterials[0].dispose();
      sliceMaterials[1].dispose();
    };
  }, [sliceMaterials]);

  // Reset top-card initialization whenever deck empties so a fresh game snaps immediately to full stack height
  useEffect(() => {
    if (count <= 0) {
      initializedYRef.current = false;
      hoveredRef.current = false;
      setHovered(false);
    }
  }, [count]);

  // Clean up cursor if hovered while component unmounts
  useEffect(() => {
    return () => {
      if (hoveredRef.current) {
        document.body.style.cursor = 'auto';
      }
    };
  }, []);

  // Populate deterministic hand-stacked strata transforms & subtle edge-color variations
  useLayoutEffect(() => {
    const mesh = strataMeshRef.current;
    if (!mesh) return;

    mesh.count = lowerCount;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < lowerCount; i++) {
      const jitterX = seededSigned(tier, i, 1) * 0.011;
      const jitterZ = seededSigned(tier, i, 2) * 0.011;
      const yaw = seededSigned(tier, i, 3) * 0.015;
      const y = i * DECK_CARD_PITCH + 0.0068;

      dummy.position.set(jitterX, y, jitterZ);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Alternating warm ivory-parchment / antique-gold edge tones so layers read vividly
      const baseSwatch =
        SLICE_EDGE_PALETTE[(i + tier * 2) % SLICE_EDGE_PALETTE.length];
      const shadeJitter = 0.93 + (seededSigned(tier, i, 4) * 0.5 + 0.5) * 0.1;
      color.copy(baseSwatch).multiplyScalar(shadeJitter);
      mesh.setColorAt(i, color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  }, [tier, lowerCount]);

  // Smoothly damp ONLY the topmost card on hover & when cards are drawn from the deck
  useFrame((_, delta) => {
    const topGroup = topCardGroupRef.current;
    if (!topGroup || count <= 0) return;

    const dt = Math.min(delta, 0.05);

    if (!initializedYRef.current) {
      topGroup.position.set(0, restTopCardY, 0);
      initializedYRef.current = true;
    }

    const isHoverActive = hovered && count > 0;
    const targetTiltX = isHoverActive ? 0.075 : 0;
    const targetTiltZ = isHoverActive ? -0.05 : 0;
    const targetYaw = isHoverActive ? 0.032 : 0;
    const targetShiftX = isHoverActive ? 0.042 : 0;

    // Guarantee tilted top-card corners never intersect the slice immediately below
    const tiltClearance = isHoverActive
      ? CARD_HEIGHT * 0.5 * Math.sin(Math.abs(targetTiltX)) +
        CARD_WIDTH * 0.5 * Math.sin(Math.abs(targetTiltZ)) +
        0.036
      : 0;
    const targetY = restTopCardY + tiltClearance;

    const prevPx = topGroup.position.x;
    const prevPy = topGroup.position.y;
    const prevRx = topGroup.rotation.x;
    const prevRy = topGroup.rotation.y;
    const prevRz = topGroup.rotation.z;

    topGroup.position.x = THREE.MathUtils.damp(
      topGroup.position.x,
      targetShiftX,
      12,
      dt,
    );
    topGroup.position.y = THREE.MathUtils.damp(
      topGroup.position.y,
      targetY,
      12,
      dt,
    );
    topGroup.rotation.x = THREE.MathUtils.damp(
      topGroup.rotation.x,
      targetTiltX,
      12,
      dt,
    );
    topGroup.rotation.y = THREE.MathUtils.damp(
      topGroup.rotation.y,
      targetYaw,
      12,
      dt,
    );
    topGroup.rotation.z = THREE.MathUtils.damp(
      topGroup.rotation.z,
      targetTiltZ,
      12,
      dt,
    );

    if (
      Math.abs(topGroup.position.x - prevPx) +
        Math.abs(topGroup.position.y - prevPy) +
        Math.abs(topGroup.rotation.x - prevRx) +
        Math.abs(topGroup.rotation.y - prevRy) +
        Math.abs(topGroup.rotation.z - prevRz) >
      0.0003
    ) {
      requestRenderFrame();
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (count <= 0) return;
    inspectTarget({ kind: 'deck', tier });
  };

  const handlePointerEnter = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (count <= 0) return;
    if (!hoveredRef.current) {
      hoveredRef.current = true;
      setHovered(true);
      const now = performance.now();
      if (now - lastHoverSfxRef.current > 180) {
        lastHoverSfxRef.current = now;
        soundEngine.playCardHover();
      }
      document.body.style.cursor = 'pointer';
      requestRenderFrame();
    }
  };

  const handlePointerLeave = () => {
    if (hoveredRef.current) {
      hoveredRef.current = false;
      setHovered(false);
      document.body.style.cursor = 'auto';
      requestRenderFrame();
    }
  };

  return (
    <group position={[pos[0], 0.01, pos[2]]}>
      {/* Rounded recessed velvet deck tray matching the curved card silhouette */}
      <mesh
        geometry={sharedRoundedDeckTrayGeo}
        position={[0, 0.0025, 0]}
        receiveShadow
      >
        <meshStandardMaterial
          map={trayTex}
          transparent
          roughness={0.88}
          metalness={0.1}
          depthWrite={false}
        />
      </mesh>

      {/* Live count-reactive soft gallery penumbra shadow beneath deck stack */}
      {count > 0 && (
        <mesh
          geometry={sharedDeckShadowPlaneGeo}
          position={[
            0.03 + stackHeight * 0.22,
            0.004,
            0.04 + stackHeight * 0.28,
          ]}
          scale={[
            (CARD_WIDTH / 0.46) * (0.94 + stackHeight * 0.14),
            (CARD_HEIGHT / 0.46) * (0.94 + stackHeight * 0.14),
            1,
          ]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={1}
          raycast={() => null}
        >
          <meshBasicMaterial
            map={deckShadowTex}
            transparent
            opacity={0.34 + Math.min(stackHeight, 0.56) * 0.22}
            depthWrite={false}
          />
        </mesh>
      )}

      {count > 0 ? (
        <group
          onClick={handleClick}
          onPointerOver={handlePointerEnter}
          onPointerOut={handlePointerLeave}
        >
          {/* Physical stepped 3D rounded card strata (bottom count - 1 cards) */}
          <instancedMesh
            ref={strataMeshRef}
            args={[
              sharedRoundedDeckSliceGeo,
              undefined,
              MAX_STRATA_INSTANCES,
            ]}
            material={sliceMaterials}
            frustumCulled={false}
            visible={lowerCount > 0}
          />

          {/* Topmost card lifts & fans gracefully on hover while lower strata stay grounded */}
          <group
            ref={topCardGroupRef}
            position={[
              0,
              Math.max(
                DECK_TOP_CARD_THICKNESS * 0.5,
                stackHeight - DECK_TOP_CARD_THICKNESS * 0.5,
              ),
              0,
            ]}
          >
            <mesh
              geometry={sharedRoundedDeckTopCardGeo}
              material={topCardMaterials}
            />

            {/* Pure numeric circular smoked-obsidian & gold count medallion riding on top face */}
            <mesh
              geometry={sharedDeckBadgePlaneGeo}
              position={[
                0,
                DECK_TOP_CARD_THICKNESS * 0.5 + 0.005,
                CARD_HEIGHT * 0.32,
              ]}
              rotation={[-Math.PI / 2, 0, 0]}
              renderOrder={4}
              raycast={() => null}
            >
              <meshBasicMaterial
                map={badgeTex}
                transparent
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-2}
              />
            </mesh>
          </group>
        </group>
      ) : (
        <mesh
          geometry={sharedDeckBadgePlaneGeo}
          position={[0, 0.012, CARD_HEIGHT * 0.32]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={4}
        >
          <meshBasicMaterial map={badgeTex} transparent depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
