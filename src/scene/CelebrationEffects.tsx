import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GemColor } from '../game-core';
import {
  CARD_PURCHASE_FLIGHT_MS,
  CardPurchaseEffect,
  NOBLE_VISIT_FLIGHT_MS,
  NobleVisitEffect,
  useGameStore,
} from '../store/useGameStore';
import {
  CARD_HEIGHT,
  CARD_THICKNESS,
  CARD_WIDTH,
  NOBLE_SIZE,
  NOBLE_THICKNESS,
} from './layout';
import { requestRenderFrame } from './renderScheduler';
import {
  applyCardFrontGemShader,
  applyCrispMapLodBias,
  getCardFrontTextureV2,
  getCardPbrMapsV2,
  getNoblePbrMapsV2,
  getNobleTextureV2,
  sharedRoundedCardFrontGeo,
  sharedRoundedNobleGeo,
} from './textures/cardArtTextures';
import { getSoftRectShadowTexture } from './textures/shadowTextures';
import { getPlayerSeatScreenPoint } from '../ui/seatAnchors';

// ---------------------------------------------------------------------------
// Module-level shared geometries, materials, scratch math & cached VFX maps
// (Zero per-frame GC allocations; 0 idle draw calls when no effects active)
// ---------------------------------------------------------------------------

const scratchDummy = new THREE.Object3D();
const scratchColor = new THREE.Color();
const scratchVecA = new THREE.Vector3();
const scratchVecB = new THREE.Vector3();
const scratchVecC = new THREE.Vector3();
const scratchNdc = new THREE.Vector3();
const scratchDir = new THREE.Vector3();
const scratchTarget = new THREE.Vector3();
const scratchApex = new THREE.Vector3();
const scratchCtrl = new THREE.Vector3();
const scratchStart = new THREE.Vector3();
const scratchBoardCenter = new THREE.Vector3(0, 0, 0.11);

const GEM_VFX_ACCENT: Record<GemColor, string> = {
  white: '#eef6ff',
  blue: '#6eb2ff',
  green: '#5ae6a8',
  red: '#ff6e84',
  black: '#b99cff',
};

const sharedGoldEdgeMat = new THREE.MeshStandardMaterial({
  color: '#e5be62',
  roughness: 0.22,
  metalness: 0.94,
  envMapIntensity: 1.55,
});

const sharedSparkleGeo = new THREE.PlaneGeometry(0.175, 0.175);
const sharedRingPlaneGeo = new THREE.PlaneGeometry(1, 1);
const sharedCardGlintGeo = new THREE.PlaneGeometry(
  CARD_WIDTH * 0.94,
  CARD_HEIGHT * 0.94,
);
const sharedNobleGlintGeo = new THREE.PlaneGeometry(
  NOBLE_SIZE * 0.94,
  NOBLE_SIZE * 0.94,
);

let cachedFiligreeRingTex: THREE.CanvasTexture | null = null;
let cachedStarburstTex: THREE.CanvasTexture | null = null;
let cachedSparkleMoteTex: THREE.CanvasTexture | null = null;
let cachedGlintSweepTex: THREE.CanvasTexture | null = null;

/** Engraved Florentine compass/filigree shockwave ring rendered flat on the wool felt */
function getFiligreeRingTexture(): THREE.CanvasTexture {
  if (cachedFiligreeRingTex) return cachedFiligreeRingTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Soft outer luminous halo band
  const halo = ctx.createRadialGradient(c, c, size * 0.31, c, c, size * 0.49);
  halo.addColorStop(0.0, 'rgba(255, 240, 196, 0)');
  halo.addColorStop(0.45, 'rgba(255, 232, 168, 0.34)');
  halo.addColorStop(0.72, 'rgba(255, 244, 206, 0.72)');
  halo.addColorStop(0.84, 'rgba(255, 224, 140, 0.25)');
  halo.addColorStop(1.0, 'rgba(255, 210, 110, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Crisp engraved primary ring
  ctx.strokeStyle = 'rgba(255, 248, 224, 0.95)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.425, 0, Math.PI * 2);
  ctx.stroke();

  // Delicate secondary inner compass hairline
  ctx.strokeStyle = 'rgba(255, 232, 174, 0.56)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.375, 0, Math.PI * 2);
  ctx.stroke();

  // 8 tiny cardinal & intercardinal engraved diamond pips along the brass rim
  ctx.fillStyle = 'rgba(255, 250, 234, 0.95)';
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const r = size * 0.425;
    const px = c + Math.cos(ang) * r;
    const py = c + Math.sin(ang) * r;
    const d = i % 2 === 0 ? 5.2 : 3.4;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang + Math.PI / 4);
    ctx.fillRect(-d * 0.5, -d * 0.5, d, d);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedFiligreeRingTex = tex;
  return tex;
}

/** Warm candlelit 8-ray Renaissance coronation sunburst behind ascending Noble plaques */
function getRoyalStarburstTexture(): THREE.CanvasTexture {
  if (cachedStarburstTex) return cachedStarburstTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Warm golden core aura
  const core = ctx.createRadialGradient(c, c, 4, c, c, size * 0.48);
  core.addColorStop(0.0, 'rgba(255, 248, 224, 0.88)');
  core.addColorStop(0.24, 'rgba(248, 214, 128, 0.46)');
  core.addColorStop(0.58, 'rgba(218, 166, 62, 0.14)');
  core.addColorStop(1.0, 'rgba(218, 166, 62, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // 12 slender tapered Renaissance sunbeams
  ctx.save();
  ctx.translate(c, c);
  for (let i = 0; i < 12; i++) {
    const ang = (i * Math.PI * 2) / 12;
    const isMajor = i % 2 === 0;
    const rayLen = isMajor ? size * 0.47 : size * 0.34;
    const halfW = isMajor ? 10 : 5.5;
    ctx.save();
    ctx.rotate(ang);
    const rg = ctx.createLinearGradient(0, 0, rayLen, 0);
    rg.addColorStop(0, 'rgba(255, 246, 212, 0.52)');
    rg.addColorStop(0.55, 'rgba(244, 206, 114, 0.18)');
    rg.addColorStop(1, 'rgba(244, 206, 114, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(0, -halfW * 0.45);
    ctx.lineTo(rayLen, 0);
    ctx.lineTo(0, halfW * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedStarburstTex = tex;
  return tex;
}

/** Crisp 4-point faceted star-glint sprite for gold leaf & jewel stardust motes */
function getSparkleMoteTexture(): THREE.CanvasTexture {
  if (cachedSparkleMoteTex) return cachedSparkleMoteTex;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Soft radial center glow
  const glow = ctx.createRadialGradient(c, c, 1, c, c, c * 0.72);
  glow.addColorStop(0, 'rgba(255, 255, 245, 1)');
  glow.addColorStop(0.35, 'rgba(255, 244, 210, 0.55)');
  glow.addColorStop(1, 'rgba(255, 230, 160, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  // Crisp 4-point diamond glint cross
  ctx.fillStyle = 'rgba(255, 255, 250, 0.96)';
  ctx.beginPath();
  ctx.moveTo(c, 3);
  ctx.quadraticCurveTo(c + 2.6, c - 2.6, size - 3, c);
  ctx.quadraticCurveTo(c + 2.6, c + 2.6, c, size - 3);
  ctx.quadraticCurveTo(c - 2.6, c + 2.6, 3, c);
  ctx.quadraticCurveTo(c - 2.6, c - 2.6, c, 3);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedSparkleMoteTex = tex;
  return tex;
}

/** Diagonal specular gilding sweep that glides across card/noble face during showcase */
function getGlintSweepTexture(): THREE.CanvasTexture {
  if (cachedGlintSweepTex) return cachedGlintSweepTex;
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0.0, 'rgba(255, 240, 192, 0)');
  grad.addColorStop(0.28, 'rgba(255, 240, 192, 0)');
  grad.addColorStop(0.43, 'rgba(255, 234, 168, 0.22)');
  grad.addColorStop(0.5, 'rgba(255, 246, 212, 0.58)');
  grad.addColorStop(0.57, 'rgba(255, 232, 162, 0.22)');
  grad.addColorStop(0.72, 'rgba(255, 230, 155, 0)');
  grad.addColorStop(1.0, 'rgba(255, 230, 155, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedGlintSweepTex = tex;
  return tex;
}

/** Deterministic pseudo-random helper so each effect's sparkle burst is crisp & repeatable */
function seededUnit(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function evalQuadBezier(
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  t: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const u = 1 - t;
  const uu = u * u;
  const ut2 = 2 * u * t;
  const tt = t * t;
  out.set(
    uu * p0[0] + ut2 * p1[0] + tt * p2[0],
    uu * p0[1] + ut2 * p1[1] + tt * p2[1],
    uu * p0[2] + ut2 * p1[2] + tt * p2[2],
  );
  return out;
}

interface BurstParticleSeed {
  angle: number;
  speedXZ: number;
  speedY: number;
  spin: number;
  size: number;
  delay: number;
  life: number;
  useGemTint: boolean;
  isTrail: boolean;
  trailU: number;
  trailSpreadX: number;
  trailSpreadZ: number;
}

function createBurstSeeds(
  count: number,
  trailCount: number,
  seedOffset: number,
): BurstParticleSeed[] {
  const seeds: BurstParticleSeed[] = [];
  for (let i = 0; i < count; i++) {
    const s = seedOffset + i * 17.3;
    const isTrail = i >= count - trailCount;
    const trailIdx = i - (count - trailCount);
    seeds.push({
      angle:
        ((i % Math.max(1, count - trailCount)) /
          Math.max(1, count - trailCount)) *
          Math.PI *
          2 +
        (seededUnit(s + 1) - 0.5) * 0.42,
      speedXZ: 0.72 + seededUnit(s + 2) * 1.15,
      speedY: 0.85 + seededUnit(s + 3) * 1.15,
      spin: (seededUnit(s + 4) - 0.5) * 6.0,
      size: 0.62 + seededUnit(s + 5) * 0.78,
      delay: seededUnit(s + 6) * 0.14,
      life: 0.52 + seededUnit(s + 7) * 0.34,
      useGemTint: seededUnit(s + 8) > 0.42,
      isTrail,
      trailU: trailCount > 1 ? trailIdx / (trailCount - 1) : 0.5,
      trailSpreadX: (seededUnit(s + 9) - 0.5) * 0.42,
      trailSpreadZ: (seededUnit(s + 10) - 0.5) * 0.42,
    });
  }
  return seeds;
}

// ---------------------------------------------------------------------------
// 1. Purchased Development Card 3D Celebration VFX
// ---------------------------------------------------------------------------

const CARD_PARTICLE_COUNT = 26;
const CARD_TRAIL_COUNT = 10;

function PurchasedCardVfx({ effect }: { effect: CardPurchaseEffect }) {
  const cardGroupRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const ringMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const ringInnerRef = useRef<THREE.Mesh>(null);
  const ringInnerMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const glintRef = useRef<THREE.Mesh>(null);
  const glintMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const particlesRef = useRef<THREE.InstancedMesh>(null);

  const isPrestige = effect.card.points > 0;
  const isGrand = effect.card.points >= 3;
  const gemAccent = GEM_VFX_ACCENT[effect.card.bonus];

  const seeds = useMemo(() => {
    let hash = 13;
    for (let i = 0; i < effect.id.length; i++) {
      hash = (hash * 31 + effect.id.charCodeAt(i)) % 9973;
    }
    return createBurstSeeds(CARD_PARTICLE_COUNT, CARD_TRAIL_COUNT, hash);
  }, [effect.id]);

  // Precompute apex & graceful Bezier control point once
  const pathMeta = useMemo(() => {
    const start: [number, number, number] = [
      effect.from[0],
      effect.from[1] + (effect.fromReserved ? 0.12 : 0.34),
      effect.from[2],
    ];
    const apex: [number, number, number] = [
      THREE.MathUtils.lerp(start[0], effect.to[0], 0.16),
      isGrand ? 2.05 : isPrestige ? 1.82 : 1.56,
      THREE.MathUtils.lerp(start[2], effect.to[2], 0.16),
    ];
    const ctrl: [number, number, number] = [
      THREE.MathUtils.lerp(apex[0], effect.to[0], 0.48),
      isGrand ? 2.55 : 2.18,
      THREE.MathUtils.lerp(apex[2], effect.to[2], 0.42),
    ];
    return { start, apex, ctrl };
  }, [effect.from, effect.to, effect.fromReserved, isGrand, isPrestige]);

  const { materials, frontMat, glintTex } = useMemo(() => {
    const frontTex = getCardFrontTextureV2(effect.card);
    const pbr = getCardPbrMapsV2(effect.card.tier, effect.card.bonus);
    const fMat = applyCardFrontGemShader(
      new THREE.MeshStandardMaterial({
        map: frontTex,
        roughnessMap: pbr.roughnessMap,
        metalnessMap: pbr.metalnessMap,
        normalMap: pbr.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughness: 1.0,
        metalness: 1.0,
        envMapIntensity: 0.34,
        transparent: true,
        opacity: 1,
      }),
      effect.card.bonus,
      pbr.clearcoatMap,
    );
    const gTex = getGlintSweepTexture().clone();
    gTex.needsUpdate = true;
    return {
      frontMat: fMat,
      materials: [fMat, sharedGoldEdgeMat] as THREE.Material[],
      glintTex: gTex,
    };
  }, [effect.card]);

  useEffect(() => {
    return () => {
      frontMat.dispose();
      glintTex.dispose();
    };
  }, [frontMat, glintTex]);

  // Seed initial per-instance particle colors (champagne 24k gold + bonus gem facet tint)
  useEffect(() => {
    const mesh = particlesRef.current;
    if (!mesh) return;
    const goldColor = new THREE.Color('#fae29d');
    const accentColor = new THREE.Color(gemAccent);
    for (let i = 0; i < seeds.length; i++) {
      scratchColor.copy(seeds[i].useGemTint ? accentColor : goldColor);
      if (seeds[i].useGemTint) {
        scratchColor.lerp(goldColor, 0.34);
      }
      mesh.setColorAt(i, scratchColor);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [seeds, gemAccent]);

  const ringTex = useMemo(() => getFiligreeRingTexture(), []);
  const sparkleTex = useMemo(() => getSparkleMoteTexture(), []);
  const shadowTex = useMemo(() => getSoftRectShadowTexture('lifted'), []);

  useFrame(({ camera }) => {
    const scaleTime = useGameStore.getState().vfxTimeScale;
    const elapsed = ((performance.now() - effect.createdAt) / 1000) * scaleTime;
    const totalDur = CARD_PURCHASE_FLIGHT_MS / 1000;
    const liftDur = isPrestige ? 0.29 : 0.25;
    const flyEnd = 0.68;

    const cardGroup = cardGroupRef.current;
    const shadow = shadowRef.current;
    const shadowMat = shadowMatRef.current;
    const ring = ringRef.current;
    const ringMat = ringMatRef.current;
    const ringInner = ringInnerRef.current;
    const ringInnerMat = ringInnerMatRef.current;
    const glint = glintRef.current;
    const glintMat = glintMatRef.current;
    const particles = particlesRef.current;

    if (elapsed >= totalDur + 0.28) {
      if (cardGroup) cardGroup.visible = false;
      if (shadow) shadow.visible = false;
      if (ring) ring.visible = false;
      if (ringInner) ringInner.visible = false;
      if (particles) particles.visible = false;
      return;
    }

    // 1. Physical 3D Card Lift -> Showcase -> Parabolic Swoop into Player's Gem Station
    if (cardGroup) {
      if (elapsed < flyEnd) {
        cardGroup.visible = true;
        const peakScale = isGrand ? 1.24 : isPrestige ? 1.18 : 1.12;

        if (elapsed < liftDur) {
          const u = THREE.MathUtils.clamp(elapsed / liftDur, 0, 1);
          const easeOut = 1 - Math.pow(1 - u, 3);
          cardGroup.position.set(
            THREE.MathUtils.lerp(pathMeta.start[0], pathMeta.apex[0], easeOut),
            THREE.MathUtils.lerp(pathMeta.start[1], pathMeta.apex[1], easeOut),
            THREE.MathUtils.lerp(pathMeta.start[2], pathMeta.apex[2], easeOut),
          );
          const s = THREE.MathUtils.lerp(1.06, peakScale, easeOut);
          cardGroup.scale.set(s, 1, s);
          cardGroup.rotation.set(
            THREE.MathUtils.lerp(0.22, 0.04, easeOut),
            Math.sin(u * Math.PI) * 0.06,
            Math.sin(u * Math.PI) * -0.04,
          );
          frontMat.opacity = 1;
        } else {
          const u = THREE.MathUtils.clamp(
            (elapsed - liftDur) / (flyEnd - liftDur),
            0,
            1,
          );
          // Smooth S-curve acceleration so lift transitions organically into swoop
          const flyT = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
          evalQuadBezier(
            pathMeta.apex,
            pathMeta.ctrl,
            effect.to,
            flyT,
            scratchVecA,
          );
          cardGroup.position.copy(scratchVecA);

          // Scale gently narrows as card tucks neatly into the velvet PlayerDock slot
          const baseNarrow = THREE.MathUtils.lerp(peakScale, 0.42, Math.pow(u, 1.35));
          const tuckScale = u > 0.86 ? THREE.MathUtils.lerp(1, 0.25, (u - 0.86) / 0.14) : 1;
          const s = baseNarrow * tuckScale;
          cardGroup.scale.set(s, tuckScale, s);

          // Subtle aerodynamic bank along flight direction
          const dx = effect.to[0] - pathMeta.apex[0];
          const bankZ = THREE.MathUtils.clamp(-dx * 0.08, -0.34, 0.34) * Math.sin(u * Math.PI);
          cardGroup.rotation.set(
            THREE.MathUtils.lerp(0.04, 0.28, u),
            bankZ * 0.38,
            bankZ,
          );

          // Fade cleanly in the final 16% as dock slot accepts the card
          frontMat.opacity = u > 0.84 ? THREE.MathUtils.clamp((1 - u) / 0.16, 0, 1) : 1;
        }

        // Diagonal gold-leaf specular glint sweeping across card front face
        if (glint && glintMat) {
          const glintU = THREE.MathUtils.clamp((elapsed - 0.04) / 0.34, 0, 1);
          if (glintU > 0 && glintU < 1) {
            glint.visible = true;
            const sweep = THREE.MathUtils.lerp(-0.95, 0.95, glintU);
            glintTex.offset.set(sweep, -sweep * 0.6);
            glintMat.opacity = Math.sin(glintU * Math.PI) * (isPrestige ? 0.92 : 0.72);
          } else {
            glint.visible = false;
          }
        }

        // Dynamic soft penumbra shadow grounded on the emerald felt
        if (shadow && shadowMat) {
          const lift = Math.max(0, cardGroup.position.y - 0.03);
          const onTableFade =
            1 - THREE.MathUtils.smoothstep(Math.abs(cardGroup.position.z), 3.1, 4.4);
          const sScale = 1.05 + lift * 0.35;
          shadow.visible = onTableFade > 0.02;
          shadow.position.set(
            cardGroup.position.x + lift * 0.24,
            0.015,
            cardGroup.position.z + lift * 0.3,
          );
          shadow.scale.set(sScale, sScale, 1);
          shadowMat.opacity =
            THREE.MathUtils.clamp(0.45 - lift * 0.13, 0.1, 0.42) *
            onTableFade *
            frontMat.opacity;
        }
      } else {
        cardGroup.visible = false;
        if (shadow) shadow.visible = false;
      }
    }

    // 2. Engraved Filigree Tabletop Shockwave Rings at Origin Slot
    if (ring && ringMat) {
      const rU = THREE.MathUtils.clamp(elapsed / 0.56, 0, 1);
      if (rU < 1 && !effect.fromReserved) {
        const easeOut = 1 - Math.pow(1 - rU, 3);
        const s = THREE.MathUtils.lerp(0.95, isGrand ? 3.25 : 2.65, easeOut);
        ring.visible = true;
        ring.scale.set(s, s, 1);
        ring.rotation.z = easeOut * 0.45;
        ringMat.opacity = (1 - rU) * (1 - rU) * (isGrand ? 0.9 : 0.76);
      } else {
        ring.visible = false;
      }
    }
    if (ringInner && ringInnerMat) {
      const rU = THREE.MathUtils.clamp((elapsed - 0.06) / 0.48, 0, 1);
      if (rU > 0 && rU < 1 && !effect.fromReserved) {
        const easeOut = 1 - Math.pow(1 - rU, 3);
        const s = THREE.MathUtils.lerp(0.75, isGrand ? 2.45 : 2.0, easeOut);
        ringInner.visible = true;
        ringInner.scale.set(s, s, 1);
        ringInner.rotation.z = -easeOut * 0.6;
        ringInnerMat.opacity = (1 - rU) * (1 - rU) * 0.65;
      } else {
        ringInner.visible = false;
      }
    }

    // 3. Instanced Gold-Leaf & Gem-Tinted Sparkle Motes (1 draw call)
    if (particles) {
      particles.visible = true;
      for (let i = 0; i < seeds.length; i++) {
        const sd = seeds[i];
        if (!sd.isTrail) {
          const pElapsed = elapsed - sd.delay;
          const u = pElapsed / sd.life;
          if (u <= 0 || u >= 1) {
            scratchDummy.scale.set(0, 0, 0);
            scratchDummy.updateMatrix();
            particles.setMatrixAt(i, scratchDummy.matrix);
            continue;
          }
          const easeOut = 1 - Math.pow(1 - u, 2.4);
          const rad = easeOut * sd.speedXZ * (isGrand ? 1.25 : 1.0);
          const swirl = sd.angle + u * 0.85;
          const px = effect.from[0] + Math.cos(swirl) * rad;
          const pz = effect.from[2] + Math.sin(swirl) * rad;
          const py =
            effect.from[1] + 0.16 + sd.speedY * u * (1.28 - 0.55 * u);
          const twinkle =
            Math.sin(u * Math.PI) *
            (0.7 + 0.3 * Math.sin(elapsed * 22 + i * 2.1));
          const sz = sd.size * twinkle * (isGrand ? 1.25 : 1.0);
          scratchDummy.position.set(px, py, pz);
          scratchDummy.quaternion.copy(camera.quaternion);
          scratchDummy.rotateZ(sd.spin * elapsed);
          scratchDummy.scale.set(sz, sz, sz);
          scratchDummy.updateMatrix();
          particles.setMatrixAt(i, scratchDummy.matrix);
        } else {
          // Comet trail motes spawned along the Bezier swoop
          const spawnAt = liftDur + sd.trailU * (flyEnd - liftDur) * 0.86;
          const age = elapsed - spawnAt;
          const trailLife = 0.34;
          const u = age / trailLife;
          if (u <= 0 || u >= 1) {
            scratchDummy.scale.set(0, 0, 0);
            scratchDummy.updateMatrix();
            particles.setMatrixAt(i, scratchDummy.matrix);
            continue;
          }
          const curveT =
            sd.trailU < 0.5
              ? 2 * sd.trailU * sd.trailU
              : 1 - Math.pow(-2 * sd.trailU + 2, 2) / 2;
          evalQuadBezier(
            pathMeta.apex,
            pathMeta.ctrl,
            effect.to,
            curveT,
            scratchVecB,
          );
          scratchDummy.position.set(
            scratchVecB.x + sd.trailSpreadX * u,
            scratchVecB.y + 0.18 * u,
            scratchVecB.z + sd.trailSpreadZ * u,
          );
          scratchDummy.quaternion.copy(camera.quaternion);
          scratchDummy.rotateZ(sd.spin * age);
          const sz = sd.size * 0.85 * Math.sin(u * Math.PI);
          scratchDummy.scale.set(sz, sz, sz);
          scratchDummy.updateMatrix();
          particles.setMatrixAt(i, scratchDummy.matrix);
        }
      }
      particles.instanceMatrix.needsUpdate = true;
    }

    requestRenderFrame();
  });

  return (
    <group>
      {/* Dynamic soft lifted shadow following purchased card */}
      <mesh
        ref={shadowRef}
        position={[effect.from[0], 0.015, effect.from[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
        raycast={() => null}
      >
        <planeGeometry args={[CARD_WIDTH / 0.46, CARD_HEIGHT / 0.46]} />
        <meshBasicMaterial
          ref={shadowMatRef}
          map={shadowTex}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>

      {/* Expanding engraved Florentine filigree rings on felt */}
      <mesh
        ref={ringRef}
        visible={false}
        position={[effect.from[0], 0.02, effect.from[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={sharedRingPlaneGeo}
        renderOrder={3}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={ringMatRef}
          map={ringTex}
          color={gemAccent}
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh
        ref={ringInnerRef}
        visible={false}
        position={[effect.from[0], 0.021, effect.from[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={sharedRingPlaneGeo}
        renderOrder={3}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={ringInnerMatRef}
          map={ringTex}
          color="#ffe39a"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Physical 3D purchased card + diagonal gilded glint sweep */}
      <group ref={cardGroupRef} position={pathMeta.start} raycast={() => null}>
        <mesh
          geometry={sharedRoundedCardFrontGeo}
          material={materials}
          renderOrder={5}
        />
        <mesh
          ref={glintRef}
          visible={false}
          position={[0, CARD_THICKNESS * 0.5 + 0.005, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={sharedCardGlintGeo}
          renderOrder={6}
        >
          <meshBasicMaterial
            ref={glintMatRef}
            map={glintTex}
            color="#fff4d2"
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* Single-draw-call instanced gold-leaf & jewel stardust burst + comet trail */}
      <instancedMesh
        ref={particlesRef}
        args={[sharedSparkleGeo, undefined, CARD_PARTICLE_COUNT]}
        frustumCulled={false}
        renderOrder={7}
        raycast={() => null}
      >
        <meshBasicMaterial
          map={sparkleTex}
          transparent
          opacity={0.95}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// 2. Noble Royal Visit 3D Coronation VFX
// ---------------------------------------------------------------------------

const NOBLE_PARTICLE_COUNT = 56;
const NOBLE_TRAIL_COUNT = 28;

function evalQuadBezierVec(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  t: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const mt = 1 - t;
  const a = mt * mt;
  const b = 2 * mt * t;
  const c = t * t;
  return out.set(
    a * p0.x + b * p1.x + c * p2.x,
    a * p0.y + b * p1.y + c * p2.y,
    a * p0.z + b * p1.z + c * p2.z,
  );
}

function NobleCoronationVfx({ effect }: { effect: NobleVisitEffect }) {
  const plaqueGroupRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const originRingRef = useRef<THREE.Mesh>(null);
  const originRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const arrivalRingRef = useRef<THREE.Mesh>(null);
  const arrivalRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const sunburstRef = useRef<THREE.Mesh>(null);
  const sunburstMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const haloRingARef = useRef<THREE.Mesh>(null);
  const haloRingAMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const haloRingBRef = useRef<THREE.Mesh>(null);
  const haloRingBMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const glintRef = useRef<THREE.Mesh>(null);
  const glintMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const royalLightRef = useRef<THREE.PointLight>(null);
  const particlesRef = useRef<THREE.InstancedMesh>(null);

  const seeds = useMemo(() => {
    let hash = 53;
    for (let i = 0; i < effect.id.length; i++) {
      hash = (hash * 37 + effect.id.charCodeAt(i)) % 9973;
    }
    return createBurstSeeds(NOBLE_PARTICLE_COUNT, NOBLE_TRAIL_COUNT, hash);
  }, [effect.id]);

  const startPos = useMemo<[number, number, number]>(
    () => [effect.from[0], effect.from[1] + 0.01, effect.from[2]],
    [effect.from],
  );

  const { materials, faceMat, glintTex } = useMemo(() => {
    const tex = getNobleTextureV2(effect.noble);
    const pbr = getNoblePbrMapsV2();
    const fMat = applyCrispMapLodBias(
      new THREE.MeshStandardMaterial({
        map: tex,
        roughnessMap: pbr.roughnessMap,
        metalnessMap: pbr.metalnessMap,
        bumpMap: pbr.bumpMap,
        bumpScale: 0.0045,
        roughness: 1.0,
        metalness: 1.0,
        envMapIntensity: 1.25,
        transparent: true,
        opacity: 1,
      }),
    );
    const gTex = getGlintSweepTexture().clone();
    gTex.needsUpdate = true;
    return {
      faceMat: fMat,
      materials: [fMat, sharedGoldEdgeMat] as THREE.Material[],
      glintTex: gTex,
    };
  }, [effect.noble]);

  const firstRenderedAtRef = useRef<number | null>(null);
  const rebasedClockRef = useRef(false);

  useEffect(() => {
    glintTex.needsUpdate = true;
    faceMat.needsUpdate = true;
    return () => {
      faceMat.dispose();
      glintTex.dispose();
    };
  }, [faceMat, glintTex]);

  // Guarantee frameloop="demand" stays awake for the full noble flight (even when observer is hands-off)
  useEffect(() => {
    if (effect.pendingReveal) return;
    firstRenderedAtRef.current = null;
    rebasedClockRef.current = false;
    const scale = Math.max(0.05, useGameStore.getState().vfxTimeScale);
    const holdMs = Math.ceil(
      (effect.startDelayMs + NOBLE_VISIT_FLIGHT_MS + 650) / scale,
    );
    requestRenderFrame(holdMs);
  }, [effect.id, effect.createdAt, effect.startDelayMs, effect.pendingReveal]);

  useEffect(() => {
    const mesh = particlesRef.current;
    if (!mesh) return;
    const paleGold = new THREE.Color('#fff2c8');
    const antiqueGold = new THREE.Color('#f0c050');
    for (let i = 0; i < seeds.length; i++) {
      scratchColor.copy(i % 2 === 0 ? paleGold : antiqueGold);
      mesh.setColorAt(i, scratchColor);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [seeds]);

  const ringTex = useMemo(() => getFiligreeRingTexture(), []);
  const sunburstTex = useMemo(() => getRoyalStarburstTexture(), []);
  const sparkleTex = useMemo(() => getSparkleMoteTexture(), []);
  const shadowTex = useMemo(() => getSoftRectShadowTexture('lifted'), []);

  useFrame(({ camera, size }) => {
    const storeState = useGameStore.getState();
    const scaleTime = storeState.vfxTimeScale;
    const now = performance.now();
    const isHidden = typeof document !== 'undefined' && document.hidden === true;

    // If this noble arrived while the tab was hidden, hold it visibly in its original slot
    // without advancing the flight clock until the user switches back.
    if (effect.pendingReveal || isHidden) {
      const plaque = plaqueGroupRef.current;
      if (plaque) {
        plaque.visible = true;
        plaque.position.set(startPos[0], startPos[1], startPos[2]);
        plaque.scale.set(1, 1, 1);
        plaque.rotation.set(0, 0, 0);
        faceMat.opacity = 1;
      }
      return;
    }

    // macOS window occlusion / first-frame stall protection: if rAF was throttled while
    // another app covered the browser, anchor frame 0 to the first visible frame so the
    // user sees the ENTIRE coronation instead of jumping straight to the end!
    let effectiveCreatedAt = effect.createdAt;
    let effectiveDelayMs = effect.startDelayMs;
    if (firstRenderedAtRef.current === null) {
      firstRenderedAtRef.current = now;
      if (now - effect.createdAt > 420 && !rebasedClockRef.current) {
        rebasedClockRef.current = true;
        effectiveCreatedAt = now;
        effectiveDelayMs = 0;
        queueMicrotask(() => {
          useGameStore.getState().rebaseNobleEffectClock(effect.id, now);
        });
      }
    } else if (rebasedClockRef.current && firstRenderedAtRef.current > effect.createdAt) {
      effectiveCreatedAt = firstRenderedAtRef.current;
      effectiveDelayMs = 0;
    }

    const rawElapsed = ((now - effectiveCreatedAt) / 1000) * scaleTime;
    const delaySec = effectiveDelayMs / 1000;
    const elapsed = rawElapsed - delaySec;
    const totalDur = NOBLE_VISIT_FLIGHT_MS / 1000;

    // Choreographed timeline (seconds relative to delaySec):
    //  -delaySec -> 0.00 : Anticipation charge right in the noble's original slot (no premature vanish!)
    //   0.00 -> 0.46     : Royal ascent from top-row slot to camera-centered showcase
    //   0.46 -> 1.16     : Ceremonial hover + rotating 24k halos + directional comet preview toward recipient
    //   1.16 -> 1.86     : Full-visibility sweeping swoop directly onto recipient's exact live HUD seat
    //   1.76 -> 2.12     : Arrival golden seal burst on recipient seat & gentle trail dissolve
    const ascendEnd = 0.46;
    const hoverEnd = 1.16;
    const landEnd = 1.86;

    const plaque = plaqueGroupRef.current;
    const shadow = shadowRef.current;
    const shadowMat = shadowMatRef.current;
    const originRing = originRingRef.current;
    const originRingMat = originRingMatRef.current;
    const arrivalRing = arrivalRingRef.current;
    const arrivalRingMat = arrivalRingMatRef.current;
    const sunburst = sunburstRef.current;
    const sunburstMat = sunburstMatRef.current;
    const haloA = haloRingARef.current;
    const haloAMat = haloRingAMatRef.current;
    const haloB = haloRingBRef.current;
    const haloBMat = haloRingBMatRef.current;
    const glint = glintRef.current;
    const glintMat = glintMatRef.current;
    const royalLight = royalLightRef.current;
    const particles = particlesRef.current;

    if (elapsed >= totalDur + 0.3) {
      if (plaque) plaque.visible = false;
      if (shadow) shadow.visible = false;
      if (originRing) originRing.visible = false;
      if (arrivalRing) arrivalRing.visible = false;
      if (sunburst) sunburst.visible = false;
      if (haloA) haloA.visible = false;
      if (haloB) haloB.visible = false;
      if (royalLight) royalLight.intensity = 0;
      if (particles) particles.visible = false;
      return;
    }

    // Resolve exact live 3D destination by unprojecting the recipient's real DOM seat coordinates
    scratchStart.set(startPos[0], startPos[1], startPos[2]);
    const camDist = Math.max(6.5, camera.position.distanceTo(scratchBoardCenter));
    const flightPlaneDist = THREE.MathUtils.clamp(camDist * 0.76, 5.4, 19.0);
    const seatPt = getPlayerSeatScreenPoint(effect.playerId);

    let seatNdcX = 0;
    let seatNdcY = effect.playerIndex === 0 ? -0.82 : 0.82;
    if (seatPt) {
      seatNdcX = THREE.MathUtils.clamp(
        (seatPt.x / Math.max(1, size.width)) * 2 - 1,
        -0.96,
        0.96,
      );
      seatNdcY = THREE.MathUtils.clamp(
        -(seatPt.y / Math.max(1, size.height)) * 2 + 1,
        -0.94,
        0.94,
      );
      scratchNdc.set(seatNdcX, seatNdcY, 0.5).unproject(camera);
      scratchDir.copy(scratchNdc).sub(camera.position).normalize();
      scratchTarget.copy(camera.position).addScaledVector(scratchDir, flightPlaneDist);
    } else {
      scratchTarget.set(effect.to[0], effect.to[1] + 0.45, effect.to[2]);
    }

    // Camera-centered showcase apex biased gently (14%) toward the recipient's seat direction
    const apexNdcX = seatNdcX * 0.14;
    const apexNdcY = THREE.MathUtils.clamp(0.02 + seatNdcY * 0.1, -0.14, 0.14);
    scratchNdc.set(apexNdcX, apexNdcY, 0.5).unproject(camera);
    scratchDir.copy(scratchNdc).sub(camera.position).normalize();
    scratchApex.copy(camera.position).addScaledVector(scratchDir, flightPlaneDist);

    // Graceful outward-bowed control point for the final swoop into the recipient's seat
    scratchCtrl.lerpVectors(scratchApex, scratchTarget, 0.46);
    scratchCtrl.y += 0.55;
    if (Math.abs(seatNdcX) < 0.25) {
      // Top or bottom seat: subtle lateral S-arc so the flight reads dynamically against vertical columns
      scratchCtrl.x += (effect.from[0] >= 0 ? 0.55 : -0.55);
    }

    // Gentle forward tilt in classic/dramatic perspectives so the portrait always faces the viewer
    const camPolar = Math.atan2(
      Math.hypot(camera.position.x, camera.position.z - 0.11),
      Math.max(0.2, camera.position.y),
    );
    const viewerTiltX = camPolar * 0.42;

    // 1. Physical 3D Noble Plaque Choreography
    let showcaseEnvelope = 0;
    if (plaque) {
      if (elapsed < 0) {
        // Phase A: Grounded anticipation charge right in original slot while card purchase completes
        const chargeU = delaySec > 0 ? THREE.MathUtils.clamp(rawElapsed / delaySec, 0, 1) : 1;
        const pulse = Math.sin(chargeU * Math.PI);
        plaque.visible = true;
        plaque.position.set(
          scratchStart.x,
          scratchStart.y + chargeU * 0.09 + pulse * 0.04,
          scratchStart.z,
        );
        const s = 1.0 + chargeU * 0.06 + pulse * 0.03;
        plaque.scale.set(s, 1, s);
        plaque.rotation.set(chargeU * 0.06, 0, 0);
        faceMat.opacity = 1;
        showcaseEnvelope = chargeU * 0.18;
      } else if (elapsed < landEnd) {
        plaque.visible = true;

        if (elapsed < ascendEnd) {
          const u = THREE.MathUtils.clamp(elapsed / ascendEnd, 0, 1);
          const easeOut = 1 - Math.pow(1 - u, 3);
          plaque.position.set(
            THREE.MathUtils.lerp(scratchStart.x, scratchApex.x, easeOut),
            THREE.MathUtils.lerp(scratchStart.y, scratchApex.y, easeOut) +
              Math.sin(u * Math.PI) * 0.36,
            THREE.MathUtils.lerp(scratchStart.z, scratchApex.z, easeOut),
          );
          const s = THREE.MathUtils.lerp(1.06, 1.38, easeOut);
          plaque.scale.set(s, 1, s);
          plaque.rotation.set(
            viewerTiltX * easeOut + Math.sin(u * Math.PI) * 0.12,
            Math.sin(u * Math.PI) * (seatNdcX >= 0 ? -0.07 : 0.07),
            Math.sin(u * Math.PI) * (seatNdcX >= 0 ? -0.04 : 0.04),
          );
          faceMat.opacity = 1;
          showcaseEnvelope = THREE.MathUtils.lerp(0.18, 1.0, THREE.MathUtils.smoothstep(u, 0.15, 0.95));
        } else if (elapsed < hoverEnd) {
          const u = THREE.MathUtils.clamp(
            (elapsed - ascendEnd) / (hoverEnd - ascendEnd),
            0,
            1,
          );
          const breath = Math.sin(u * Math.PI * 2) * 0.035;
          // In the final 35% of showcase hover, gently lean & drift toward recipient seat to telegraph target
          const telegraph = THREE.MathUtils.smoothstep(u, 0.62, 1.0);
          plaque.position.set(
            THREE.MathUtils.lerp(scratchApex.x, scratchTarget.x, telegraph * 0.06),
            scratchApex.y + breath,
            THREE.MathUtils.lerp(scratchApex.z, scratchTarget.z, telegraph * 0.06),
          );
          const s = 1.38 + Math.sin(u * Math.PI) * 0.045;
          plaque.scale.set(s, 1, s);
          plaque.rotation.set(
            viewerTiltX + Math.sin(u * Math.PI * 1.5) * 0.03,
            -seatNdcX * 0.09 * telegraph,
            -seatNdcX * 0.08 * telegraph,
          );
          faceMat.opacity = 1;
          showcaseEnvelope = 1;
        } else {
          // Phase D: Full-visibility sweeping procession flight straight into recipient's HUD seat
          const u = THREE.MathUtils.clamp(
            (elapsed - hoverEnd) / (landEnd - hoverEnd),
            0,
            1,
          );
          const flyT = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
          evalQuadBezierVec(
            scratchApex,
            scratchCtrl,
            scratchTarget,
            flyT,
            scratchVecC,
          );
          plaque.position.copy(scratchVecC);
          // Stay boldly readable until the final 12% right ON TOP of the recipient's seat
          const baseScale = THREE.MathUtils.lerp(1.38, 0.56, Math.pow(u, 1.15));
          const tuckScale =
            u > 0.88 ? THREE.MathUtils.lerp(1, 0.34, (u - 0.88) / 0.12) : 1;
          const s = baseScale * tuckScale;
          plaque.scale.set(s, Math.max(0.35, tuckScale), s);
          const bankZ =
            THREE.MathUtils.clamp(-seatNdcX * 0.34, -0.34, 0.34) *
            Math.sin(u * Math.PI);
          plaque.rotation.set(
            viewerTiltX + THREE.MathUtils.lerp(0.02, 0.18, u),
            bankZ * 0.28,
            bankZ,
          );
          faceMat.opacity =
            u > 0.88 ? THREE.MathUtils.clamp((1 - u) / 0.12, 0, 1) : 1;
          showcaseEnvelope = 1 - THREE.MathUtils.smoothstep(u, 0.0, 0.36);
        }

        // Majestic gold-leaf specular sweep across the Noble oil portrait
        if (glint && glintMat) {
          const gU = THREE.MathUtils.clamp((elapsed - 0.32) / 0.68, 0, 1);
          if (gU > 0 && gU < 1) {
            glint.visible = true;
            const sweep = THREE.MathUtils.lerp(-0.95, 0.95, gU);
            glintTex.offset.set(sweep, -sweep * 0.65);
            glintMat.opacity = Math.sin(gU * Math.PI) * 0.9;
          } else {
            glint.visible = false;
          }
        }

        // Grounded soft penumbra shadow beneath the plaque while over the table
        if (shadow && shadowMat) {
          const lift = Math.max(0, plaque.position.y - 0.04);
          const onTableFade =
            (1 - THREE.MathUtils.smoothstep(Math.abs(plaque.position.z), 3.3, 4.7)) *
            (1 - THREE.MathUtils.smoothstep(Math.abs(plaque.position.x), 5.2, 6.8));
          const sScale = 1.05 + lift * 0.28;
          shadow.visible = onTableFade > 0.02;
          shadow.position.set(
            plaque.position.x + lift * 0.18,
            0.0145,
            plaque.position.z + lift * 0.24,
          );
          shadow.scale.set(sScale, sScale, 1);
          shadowMat.opacity =
            THREE.MathUtils.clamp(0.42 - lift * 0.07, 0.1, 0.38) *
            onTableFade *
            faceMat.opacity;
        }
      } else {
        plaque.visible = false;
        if (shadow) shadow.visible = false;
      }
    }

    // 2. Origin Slot Golden Summoning Seal (pulses during anticipation, expands cleanly on lift-off)
    if (originRing && originRingMat) {
      if (elapsed < 0) {
        const chargeU = delaySec > 0 ? THREE.MathUtils.clamp(rawElapsed / delaySec, 0, 1) : 1;
        originRing.visible = true;
        const s = 1.18 + Math.sin(chargeU * Math.PI * 2) * 0.12;
        originRing.scale.set(s, s, 1);
        originRing.rotation.z = chargeU * 0.4;
        originRingMat.opacity = 0.45 + chargeU * 0.45;
      } else {
        const rU = THREE.MathUtils.clamp(elapsed / 0.82, 0, 1);
        if (rU < 1) {
          const easeOut = 1 - Math.pow(1 - rU, 3);
          const s = THREE.MathUtils.lerp(1.15, 3.25, easeOut);
          originRing.visible = true;
          originRing.scale.set(s, s, 1);
          originRing.rotation.z = 0.4 + easeOut * 0.56;
          originRingMat.opacity = (1 - rU) * (1 - rU) * 0.92;
        } else {
          originRing.visible = false;
        }
      }
    }

    // 2B. Destination Seat Arrival Filigree Shockwave (blooms dead-center on recipient seat at impact!)
    if (arrivalRing && arrivalRingMat) {
      const aU = THREE.MathUtils.clamp((elapsed - (landEnd - 0.12)) / 0.42, 0, 1);
      if (aU > 0 && aU < 1) {
        const easeOut = 1 - Math.pow(1 - aU, 3);
        arrivalRing.visible = true;
        arrivalRing.position.copy(scratchTarget);
        arrivalRing.quaternion.copy(camera.quaternion);
        const s = THREE.MathUtils.lerp(0.62, 2.75, easeOut);
        arrivalRing.scale.set(s, s, 1);
        arrivalRing.rotateZ(easeOut * 0.72);
        arrivalRingMat.opacity = Math.sin(aU * Math.PI) * 0.92;
      } else {
        arrivalRing.visible = false;
      }
    }

    // 3. Center-Stage Coronation Starburst & Counter-Rotating 24k Filigree Halos
    if (sunburst && sunburstMat && plaque) {
      const visible = elapsed >= 0 && showcaseEnvelope > 0.01;
      sunburst.visible = visible;
      if (visible) {
        sunburst.position.set(
          plaque.position.x,
          plaque.position.y - 0.14,
          plaque.position.z,
        );
        sunburst.rotation.set(-Math.PI / 2 + viewerTiltX, 0, elapsed * 0.22);
        const s = 3.0 + showcaseEnvelope * 1.1;
        sunburst.scale.set(s, s, 1);
        sunburstMat.opacity = showcaseEnvelope * 0.65;
      }
    }
    if (haloA && haloAMat && plaque) {
      const visible = elapsed >= 0 && showcaseEnvelope > 0.01;
      haloA.visible = visible;
      if (visible) {
        haloA.position.set(
          plaque.position.x,
          plaque.position.y - 0.11,
          plaque.position.z,
        );
        haloA.rotation.set(-Math.PI / 2 + viewerTiltX, 0, elapsed * 0.32);
        const s = 2.0 + showcaseEnvelope * 0.68;
        haloA.scale.set(s, s, 1);
        haloAMat.opacity = showcaseEnvelope * 0.74;
      }
    }
    if (haloB && haloBMat && plaque) {
      const visible = elapsed >= 0 && showcaseEnvelope > 0.01;
      haloB.visible = visible;
      if (visible) {
        haloB.position.set(
          plaque.position.x,
          plaque.position.y - 0.12,
          plaque.position.z,
        );
        haloB.rotation.set(-Math.PI / 2 + viewerTiltX, 0, -elapsed * 0.24);
        const s = 2.5 + showcaseEnvelope * 0.8;
        haloB.scale.set(s, s, 1);
        haloBMat.opacity = showcaseEnvelope * 0.46;
      }
    }

    // 4. Warm Dynamic Gallery Candlelight Bloom illuminating brass bevels & wool table below
    if (royalLight && plaque) {
      royalLight.position.set(
        plaque.position.x,
        plaque.position.y - 0.5,
        plaque.position.z,
      );
      royalLight.intensity = showcaseEnvelope * 4.2;
    }

    // 5. Orbiting Sunlit Gold-Leaf Embers + Directional Guiding Comet Stream into Recipient Seat
    if (particles && plaque) {
      particles.visible = true;
      for (let i = 0; i < seeds.length; i++) {
        const sd = seeds[i];
        if (!sd.isTrail) {
          // Orbital gold-leaf embers blooming around the crowned plaque during showcase
          const pStart = 0.14 + sd.delay * 2.0;
          const pLife = 1.15 + sd.life * 0.55;
          const u = (elapsed - pStart) / pLife;
          if (u <= 0 || u >= 1) {
            scratchDummy.scale.set(0, 0, 0);
            scratchDummy.updateMatrix();
            particles.setMatrixAt(i, scratchDummy.matrix);
            continue;
          }
          const orbitAng = sd.angle + u * 1.45;
          const orbitRad = 0.82 + Math.sin(u * Math.PI) * (0.9 * sd.speedXZ);
          const anchorX = THREE.MathUtils.lerp(
            scratchApex.x,
            plaque.position.x,
            0.35,
          );
          const anchorZ = THREE.MathUtils.lerp(
            scratchApex.z,
            plaque.position.z,
            0.35,
          );
          scratchDummy.position.set(
            anchorX + Math.cos(orbitAng) * orbitRad,
            scratchApex.y - 0.2 + u * 0.85 * sd.speedY,
            anchorZ + Math.sin(orbitAng) * orbitRad,
          );
          scratchDummy.quaternion.copy(camera.quaternion);
          scratchDummy.rotateZ(sd.spin * Math.max(0, elapsed));
          const twinkle =
            Math.sin(u * Math.PI) *
            (0.68 + 0.32 * Math.sin(Math.max(0, elapsed) * 16 + i * 1.9));
          const sz = sd.size * 1.18 * twinkle;
          scratchDummy.scale.set(sz, sz, sz);
          scratchDummy.updateMatrix();
          particles.setMatrixAt(i, scratchDummy.matrix);
        } else {
          // Guiding comet ribbon: first 8 motes launch early (0.88s) to telegraph direction toward seat,
          // remaining 20 motes trail densely behind the flying plaque straight into recipient's HUD seat!
          const isLeadGuide = i % 4 === 0;
          const spawnAt = isLeadGuide
            ? hoverEnd - 0.26 + sd.trailU * 0.52
            : hoverEnd + sd.trailU * (landEnd - hoverEnd) * 0.94;
          const age = elapsed - spawnAt;
          const trailLife = isLeadGuide ? 0.52 : 0.46;
          const u = age / trailLife;
          if (u <= 0 || u >= 1) {
            scratchDummy.scale.set(0, 0, 0);
            scratchDummy.updateMatrix();
            particles.setMatrixAt(i, scratchDummy.matrix);
            continue;
          }
          const pathT = isLeadGuide
            ? THREE.MathUtils.clamp(sd.trailU * 0.65 + u * 0.45, 0, 1)
            : sd.trailU;
          const curveT =
            pathT < 0.5
              ? 2 * pathT * pathT
              : 1 - Math.pow(-2 * pathT + 2, 2) / 2;
          evalQuadBezierVec(
            scratchApex,
            scratchCtrl,
            scratchTarget,
            curveT,
            scratchVecB,
          );
          scratchDummy.position.set(
            scratchVecB.x + sd.trailSpreadX * (isLeadGuide ? 0.45 : 1.15) * u,
            scratchVecB.y + 0.16 * u,
            scratchVecB.z + sd.trailSpreadZ * (isLeadGuide ? 0.45 : 1.15) * u,
          );
          scratchDummy.quaternion.copy(camera.quaternion);
          scratchDummy.rotateZ(sd.spin * age);
          const sz = sd.size * (isLeadGuide ? 1.15 : 1.08) * Math.sin(u * Math.PI);
          scratchDummy.scale.set(sz, sz, sz);
          scratchDummy.updateMatrix();
          particles.setMatrixAt(i, scratchDummy.matrix);
        }
      }
      particles.instanceMatrix.needsUpdate = true;
    }

    requestRenderFrame();
  });

  return (
    <group>
      {/* Dynamic soft penumbra shadow on wool felt */}
      <mesh
        ref={shadowRef}
        position={[effect.from[0], 0.0145, effect.from[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
        raycast={() => null}
      >
        <planeGeometry args={[NOBLE_SIZE / 0.46, NOBLE_SIZE / 0.46]} />
        <meshBasicMaterial
          ref={shadowMatRef}
          map={shadowTex}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>

      {/* Departure filigree shockwave on top-row felt */}
      <mesh
        ref={originRingRef}
        visible={false}
        position={[effect.from[0], 0.02, effect.from[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={sharedRingPlaneGeo}
        renderOrder={3}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={originRingMatRef}
          map={ringTex}
          color="#ffe294"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Arrival filigree impact shockwave directly on the recipient's HUD seat */}
      <mesh
        ref={arrivalRingRef}
        visible={false}
        geometry={sharedRingPlaneGeo}
        renderOrder={9}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={arrivalRingMatRef}
          map={ringTex}
          color="#ffeaad"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          depthTest={false}
        />
      </mesh>

      {/* Center-stage rotating coronation sunburst & double filigree rings */}
      <mesh
        ref={sunburstRef}
        visible={false}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={sharedRingPlaneGeo}
        renderOrder={4}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={sunburstMatRef}
          map={sunburstTex}
          color="#ffe8aa"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh
        ref={haloRingARef}
        visible={false}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={sharedRingPlaneGeo}
        renderOrder={4}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={haloRingAMatRef}
          map={ringTex}
          color="#fae098"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh
        ref={haloRingBRef}
        visible={false}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={sharedRingPlaneGeo}
        renderOrder={4}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={haloRingBMatRef}
          map={ringTex}
          color="#e5b84d"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Dynamic warm candlelight glow casting genuine gold sheen onto the table */}
      <pointLight
        ref={royalLightRef}
        color="#ffe29c"
        intensity={0}
        distance={8.5}
        decay={2}
      />

      {/* Physical 3D Noble Plaque + sweeping gilded glint */}
      <group ref={plaqueGroupRef} position={startPos} raycast={() => null}>
        <mesh
          geometry={sharedRoundedNobleGeo}
          material={materials}
          renderOrder={6}
        />
        <mesh
          ref={glintRef}
          visible={false}
          position={[0, NOBLE_THICKNESS * 0.5 + 0.005, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={sharedNobleGlintGeo}
          renderOrder={7}
        >
          <meshBasicMaterial
            ref={glintMatRef}
            map={glintTex}
            color="#fff6d8"
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* Single-draw-call instanced orbiting gold-leaf embers + directional procession stream */}
      <instancedMesh
        ref={particlesRef}
        args={[sharedSparkleGeo, undefined, NOBLE_PARTICLE_COUNT]}
        frustumCulled={false}
        renderOrder={8}
        raycast={() => null}
      >
        <meshBasicMaterial
          map={sparkleTex}
          transparent
          opacity={0.96}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Root Mount: Zero meshes & zero frame callbacks when idle
// ---------------------------------------------------------------------------

export function CelebrationEffects() {
  const cardEffects = useGameStore((s) => s.cardPurchaseEffects);
  const nobleEffects = useGameStore((s) => s.nobleVisitEffects);
  const vfxTimeScale = useGameStore((s) => s.vfxTimeScale);
  const pruneExpiredCelebrations = useGameStore(
    (s) => s.pruneExpiredCelebrations,
  );

  useEffect(() => {
    if (cardEffects.length === 0 && nobleEffects.length === 0) return;
    const now = performance.now();
    const scale = Math.max(0.05, vfxTimeScale);
    const activeNobles = nobleEffects.filter((n) => !n.pendingReveal);
    const maxNobleWait =
      activeNobles.length > 0
        ? Math.max(
            ...activeNobles.map((n) => {
              const totalMs = Math.ceil(
                (n.startDelayMs + NOBLE_VISIT_FLIGHT_MS + 1100) / scale,
              );
              return Math.max(120, Math.ceil(n.createdAt + totalMs - now));
            }),
          )
        : 0;
    const maxCardWait =
      cardEffects.length > 0
        ? Math.max(
            ...cardEffects.map((c) => {
              const totalMs = Math.ceil((CARD_PURCHASE_FLIGHT_MS + 900) / scale);
              return Math.max(120, Math.ceil(c.createdAt + totalMs - now));
            }),
          )
        : 0;
    const maxWait = Math.max(maxNobleWait, maxCardWait);
    if (maxWait <= 0) return;

    requestRenderFrame(Math.min(maxWait, 4200));
    const timer = setTimeout(() => {
      pruneExpiredCelebrations();
    }, maxWait);
    return () => clearTimeout(timer);
  }, [cardEffects, nobleEffects, vfxTimeScale, pruneExpiredCelebrations]);

  if (cardEffects.length === 0 && nobleEffects.length === 0) {
    return null;
  }

  return (
    <group>
      {cardEffects.map((ef) => (
        <PurchasedCardVfx key={ef.id} effect={ef} />
      ))}
      {nobleEffects.map((ef) => (
        <NobleCoronationVfx key={ef.id} effect={ef} />
      ))}
    </group>
  );
}
