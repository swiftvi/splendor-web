import { useEffect, useMemo, useRef, useState } from 'react';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { soundEngine } from '../audio/soundEngine';
import {
  CardTier,
  DevelopmentCard,
  calculateCardPayment,
} from '../game-core';
import { selectCanLocalHumanAct, useGameStore } from '../store/useGameStore';
import {
  CARD_HEIGHT,
  CARD_THICKNESS,
  CARD_WIDTH,
  getCardWorldPos,
  getDeckWorldPos,
} from './layout';
import {
  applyCardFrontGemShader,
  getCardAuraTexture,
  getCardFrontTextureV2,
  getCardPbrMapsV2,
  getDeckStackHeight,
  getSharedCardBackMaterial,
  sharedRoundedCardFrontGeo,
  sharedRoundedCardGeo,
} from './textures/cardArtTextures';
import { getSoftRectShadowTexture } from './textures/shadowTextures';
import { requestRenderFrame } from './renderScheduler';

const sharedGildedEdgeMat = new THREE.MeshStandardMaterial({
  color: '#cfa852',
  roughness: 0.3,
  metalness: 0.86,
  envMapIntensity: 1.1,
});

// Shared singleton plane geometries across all 12 board cards (eliminates 36 duplicate GPU BufferGeometries)
const sharedCardTightShadowGeo = new THREE.PlaneGeometry(
  CARD_WIDTH / 0.68,
  CARD_HEIGHT / 0.68,
);
const sharedCardLiftShadowGeo = new THREE.PlaneGeometry(
  CARD_WIDTH / 0.46,
  CARD_HEIGHT / 0.46,
);
const sharedCardAuraGeo = new THREE.PlaneGeometry(
  CARD_WIDTH + 0.36,
  CARD_HEIGHT + 0.36,
);

interface CardMeshProps {
  card: DevelopmentCard;
  tier: CardTier;
  slotIndex: number;
  deckCount: number;
  dealBatchId?: number;
}

export function CardMesh({
  card,
  tier,
  slotIndex,
  deckCount,
}: CardMeshProps) {
  const groupRef = useRef<THREE.Group>(null);
  const cardMeshRef = useRef<THREE.Mesh>(null);
  const auraMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const contactShadowRef = useRef<THREE.Mesh>(null);
  const contactShadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const liftShadowRef = useRef<THREE.Mesh>(null);
  const liftShadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const [hovered, setHovered] = useState(false);
  const hoveredRef = useRef(false);
  const suppressHoverAfterDeselectRef = useRef(false);
  const tiltRef = useRef({ x: 0, z: 0 });

  const inspectTarget = useGameStore((s) => s.inspectTarget);
  const inspected = useGameStore((s) => s.inspected);
  const currentPlayer = useGameStore(
    (s) => s.game.players[s.game.currentPlayerIndex],
  );
  const canLocalAct = useGameStore(selectCanLocalHumanAct);
  const phase = useGameStore((s) => s.game.phase);

  const targetPos = getCardWorldPos(tier, slotIndex);
  const deckPos = getDeckWorldPos(tier);

  // Lock deal trajectory parameters once on mount so flight stays rock-steady from live deck top
  const dealMetaRef = useRef<{
    origin: [number, number, number];
    startDelay: number;
    duration: number;
  } | null>(null);
  if (!dealMetaRef.current) {
    const isInitialDeal = useGameStore.getState().game.seq === 0;
    const launchY = 0.01 + getDeckStackHeight(deckCount + 1);
    dealMetaRef.current = {
      origin: [deckPos[0], launchY, deckPos[2]],
      startDelay: isInitialDeal
        ? 0.24 + (3 - tier) * 0.13 + slotIndex * 0.08
        : 0.36,
      duration: isInitialDeal ? 0.62 : 0.6,
    };
  }

  const elapsedRef = useRef(0);
  const dealCompleteRef = useRef(false);
  const dealSoundPlayedRef = useRef(false);

  const isSelected =
    inspected?.kind === 'board' &&
    inspected.tier === tier &&
    inspected.slotIndex === slotIndex;

  const affordMode: 'none' | 'direct' | 'gold' = useMemo(() => {
    if (phase !== 'MAIN_ACTION' || !canLocalAct) return 'none';
    const payment = calculateCardPayment(currentPlayer, card);
    if (!payment.canAfford) return 'none';
    return payment.goldNeeded > 0 ? 'gold' : 'direct';
  }, [phase, canLocalAct, currentPlayer, card]);

  const selectedAuraTex = useMemo(() => getCardAuraTexture('card'), []);
  const directAuraTex = useMemo(() => getCardAuraTexture('card-direct'), []);
  const goldAuraTex = useMemo(() => getCardAuraTexture('card-gold'), []);
  const tightShadowTex = useMemo(() => getSoftRectShadowTexture('tight'), []);
  const liftedShadowTex = useMemo(() => getSoftRectShadowTexture('lifted'), []);
  const activeAuraTex = isSelected
    ? selectedAuraTex
    : affordMode === 'gold'
      ? goldAuraTex
      : directAuraTex;

  // Shared per-tier back material + lean MeshStandardMaterial front with pixel-aligned
  // multi-facet crystal normalMap & gem-only custom sparkle pass (zero MeshPhysicalMaterial uber-shader!)
  const { flightMaterials, settledMaterials, frontMat } = useMemo(() => {
    const frontTex = getCardFrontTextureV2(card);
    const frontPbr = getCardPbrMapsV2(tier, card.bonus);
    const backMat = getSharedCardBackMaterial(tier);

    const fMat = applyCardFrontGemShader(
      new THREE.MeshStandardMaterial({
        map: frontTex,
        roughnessMap: frontPbr.roughnessMap,
        metalnessMap: frontPbr.metalnessMap,
        normalMap: frontPbr.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughness: 1.0,
        metalness: 1.0,
        envMapIntensity: 0.34,
      }),
      card.bonus,
      frontPbr.clearcoatMap,
    );

    return {
      frontMat: fMat,
      flightMaterials: [fMat, backMat, sharedGildedEdgeMat],
      settledMaterials: [fMat, sharedGildedEdgeMat],
    };
  }, [card, tier]);

  useEffect(() => {
    return () => {
      frontMat.dispose();
    };
  }, [frontMat]);

  // Reset pointer cursor cleanly if hovered card is bought/unmounted
  useEffect(() => {
    return () => {
      if (hoveredRef.current) {
        document.body.style.cursor = 'auto';
      }
    };
  }, []);

  const isShaderPrimerCard = tier === 3 && slotIndex === 0;

  useFrame((_, delta) => {
    const g = groupRef.current;
    if (!g) return;

    const dt = Math.min(delta, 0.05);
    const auraMat = auraMatRef.current;

    // 1. Choreographed Deal Flight (initial cascade & mid-game refill)
    if (!dealCompleteRef.current) {
      const { origin, startDelay, duration } = dealMetaRef.current!;
      elapsedRef.current += dt;

      if (elapsedRef.current < startDelay) {
        // Only the very first card (tier 3, slot 0) stays visible at microscopic scale on frame 0
        // to pre-compile the ONE shared card shader upfront; the other 11 cards remain visible=false
        // until their staggered startDelay so GPU texture uploads spread 1-by-1 across the deal!
        if (isShaderPrimerCard) {
          g.visible = true;
          g.scale.setScalar(0.0001);
        } else {
          g.visible = false;
        }
        if (contactShadowRef.current) contactShadowRef.current.visible = false;
        if (liftShadowRef.current) liftShadowRef.current.visible = false;
        if (auraMat) auraMat.opacity = 0;
        requestRenderFrame();
        return;
      }

      if (!dealSoundPlayedRef.current) {
        dealSoundPlayedRef.current = true;
        g.visible = true;
        g.scale.set(1, 1, 1);
        if (contactShadowRef.current) contactShadowRef.current.visible = true;
        if (liftShadowRef.current) liftShadowRef.current.visible = true;
        soundEngine.playCardDeal();
      }

      const rawT = THREE.MathUtils.clamp(
        (elapsedRef.current - startDelay) / duration,
        0,
        1,
      );
      const easeOut = 1 - Math.pow(1 - rawT, 3);
      const arcSin = Math.sin(rawT * Math.PI);
      const flipT = THREE.MathUtils.smoothstep(rawT, 0.12, 0.88);

      g.position.x = THREE.MathUtils.lerp(origin[0], targetPos[0], easeOut);
      g.position.z = THREE.MathUtils.lerp(origin[2], targetPos[2], easeOut);
      g.position.y =
        THREE.MathUtils.lerp(origin[1], targetPos[1], easeOut) + arcSin * 0.62;

      // Face-down (PI) -> smooth mid-air flip -> face-up (0) + subtle aerodynamic pitch & flourish yaw
      g.rotation.z = THREE.MathUtils.lerp(Math.PI, 0, flipT);
      g.rotation.x = arcSin * 0.22;
      g.rotation.y = arcSin * 0.14;
      g.scale.set(1, 1, 1);

      // Dynamic gliding shadow directly following the card across its deal flight arc
      const flightLift = Math.max(0, g.position.y - targetPos[1]);
      if (contactShadowRef.current && contactShadowMatRef.current) {
        contactShadowRef.current.position.set(g.position.x, 0.0145, g.position.z);
        contactShadowMatRef.current.opacity =
          THREE.MathUtils.clamp(1 - flightLift * 2.4, 0, 1) * 0.42;
      }
      if (liftShadowRef.current && liftShadowMatRef.current) {
        const sLift = 1.0 + flightLift * 0.32;
        liftShadowRef.current.position.set(
          g.position.x + flightLift * 0.26,
          0.0142,
          g.position.z + flightLift * 0.32,
        );
        liftShadowRef.current.scale.set(sLift, sLift, 1);
        liftShadowMatRef.current.opacity =
          THREE.MathUtils.clamp(flightLift * 1.4, 0, 1) *
          THREE.MathUtils.clamp(1.05 - flightLift * 0.45, 0.18, 0.38);
      }

      if (auraMat) auraMat.opacity = 0;

      if (rawT >= 1) {
        g.position.set(targetPos[0], targetPos[1], targetPos[2]);
        g.rotation.set(0, 0, 0);
        dealCompleteRef.current = true;
        if (cardMeshRef.current) {
          cardMeshRef.current.geometry = sharedRoundedCardFrontGeo;
          cardMeshRef.current.material = settledMaterials;
        }
      }
      requestRenderFrame();
      return;
    }

    // 2. Settled Tabletop Hover & Selection Motion (0 GPU redraws once damped to rest!)
    const baseLift = isSelected ? 0.42 : hovered ? 0.18 : 0;

    // Subtle, museum-grade 2-axis micro-tilt catching the gilded beveled edge
    const targetTiltX = isSelected
      ? 0.22 + (hovered ? tiltRef.current.z * 0.07 : 0)
      : hovered
        ? tiltRef.current.z * 0.105 + 0.055
        : 0;
    const targetTiltZ = isSelected
      ? hovered
        ? -tiltRef.current.x * 0.07
        : 0
      : hovered
        ? -tiltRef.current.x * 0.095
        : 0;

    const prevPx = g.position.x;
    const prevPy = g.position.y;
    const prevPz = g.position.z;
    const prevRx = g.rotation.x;
    const prevRz = g.rotation.z;
    const prevS = g.scale.x;

    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, targetTiltX, 11, dt);
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, 0, 11, dt);
    g.rotation.z = THREE.MathUtils.damp(g.rotation.z, targetTiltZ, 11, dt);

    const s = isSelected ? 1.09 : hovered ? 1.035 : 1.0;
    const ns = THREE.MathUtils.damp(g.scale.x, s, 11, dt);
    g.scale.set(ns, 1, ns);

    // Exact trigonometric table-clearance guarantee: tilted corners NEVER clip into wool carpet
    const maxSinX = Math.max(
      Math.abs(Math.sin(g.rotation.x)),
      Math.abs(Math.sin(targetTiltX)),
    );
    const maxSinZ = Math.max(
      Math.abs(Math.sin(g.rotation.z)),
      Math.abs(Math.sin(targetTiltZ)),
    );
    const maxScale = Math.max(ns, s);
    const cornerDrop =
      maxScale * (CARD_HEIGHT * 0.5 * maxSinX + CARD_WIDTH * 0.5 * maxSinZ) +
      CARD_THICKNESS * 0.5;
    const minSafeY = isSelected || hovered ? cornerDrop + 0.052 : targetPos[1];
    const desiredY = Math.max(targetPos[1] + baseLift, minSafeY);

    g.position.x = THREE.MathUtils.damp(g.position.x, targetPos[0], 10, dt);
    g.position.z = THREE.MathUtils.damp(g.position.z, targetPos[2], 10, dt);
    g.position.y = THREE.MathUtils.damp(g.position.y, desiredY, 13, dt);

    const transformMoved =
      Math.abs(g.position.x - prevPx) +
        Math.abs(g.position.y - prevPy) +
        Math.abs(g.position.z - prevPz) +
        Math.abs(g.rotation.x - prevRx) +
        Math.abs(g.rotation.z - prevRz) +
        Math.abs(g.scale.x - prevS) >
      0.0005;

    // Snap cleanly to exact target once settled so damp tails never linger
    if (!transformMoved) {
      g.position.set(targetPos[0], desiredY, targetPos[2]);
      g.rotation.set(targetTiltX, 0, targetTiltZ);
      g.scale.set(s, 1, s);
    }

    // Height-reactive 2-layer physical gallery penumbra shadow
    const liveLift = Math.max(0, g.position.y - targetPos[1]);
    const liftT = THREE.MathUtils.clamp(liveLift / 0.44, 0, 1);

    if (contactShadowRef.current && contactShadowMatRef.current) {
      contactShadowRef.current.visible = true;
      contactShadowRef.current.position.set(
        g.position.x + liveLift * 0.05,
        0.0145,
        g.position.z + liveLift * 0.06,
      );
      const cScale = 1.0 + liftT * 0.06;
      contactShadowRef.current.scale.set(cScale, cScale, 1);
      contactShadowMatRef.current.opacity = THREE.MathUtils.lerp(0.42, 0.03, Math.min(1, liftT * 1.45));
    }

    if (liftShadowRef.current && liftShadowMatRef.current) {
      liftShadowRef.current.visible = liftT > 0.01;
      liftShadowRef.current.position.set(
        g.position.x + liveLift * 0.28,
        0.0142,
        g.position.z + liveLift * 0.34,
      );
      const lScale = 0.98 + liftT * 0.22;
      liftShadowRef.current.scale.set(lScale, lScale, 1);
      liftShadowMatRef.current.opacity = liftT * 0.62;
    }

    if (transformMoved) {
      requestRenderFrame();
    }

    // Crisp luminous outer-rim halo: fades smoothly to full steady intensity, then stops GPU wakeup (0 idle burn!)
    if (auraMat) {
      const targetOpacity = isSelected
        ? 0.94
        : affordMode === 'gold'
          ? 0.92
          : affordMode === 'direct'
            ? 0.84
            : 0;
      const nextOp = THREE.MathUtils.damp(auraMat.opacity, targetOpacity, 11, dt);
      if (Math.abs(nextOp - targetOpacity) <= 0.004) {
        if (auraMat.opacity !== targetOpacity) {
          auraMat.opacity = targetOpacity;
          requestRenderFrame();
        }
      } else {
        auraMat.opacity = nextOp;
        requestRenderFrame();
      }
    }
  });

  const updatePointerTilt = (e: ThreeEvent<PointerEvent>) => {
    const localX = THREE.MathUtils.clamp(
      (e.point.x - targetPos[0]) / (CARD_WIDTH * 0.5),
      -1,
      1,
    );
    const localZ = THREE.MathUtils.clamp(
      (e.point.z - targetPos[2]) / (CARD_HEIGHT * 0.5),
      -1,
      1,
    );
    tiltRef.current.x = localX;
    tiltRef.current.z = localZ;
  };

  useEffect(() => {
    requestRenderFrame(420);
  }, [isSelected]);

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!dealCompleteRef.current) return;
    if (isSelected) {
      // Lower card completely flat onto the felt even while pointer remains over it
      suppressHoverAfterDeselectRef.current = true;
      hoveredRef.current = false;
      setHovered(false);
      tiltRef.current.x = 0;
      tiltRef.current.z = 0;
      inspectTarget(null);
      requestRenderFrame(420);
      return;
    }
    suppressHoverAfterDeselectRef.current = false;
    inspectTarget({ kind: 'board', tier, slotIndex, card });
    requestRenderFrame(420);
  };

  return (
    <group>
      {/* 2-layer physical height-reactive soft gallery penumbra shadow on the emerald wool felt */}
      <mesh
        ref={contactShadowRef}
        visible={false}
        geometry={sharedCardTightShadowGeo}
        position={[targetPos[0], 0.0145, targetPos[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={1}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={contactShadowMatRef}
          map={tightShadowTex}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>
      <mesh
        ref={liftShadowRef}
        visible={false}
        geometry={sharedCardLiftShadowGeo}
        position={[targetPos[0], 0.0142, targetPos[2]]}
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

      {/* Feathered outer-rim aura strictly outside card silhouette: celadon-jade (direct buy) vs molten gold + corner glints (gold wildcard) */}
      {(isSelected || affordMode !== 'none') && (
        <mesh
          geometry={sharedCardAuraGeo}
          position={[targetPos[0], 0.0165, targetPos[2]]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={2}
          raycast={() => null}
        >
          <meshBasicMaterial
            key={isSelected ? 'selected' : affordMode}
            ref={auraMatRef}
            map={activeAuraTex}
            color={isSelected ? '#fff0bd' : '#ffffff'}
            transparent
            opacity={0}
            blending={
              !isSelected && affordMode === 'gold'
                ? THREE.NormalBlending
                : THREE.AdditiveBlending
            }
            toneMapped={isSelected || affordMode !== 'gold'}
            depthWrite={false}
          />
        </mesh>
      )}

      <group
        ref={groupRef}
        visible={isShaderPrimerCard}
        scale={isShaderPrimerCard ? [0.0001, 0.0001, 0.0001] : [1, 1, 1]}
        position={dealMetaRef.current.origin}
        rotation={[0, 0, Math.PI]}
        onClick={handleClick}
        onPointerOver={(e) => {
          if (!dealCompleteRef.current) return;
          e.stopPropagation();
          if (suppressHoverAfterDeselectRef.current) {
            document.body.style.cursor = 'pointer';
            return;
          }
          if (!hoveredRef.current) {
            hoveredRef.current = true;
            setHovered(true);
            soundEngine.playCardHover();
          }
          updatePointerTilt(e);
          document.body.style.cursor = 'pointer';
          requestRenderFrame();
        }}
        onPointerMove={(e) => {
          if (!dealCompleteRef.current) return;
          e.stopPropagation();
          if (suppressHoverAfterDeselectRef.current) return;
          updatePointerTilt(e);
          requestRenderFrame();
        }}
        onPointerOut={() => {
          suppressHoverAfterDeselectRef.current = false;
          if (hoveredRef.current) {
            hoveredRef.current = false;
            setHovered(false);
          }
          tiltRef.current.x = 0;
          tiltRef.current.z = 0;
          document.body.style.cursor = 'auto';
          requestRenderFrame();
        }}
      >
        <mesh
          ref={cardMeshRef}
          geometry={sharedRoundedCardGeo}
          material={flightMaterials}
        />
      </group>
    </group>
  );
}
