import { Suspense, useEffect, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CardTier } from '../game-core';
import { useGameStore } from '../store/useGameStore';
import { CameraRig } from './CameraRig';
import { CardMesh } from './CardMesh';
import { CelebrationEffects } from './CelebrationEffects';
import { DeckStack } from './DeckStack';
import { FlyingTokens } from './FlyingTokens';
import { NobleTileMesh } from './NobleTileMesh';
import { PerfTelemetryBridge } from './perfMonitor';
import {
  attachSceneRenderer,
  detachSceneRenderer,
  isRenderHoldActive,
  markShadowsDirty,
  requestRenderFrame,
} from './renderScheduler';
import { TokenBank } from './TokenBank';
import { computeSafeCanvasDpr, getGpuProfile } from './gpuProfile';
import { getCarpetMaterialMaps } from './textures/textureFactory';
import {
  FRAME_BASE_Y,
  PARTITION_RAIL_X,
  TABLE_CENTER_X,
  TABLE_CENTER_Z,
  getAntiqueWoodMaps,
  getForgedAntiqueBrassMaps,
  getRoundedCarpetTrimOverlayTexture,
  sharedBrassBezelGeo,
  sharedCarpetTrimGeo,
  sharedClassicalWoodFrameGeo,
  sharedMergedCornerRivetsGeo,
  sharedMergedForgedBrassGeo,
  sharedMergedPartitionBrassGeo,
  sharedPartitionRailGeo,
  sharedRoundedCarpetGeo,
  sharedWalnutApronGeo,
} from './textures/tableTextures';

/**
 * Single curated Renaissance gallery lighting rig calibrated for optimal clarity across
 * woven emerald wool, antique walnut grain, oil-painted cards, and faceted gemstones.
 * Fixed optimal overhead chandelier eliminates wasted per-pixel pointermove WebGL redraws.
 */
function SceneLighting({ shadowMapSize }: { shadowMapSize: 1024 | 512 }) {
  return (
    <>
      {/* Industry-standard museum copy-stand 45° anti-glare dual-side directional + soft sky/table rig.
          Zero overhead point lights -> 100% spatially uniform exposure from top-left noble to bottom-right
          chip, with specular reflections exiting cleanly OUTSIDE all 3 camera presets (top/classic/dramatic).
          Static directional shadow map is baked ONCE on boot (only static table woodwork casts shadows). */}
      <hemisphereLight args={['#f7f9fe', '#33281d', 1.02]} />
      <directionalLight
        position={[-9.5, 10.6, 2.6]}
        intensity={2.15}
        color="#fff9ef"
        castShadow
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-camera-left={-8.4}
        shadow-camera-right={8.4}
        shadow-camera-top={5.4}
        shadow-camera-bottom={-5.4}
        shadow-camera-near={4}
        shadow-camera-far={28}
        shadow-bias={-0.00018}
        shadow-normalBias={0.025}
      />
      <directionalLight
        position={[9.8, 10.2, 2.8]}
        intensity={0.98}
        color="#edf4ff"
      />
    </>
  );
}

/**
 * Coordinates ultra-lean demand-loop wakeups strictly for genuine 3D tabletop transitions
 * (initial deal, camera presets, board/token mutations, active VFX) — ZERO renders on idle
 * or HUD-only interactions (volume sliders, modals, thinking with affordable cards).
 */
function RenderDemandDriver() {
  const { gl, invalidate } = useThree();
  const dealBatchId = useGameStore((s) => s.dealBatchId);

  useEffect(() => {
    attachSceneRenderer(gl, invalidate);
    // Bake static woodwork directional shadow map ONCE on mount + wake initial deal cascade
    markShadowsDirty(260);
    requestRenderFrame(1550);

    const onWheel = () => requestRenderFrame(240);
    const onResize = () => requestRenderFrame(180);

    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });

    let prevSeq = useGameStore.getState().game.seq;
    let prevStaged = useGameStore.getState().stagedTokens;
    let prevInspected = useGameStore.getState().inspected;
    let prevPreset = useGameStore.getState().cameraPreset;
    let prevFlying = useGameStore.getState().flyingTokens;
    let prevCardsVfx = useGameStore.getState().cardPurchaseEffects;
    let prevNoblesVfx = useGameStore.getState().nobleVisitEffects;

    const unsubStore = useGameStore.subscribe((state) => {
      const changed3d =
        state.game.seq !== prevSeq ||
        state.stagedTokens !== prevStaged ||
        state.inspected !== prevInspected ||
        state.cameraPreset !== prevPreset ||
        state.flyingTokens !== prevFlying ||
        state.cardPurchaseEffects !== prevCardsVfx ||
        state.nobleVisitEffects !== prevNoblesVfx;

      if (!changed3d) return;

      prevSeq = state.game.seq;
      prevStaged = state.stagedTokens;
      prevInspected = state.inspected;
      prevPreset = state.cameraPreset;
      prevFlying = state.flyingTokens;
      prevCardsVfx = state.cardPurchaseEffects;
      prevNoblesVfx = state.nobleVisitEffects;

      requestRenderFrame(260);
    });

    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
      unsubStore();
      detachSceneRenderer(gl);
    };
  }, [gl, invalidate]);

  useEffect(() => {
    requestRenderFrame(1550);
  }, [dealBatchId]);

  useFrame(() => {
    if (isRenderHoldActive()) {
      invalidate();
    }
  });

  return null;
}

let cachedParlorBackdropTex: THREE.CanvasTexture | null = null;

function getParlorBackdropTexture(): THREE.CanvasTexture {
  if (cachedParlorBackdropTex) return cachedParlorBackdropTex;
  const w = 512;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Rich deep mahogany parlor surface with warm hearth glow and high contrast (zero milky haze)
  const grad = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    w * 0.08,
    w * 0.5,
    h * 0.5,
    w * 0.62,
  );
  grad.addColorStop(0.0, '#2c2017');
  grad.addColorStop(0.45, '#1d150f');
  grad.addColorStop(0.78, '#130e0a');
  grad.addColorStop(1.0, '#0c0907');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle dark-walnut wood grain sheen across the parlor desk
  ctx.strokeStyle = 'rgba(210, 170, 112, 0.036)';
  ctx.lineWidth = 1;
  for (let y = 10; y < h; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Subtle inlaid antique-brass desk runner rails extending horizontally beneath the gaming table
  // to visually anchor the Left & Right merchant consoles onto the same continuous salon surface
  const runnerTop = h * 0.305;
  const runnerBot = h * 0.695;
  const runnerGrad = ctx.createLinearGradient(0, 0, w, 0);
  runnerGrad.addColorStop(0.0, 'rgba(214, 184, 115, 0.03)');
  runnerGrad.addColorStop(0.18, 'rgba(214, 184, 115, 0.12)');
  runnerGrad.addColorStop(0.5, 'rgba(214, 184, 115, 0.04)');
  runnerGrad.addColorStop(0.82, 'rgba(214, 184, 115, 0.12)');
  runnerGrad.addColorStop(1.0, 'rgba(214, 184, 115, 0.03)');
  ctx.strokeStyle = runnerGrad;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, runnerTop);
  ctx.lineTo(w, runnerTop);
  ctx.moveTo(0, runnerBot);
  ctx.lineTo(w, runnerBot);
  ctx.stroke();

  // Deep grounded table drop-shadow aura
  const tableShadow = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    w * 0.14,
    w * 0.5,
    h * 0.5,
    w * 0.34,
  );
  tableShadow.addColorStop(0, 'rgba(0, 0, 0, 0.66)');
  tableShadow.addColorStop(0.72, 'rgba(0, 0, 0, 0.28)');
  tableShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = tableShadow;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  cachedParlorBackdropTex = tex;
  return tex;
}

const sharedAntiqueRivetMat = new THREE.MeshStandardMaterial({
  color: '#f2d588',
  roughness: 0.22,
  metalness: 0.94,
  envMapIntensity: 1.65,
});

function LuxuryTable() {
  const carpet = useMemo(() => getCarpetMaterialMaps(12, 7), []);
  const antiqueWood = useMemo(() => getAntiqueWoodMaps(), []);
  const forgedBrass = useMemo(() => getForgedAntiqueBrassMaps(), []);
  const forgedBrassMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#f0d792',
        map: forgedBrass.albedoMap,
        roughnessMap: forgedBrass.roughnessMap,
        metalnessMap: forgedBrass.metalnessMap,
        bumpMap: forgedBrass.bumpMap,
        bumpScale: 0.0085,
        roughness: 0.96,
        metalness: 1.0,
        envMapIntensity: 1.75,
      }),
    [forgedBrass],
  );
  useEffect(() => () => forgedBrassMat.dispose(), [forgedBrassMat]);
  const trimOverlayTex = useMemo(() => getRoundedCarpetTrimOverlayTexture(), []);
  const carpetNormalScale = useMemo(() => new THREE.Vector2(1.25, 1.25), []);
  const woodNormalScale = useMemo(() => new THREE.Vector2(1.45, 1.45), []);
  const apronNormalScale = useMemo(() => new THREE.Vector2(1.25, 1.25), []);
  const inspectTarget = useGameStore((s) => s.inspectTarget);

  const parlorBackdropTex = useMemo(() => getParlorBackdropTexture(), []);

  return (
    <group
      onClick={(e) => {
        e.stopPropagation();
        inspectTarget(null);
      }}
    >
      {/* Extended warm candlelit Florentine parlor surround surface (baked drop-shadow aura; no shadow-map lookup) */}
      <mesh
        position={[TABLE_CENTER_X, -0.39, TABLE_CENTER_Z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[38, 28]} />
        <meshStandardMaterial
          map={parlorBackdropTex}
          roughness={0.96}
          metalness={0.0}
          envMapIntensity={0.08}
        />
      </mesh>

      {/* Lower recessed antique hardwood table apron / skirt */}
      <mesh
        position={[TABLE_CENTER_X, -0.31, TABLE_CENTER_Z]}
        geometry={sharedWalnutApronGeo}
        receiveShadow
      >
        <meshStandardMaterial
          color="#967c64"
          map={antiqueWood.albedoMap}
          normalMap={antiqueWood.normalMap}
          normalScale={apronNormalScale}
          roughnessMap={antiqueWood.roughnessMap}
          roughness={0.95}
          aoMap={antiqueWood.aoMap}
          aoMapIntensity={0.9}
          metalness={0.0}
          envMapIntensity={0.42}
        />
      </mesh>

      {/* Sculpted 17th-century stepped ogee & cove antique hardwood frame with lengthwise mitered grain */}
      <mesh
        position={[TABLE_CENTER_X, FRAME_BASE_Y, TABLE_CENTER_Z]}
        geometry={sharedClassicalWoodFrameGeo}
        receiveShadow
        castShadow
      >
        <meshStandardMaterial
          color="#ccad8e"
          map={antiqueWood.albedoMap}
          normalMap={antiqueWood.normalMap}
          normalScale={woodNormalScale}
          roughnessMap={antiqueWood.roughnessMap}
          roughness={0.9}
          aoMap={antiqueWood.aoMap}
          aoMapIntensity={0.86}
          vertexColors
          metalness={0.0}
          envMapIntensity={0.54}
        />
      </mesh>

      {/* Merged single-draw-call forged solid-brass hardware (4 corner clasps + 4 mid-rail bosses) */}
      <mesh
        geometry={sharedMergedForgedBrassGeo}
        material={forgedBrassMat}
        castShadow
        receiveShadow
      />

      {/* Merged single-draw-call turned high-polish brass corner rivets across all 4 corners */}
      <mesh
        geometry={sharedMergedCornerRivetsGeo}
        material={sharedAntiqueRivetMat}
        receiveShadow
      />

      {/* Hollow aged burnished solid-brass inner bezel molding framing the emerald wool playfield */}
      <mesh
        position={[TABLE_CENTER_X, 0.007, TABLE_CENTER_Z]}
        geometry={sharedBrassBezelGeo}
        receiveShadow
      >
        <meshStandardMaterial
          color="#c8a04c"
          roughness={0.24}
          metalness={0.94}
          envMapIntensity={1.65}
        />
      </mesh>

      {/* Plush woven emerald-midnight wool carpet playfield with soft rounded corners */}
      <mesh
        position={[TABLE_CENTER_X, 0, TABLE_CENTER_Z]}
        geometry={sharedRoundedCarpetGeo}
        receiveShadow
      >
        <meshStandardMaterial
          color="#ecf9f4"
          map={carpet.albedoMap}
          normalMap={carpet.normalMap}
          normalScale={carpetNormalScale}
          roughnessMap={carpet.roughnessMap}
          roughness={1.0}
          metalness={0.0}
          envMapIntensity={0.14}
        />
      </mesh>

      {/* Rounded stitched antique-gold embroidery & recessed Token Bank alcove overlay
          (carpet directly 0.012u beneath already receives shadows — avoids double shadow sampling!) */}
      <mesh
        position={[TABLE_CENTER_X, 0.0122, TABLE_CENTER_Z]}
        geometry={sharedCarpetTrimGeo}
      >
        <meshStandardMaterial
          map={trimOverlayTex}
          transparent
          roughness={0.84}
          metalness={0.16}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>

      {/* Flush inlaid antique hardwood & brass architectural divider rail separating cards & token bank */}
      <mesh
        position={[PARTITION_RAIL_X, 0.019, TABLE_CENTER_Z]}
        geometry={sharedPartitionRailGeo}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial
          color="#c0a184"
          map={antiqueWood.albedoMap}
          normalMap={antiqueWood.normalMap}
          normalScale={woodNormalScale}
          roughnessMap={antiqueWood.roughnessMap}
          roughness={0.9}
          aoMap={antiqueWood.aoMap}
          aoMapIntensity={0.88}
          metalness={0.0}
          envMapIntensity={0.52}
        />
      </mesh>

      {/* Merged single-draw-call partition brass crest spline + both turned finial end-caps */}
      <mesh
        geometry={sharedMergedPartitionBrassGeo}
        receiveShadow
      >
        <meshStandardMaterial
          color="#a88846"
          roughness={0.32}
          metalness={0.9}
          envMapIntensity={1.1}
        />
      </mesh>
    </group>
  );
}

function BoardContents() {
  const board = useGameStore((s) => s.game.board);
  const decks = useGameStore((s) => s.game.decks);
  const nobles = useGameStore((s) => s.game.nobles);
  const dealBatchId = useGameStore((s) => s.dealBatchId);

  const tiers: CardTier[] = [3, 2, 1];

  return (
    <>
      <LuxuryTable />

      {/* Top row: Noble plaques */}
      {nobles.map((noble, idx) => (
        <NobleTileMesh
          key={noble.id}
          noble={noble}
          index={idx}
          total={nobles.length}
        />
      ))}

      {/* Three tiers: Decks + 4 Face-up Development Cards */}
      {tiers.map((tier) => (
        <group key={tier}>
          <DeckStack tier={tier} count={decks[tier].length} />
          {board[tier].map((card, slotIdx) =>
            card ? (
              <CardMesh
                key={`${dealBatchId}-${card.id}`}
                card={card}
                tier={tier}
                slotIndex={slotIdx}
                deckCount={decks[tier].length}
                dealBatchId={dealBatchId}
              />
            ) : null,
          )}
        </group>
      ))}

      {/* Right column: Ceramic gem & gold token stacks */}
      <TokenBank />

      {/* Transient flying chip arc animations & card/noble celebration VFX */}
      <FlyingTokens />
      <CelebrationEffects />
    </>
  );
}

const GALLERY_LIGHTFORMERS: readonly {
  intensity: number;
  color: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}[] = [
  // Whisper-soft enclosing gallery ambient ceiling & walls (prevents black-void reflection crushing)
  { intensity: 0.26, color: '#f5efe2', position: [0, 12, 0], rotation: [Math.PI / 2, 0, 0], scale: [24, 24, 1] },
  { intensity: 0.34, color: '#eadec9', position: [0, 2.8, -12], rotation: [0, 0, 0], scale: [24, 7, 1] },
  { intensity: 0.42, color: '#f0e4ce', position: [0, 2.4, 12], rotation: [0, Math.PI, 0], scale: [24, 6.5, 1] },
  // Crisp cool daylight grazing strip on left & warm antique-gold grazing kicker on right
  { intensity: 1.05, color: '#dceeff', position: [-11, 3.2, 0], rotation: [0, Math.PI / 2, 0], scale: [10, 1.8, 1] },
  { intensity: 1.25, color: '#f7d68a', position: [11, 3.0, 0], rotation: [0, -Math.PI / 2, 0], scale: [10, 1.8, 1] },
  // Grazing diagonal gallery softboxes for sculptural 3D brass clasps & faceted crystal crown bevels
  { intensity: 1.45, color: '#fff5dc', position: [9.5, 4.0, -8.5], rotation: [0.32, -Math.PI * 0.75, 0], scale: [6.5, 1.6, 1] },
  { intensity: 1.35, color: '#ffecc4', position: [-9.5, 4.0, 8.5], rotation: [-0.32, Math.PI * 0.25, 0], scale: [6.5, 1.6, 1] },
  { intensity: 1.3, color: '#e2efff', position: [-9.5, 4.0, -8.5], rotation: [0.32, Math.PI * 0.75, 0], scale: [6.0, 1.6, 1] },
  { intensity: 1.35, color: '#fce6b2', position: [9.5, 4.0, 8.5], rotation: [-0.32, -Math.PI * 0.25, 0], scale: [6.0, 1.6, 1] },
];

/**
 * Native Three.js 64px HalfFloat HDR PMREM gallery environment baker (1:1 identical to drei
 * <Environment resolution={64}> + <Lightformer>, without pulling unused EXR/RGBE/KTX2 loaders).
 */
function GalleryEnvironment() {
  const { gl, scene } = useThree();

  useEffect(() => {
    const envScene = new THREE.Scene();
    const planeGeo = new THREE.PlaneGeometry(1, 1);
    const materials: THREE.MeshBasicMaterial[] = [];

    for (const lf of GALLERY_LIGHTFORMERS) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(lf.color).multiplyScalar(lf.intensity),
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      materials.push(mat);
      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.set(...lf.position);
      mesh.rotation.set(...lf.rotation);
      mesh.scale.set(...lf.scale);
      envScene.add(mesh);
    }

    const cubeRT = new THREE.WebGLCubeRenderTarget(64, {
      type: THREE.HalfFloatType,
      generateMipmaps: false,
    });
    const cubeCam = new THREE.CubeCamera(0.1, 100, cubeRT);
    cubeCam.update(gl, envScene);

    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileCubemapShader();
    const envRT = pmrem.fromCubemap(cubeRT.texture);

    const prevEnv = scene.environment;
    scene.environment = envRT.texture;
    requestRenderFrame();

    cubeRT.dispose();
    pmrem.dispose();
    planeGeo.dispose();
    for (const m of materials) m.dispose();

    return () => {
      if (scene.environment === envRT.texture) {
        scene.environment = prevEnv;
      }
      envRT.dispose();
    };
  }, [gl, scene]);

  return null;
}

export function BoardScene() {
  const gpuProfile = useMemo(() => getGpuProfile(), []);
  const safeDpr = useMemo(() => computeSafeCanvasDpr(gpuProfile), [gpuProfile]);

  return (
    <div className="fixed inset-0 w-full h-full">
      <Canvas
        frameloop="demand"
        shadows={gpuProfile.shadowMode}
        dpr={safeDpr}
        camera={{
          fov: 38,
          near: 0.1,
          far: 110,
          position: [TABLE_CENTER_X, 14.4, 0.31],
        }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.NeutralToneMapping,
          toneMappingExposure: 1.06,
        }}
      >
        <color attach="background" args={['#110d0a']} />
        <fog attach="fog" args={['#110d0a', 54, 96]} />

        <RenderDemandDriver />
        <SceneLighting shadowMapSize={gpuProfile.shadowMapSize} />
        <PerfTelemetryBridge />
        <GalleryEnvironment />

        <Suspense fallback={null}>
          <BoardContents />
        </Suspense>

        <CameraRig />
      </Canvas>
    </div>
  );
}
