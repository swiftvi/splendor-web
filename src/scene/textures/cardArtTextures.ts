import * as THREE from 'three';
import {
  CardTier,
  DevelopmentCard,
  GEM_COLORS,
  GEM_META,
  GemColor,
  NobleTile,
} from '../../game-core';
import {
  CARD_HEIGHT,
  CARD_THICKNESS,
  CARD_WIDTH,
  NOBLE_SIZE,
  NOBLE_THICKNESS,
} from '../layout';
import {
  PbrMapSet,
  drawGemFacetNormalMap,
  drawGemIcon,
  drawGemSilhouetteMask,
} from './textureFactory';
import {
  getCardArtUrl,
  getNobleArtUrl,
  loadArtImage,
} from './artCatalog';
import { requestRenderFrame } from '../renderScheduler';
import { getGpuProfile } from '../gpuProfile';
import { onCinzelFontReady } from './fontReady';

// ============================================================================
// 1. SHARED ROUNDED-CORNER BEVELED 3D GEOMETRIES & DECK HEIGHT METRICS
// ============================================================================

export const DECK_TOP_CARD_THICKNESS = 0.015;
export const DECK_SLICE_THICKNESS = 0.0132;
export const DECK_CARD_PITCH = 0.0155;

/**
 * Unclamped physical deck stack height so 36-card Tier I, 26-card Tier II,
 * and 16-card Tier III stacks clearly differ in silhouette and visibly drop
 * layer-by-layer with every single card drawn.
 */
export function getDeckStackHeight(count: number): number {
  return count <= 0 ? 0 : Math.max(0.036, count * 0.0155);
}

function createCenteredRoundedRectShape(
  width: number,
  height: number,
  cornerRadius: number,
): THREE.Shape {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(cornerRadius, hw * 0.9, hh * 0.9);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  shape.closePath();
  return shape;
}

/**
 * Builds a physical rounded-corner beveled 3D slab lying flat on XZ (thickness along Y),
 * partitioned into 3 clean material groups:
 *   - Group 0 (+Y cap / front): crisp edge-to-edge planar UVs, exact (0, +1, 0) normals
 *   - Group 1 (-Y cap / back):  horizontally mirrored UVs (reads upright when rotated Math.PI around Z)
 *   - Group 2 (bevels & walls): silky smooth averaged normals across curved corners & chamfers
 */
export function createRoundedSlabGeometry(
  width: number,
  thickness: number,
  height: number,
  cornerRadius: number,
  bevelSize = 0.004,
  options?: {
    curveSegments?: number;
    bevelSegments?: number;
    includeBackCap?: boolean;
  },
): THREE.BufferGeometry {
  const curveSegments = options?.curveSegments ?? 6;
  const bevelSegments = options?.bevelSegments ?? 1;
  const includeBackCap = options?.includeBackCap ?? true;
  const safeBevel = Math.min(bevelSize, thickness * 0.35, cornerRadius * 0.45);
  const innerW = Math.max(0.01, width - safeBevel * 2);
  const innerH = Math.max(0.01, height - safeBevel * 2);
  const innerR = Math.max(0.002, cornerRadius - safeBevel);
  const depth = Math.max(0.004, thickness - safeBevel * 2);

  const shape = createCenteredRoundedRectShape(innerW, innerH, innerR);
  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: safeBevel,
    bevelSize: safeBevel,
    bevelSegments,
    curveSegments,
  });

  extruded.translate(0, 0, -depth * 0.5);
  extruded.rotateX(-Math.PI / 2);

  const src = extruded.index ? extruded.toNonIndexed() : extruded;
  const posAttr = src.getAttribute('position');

  const frontPos: number[] = [];
  const frontNorm: number[] = [];
  const frontUv: number[] = [];

  const backPos: number[] = [];
  const backNorm: number[] = [];
  const backUv: number[] = [];

  const edgePos: number[] = [];
  const edgeFaceNorm: number[] = [];
  const edgeUv: number[] = [];

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  // Accumulate smooth normals per quantized position exclusively within Group 2
  const edgeNormalAccum = new Map<string, [number, number, number]>();
  const quantKey = (x: number, y: number, z: number): string =>
    `${Math.round(x * 20000)},${Math.round(y * 20000)},${Math.round(z * 20000)}`;

  for (let i = 0; i < posAttr.count; i += 3) {
    va.fromBufferAttribute(posAttr, i);
    vb.fromBufferAttribute(posAttr, i + 1);
    vc.fromBufferAttribute(posAttr, i + 2);

    ab.subVectors(vb, va);
    ac.subVectors(vc, va);
    fn.crossVectors(ab, ac);
    const areaLen = fn.length();
    if (areaLen < 1e-10) continue;
    fn.divideScalar(areaLen);

    const tri = [va, vb, vc];

    if (fn.y > 0.99) {
      // Group 0: flat +Y face (edge-to-edge planar UVs)
      for (const v of tri) {
        frontPos.push(v.x, v.y, v.z);
        frontNorm.push(0, 1, 0);
        frontUv.push(
          THREE.MathUtils.clamp(v.x / innerW + 0.5, 0, 1),
          THREE.MathUtils.clamp(0.5 - v.z / innerH, 0, 1),
        );
      }
    } else if (fn.y < -0.99) {
      // Group 1: flat -Y face (mirrored horizontally so rotationZ = PI reads upright & L->R)
      for (const v of tri) {
        backPos.push(v.x, v.y, v.z);
        backNorm.push(0, -1, 0);
        backUv.push(
          THREE.MathUtils.clamp(0.5 - v.x / innerW, 0, 1),
          THREE.MathUtils.clamp(0.5 - v.z / innerH, 0, 1),
        );
      }
    } else {
      // Group 2: gilded bevel chamfers & rounded perimeter walls
      for (const v of tri) {
        edgePos.push(v.x, v.y, v.z);
        edgeFaceNorm.push(fn.x, fn.y, fn.z);
        edgeUv.push(
          THREE.MathUtils.clamp(v.x / width + 0.5, 0, 1),
          THREE.MathUtils.clamp(v.y / thickness + 0.5, 0, 1),
        );

        const k = quantKey(v.x, v.y, v.z);
        const acc = edgeNormalAccum.get(k);
        if (acc) {
          acc[0] += fn.x;
          acc[1] += fn.y;
          acc[2] += fn.z;
        } else {
          edgeNormalAccum.set(k, [fn.x, fn.y, fn.z]);
        }
      }
    }
  }

  // Resolve smooth beveled normals for Group 2
  const edgeNorm: number[] = new Array(edgePos.length);
  for (let i = 0; i < edgePos.length; i += 3) {
    const k = quantKey(edgePos[i], edgePos[i + 1], edgePos[i + 2]);
    const acc = edgeNormalAccum.get(k);
    if (acc) {
      const len = Math.hypot(acc[0], acc[1], acc[2]);
      if (len > 1e-6) {
        edgeNorm[i] = acc[0] / len;
        edgeNorm[i + 1] = acc[1] / len;
        edgeNorm[i + 2] = acc[2] / len;
        continue;
      }
    }
    edgeNorm[i] = edgeFaceNorm[i];
    edgeNorm[i + 1] = edgeFaceNorm[i + 1];
    edgeNorm[i + 2] = edgeFaceNorm[i + 2];
  }

  const frontCount = frontPos.length / 3;
  const backCount = includeBackCap ? backPos.length / 3 : 0;
  const edgeCount = edgePos.length / 3;
  const totalVerts = frontCount + backCount + edgeCount;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  positions.set(frontPos, 0);
  if (includeBackCap) positions.set(backPos, frontCount * 3);
  positions.set(edgePos, (frontCount + backCount) * 3);

  normals.set(frontNorm, 0);
  if (includeBackCap) normals.set(backNorm, frontCount * 3);
  normals.set(edgeNorm, (frontCount + backCount) * 3);

  uvs.set(frontUv, 0);
  if (includeBackCap) uvs.set(backUv, frontCount * 2);
  uvs.set(edgeUv, (frontCount + backCount) * 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

  geo.clearGroups();
  if (includeBackCap) {
    geo.addGroup(0, frontCount, 0);
    geo.addGroup(frontCount, backCount, 1);
    geo.addGroup(frontCount + backCount, edgeCount, 2);
  } else {
    geo.addGroup(0, frontCount, 0);
    geo.addGroup(frontCount, edgeCount, 1);
  }

  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  if (src !== extruded) src.dispose();
  extruded.dispose();

  return geo;
}

/** Flat rounded-rectangle geometry on XZ for recessed velvet deck trays */
function createRoundedFlatShapeGeometry(
  width: number,
  height: number,
  cornerRadius: number,
): THREE.BufferGeometry {
  const shape = createCenteredRoundedRectShape(width, height, cornerRadius);
  const geo = new THREE.ShapeGeometry(shape, 12);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv[i * 2] = THREE.MathUtils.clamp(x / width + 0.5, 0, 1);
    uv[i * 2 + 1] = THREE.MathUtils.clamp(0.5 - z / height, 0, 1);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export const sharedRoundedCardGeo = createRoundedSlabGeometry(
  CARD_WIDTH,
  CARD_THICKNESS,
  CARD_HEIGHT,
  0.075,
  0.004,
  { curveSegments: 6, bevelSegments: 1, includeBackCap: true },
);

/** 2-group settled board card geometry (omits hidden -Y back cap -> -1 draw call per settled card) */
export const sharedRoundedCardFrontGeo = createRoundedSlabGeometry(
  CARD_WIDTH,
  CARD_THICKNESS,
  CARD_HEIGHT,
  0.075,
  0.004,
  { curveSegments: 6, bevelSegments: 1, includeBackCap: false },
);

export const sharedRoundedDeckTopCardGeo = createRoundedSlabGeometry(
  CARD_WIDTH,
  DECK_TOP_CARD_THICKNESS,
  CARD_HEIGHT,
  0.075,
  0.0032,
  { curveSegments: 6, bevelSegments: 1, includeBackCap: false },
);

export const sharedRoundedDeckSliceGeo = createRoundedSlabGeometry(
  CARD_WIDTH,
  DECK_SLICE_THICKNESS,
  CARD_HEIGHT,
  0.075,
  0.0022,
  { curveSegments: 5, bevelSegments: 1, includeBackCap: false },
);

export const sharedRoundedDeckTrayGeo = createRoundedFlatShapeGeometry(
  CARD_WIDTH + 0.11,
  CARD_HEIGHT + 0.11,
  0.095,
);

export const sharedRoundedNobleGeo = createRoundedSlabGeometry(
  NOBLE_SIZE,
  NOBLE_THICKNESS,
  NOBLE_SIZE,
  0.07,
  0.0045,
  { curveSegments: 6, bevelSegments: 1, includeBackCap: false },
);

// ============================================================================
// 2. CANVAS TEXTURE & PBR CACHE HELPERS
// ============================================================================

const v2TexCache = new Map<string, THREE.CanvasTexture>();
const v2PbrCache = new Map<string, PbrMapSet>();

/**
 * Builds an upgraded `#include <map_fragment>` GLSL replacement combining:
 * 1. Negative mipmap LOD bias so WebGL2 samples crisp high-resolution mip levels, and
 * 2. Ringing-free 5-tap Contrast-Adaptive Sharpening (CAS-inspired, clamped strictly to
 *    the local neighborhood [min, max]) so 512px oil paintings stay crisp & tactile on
 *    4K displays without white/black halos around serif numerals or gold hairlines.
 */
function buildCrispMapFragmentGlsl(bias: number, sharpen: number): string {
  const b = bias.toFixed(2);
  if (sharpen <= 0.01) {
    return `#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv, ${b} );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`;
  }
  const gain = (sharpen * 1.45).toFixed(3);
  return `#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv, ${b} );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	#if __VERSION__ >= 300
		vec2 casTexel = vec2( 1.35 ) / vec2( textureSize( map, 0 ) );
		vec3 casC = sampledDiffuseColor.rgb;
		vec3 casN = texture2D( map, vMapUv + vec2( 0.0, -casTexel.y ), ${b} ).rgb;
		vec3 casS = texture2D( map, vMapUv + vec2( 0.0,  casTexel.y ), ${b} ).rgb;
		vec3 casW = texture2D( map, vMapUv + vec2( -casTexel.x, 0.0 ), ${b} ).rgb;
		vec3 casE = texture2D( map, vMapUv + vec2(  casTexel.x, 0.0 ), ${b} ).rgb;
		vec3 casMin = min( casC, min( min( casN, casS ), min( casW, casE ) ) );
		vec3 casMax = max( casC, max( max( casN, casS ), max( casW, casE ) ) );
		vec3 casAvg = 0.25 * ( casN + casS + casW + casE );
		sampledDiffuseColor.rgb = clamp( casC + ( casC - casAvg ) * ${gain}, casMin, casMax );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`;
}

/**
 * Applies negative mipmap LOD bias + ringing-free CAS micro-sharpening to card backs and
 * noble portraits so 4K displays render print-sharp artwork & Chinese typography.
 * Shares a single customProgramCacheKey so zero extra GLSL shaders are compiled.
 */
export function applyCrispMapLodBias<T extends THREE.MeshStandardMaterial>(
  mat: T,
  bias = getGpuProfile().mapLodBias,
  sharpen = getGpuProfile().sharpenAmount,
): T {
  const key = `crisp-map-lod-cas-v2-${bias.toFixed(2)}-${sharpen.toFixed(2)}`;
  const mapChunk = buildCrispMapFragmentGlsl(bias, sharpen);
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      mapChunk,
    );
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

const GEM_LAPIDARY_OPTICS: Record<
  GemColor,
  { fireTint: [number, number, number]; gain: number; dispersion: number }
> = {
  white: { fireTint: [0.94, 0.98, 1.0], gain: 1.24, dispersion: 0.28 },
  blue: { fireTint: [0.56, 0.8, 1.0], gain: 1.28, dispersion: 0.1 },
  green: { fireTint: [0.46, 0.98, 0.74], gain: 1.22, dispersion: 0.08 },
  red: { fireTint: [1.0, 0.56, 0.68], gain: 1.28, dispersion: 0.1 },
  black: { fireTint: [0.88, 0.88, 0.96], gain: 1.48, dispersion: 0.07 },
};

/**
 * Applies crisp mipmap LOD bias across albedo + crystal facet normal maps AND injects a
 * physically grounded, view-dependent multi-facet lapidary sparkle & scintillation pass
 * strictly inside `uGemMaskMap.r > 0.05` (the top-right cut gemstone silhouette only).
 * Runs on lean `MeshStandardMaterial` (eliminating the heavy `MeshPhysicalMaterial` clearcoat
 * uber-shader, duplicate normal-map cotangent frames, and double IBL PMREM lookups — a huge
 * compile & fillrate speedup on Windows AMD/Intel integrated GPUs) while keeping identical
 * angle-reactive crystal fire. All 12 board cards share ONE compiled WebGL program.
 */
export function applyCardFrontGemShader<T extends THREE.MeshStandardMaterial>(
  mat: T,
  bonus: GemColor,
  gemMaskMap: THREE.Texture,
  bias = getGpuProfile().mapLodBias,
  sharpen = getGpuProfile().sharpenAmount,
): T {
  const optics = GEM_LAPIDARY_OPTICS[bonus];
  const normalBias = Math.min(-0.15, bias - 0.1);
  const key = `card-front-gem-lapidary-v3-${bias.toFixed(2)}-${sharpen.toFixed(2)}`;
  const fireTintVec = new THREE.Vector3(...optics.fireTint);
  const paramsVec = new THREE.Vector2(optics.gain, optics.dispersion);
  const mapChunk = buildCrispMapFragmentGlsl(bias, sharpen);

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGemFireTint = { value: fireTintVec };
    shader.uniforms.uGemOptics = { value: paramsVec };
    shader.uniforms.uGemMaskMap = { value: gemMaskMap };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uGemFireTint;
uniform vec2 uGemOptics;
uniform sampler2D uGemMaskMap;`,
      )
      .replace('#include <map_fragment>', mapChunk)
      .replace(
        'texture2D( normalMap, vNormalMapUv )',
        `texture2D( normalMap, vNormalMapUv, ${normalBias.toFixed(2)} )`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#ifdef USE_MAP
  float gemMaskRaw = texture2D( uGemMaskMap, vMapUv ).r;
  if ( gemMaskRaw > 0.05 ) {
    float gemMask = smoothstep( 0.08, 0.85, gemMaskRaw );
    vec3 gemN = normalize( geometryNormal );
    vec3 gemV = normalize( geometryViewDir );
    vec3 gemRView = reflect( -gemV, gemN );
    // Convert view-space reflection vector cleanly into world-space gallery coordinates
    vec3 gemRWorld = normalize( ( vec4( gemRView, 0.0 ) * viewMatrix ).xyz );
    float gemNdotV = saturate( dot( gemN, gemV ) );
    float gemFresnel = 0.24 + 0.76 * pow( 1.0 - gemNdotV, 2.8 );

    // Six Renaissance salon chandelier & skylight specular anchors spanning overhead -> grazing angles
    float d0 = max( dot( gemRWorld, normalize( vec3( -0.62, 0.72,  0.32 ) ) ), 0.0 );
    float d1 = max( dot( gemRWorld, normalize( vec3(  0.65, 0.68,  0.34 ) ) ), 0.0 );
    float d2 = max( dot( gemRWorld, normalize( vec3( -0.18, 0.56, -0.81 ) ) ), 0.0 );
    float d3 = max( dot( gemRWorld, normalize( vec3(  0.42, 0.48, -0.77 ) ) ), 0.0 );
    float d4 = max( dot( gemRWorld, normalize( vec3( -0.84, 0.34, -0.42 ) ) ), 0.0 );
    float d5 = max( dot( gemRWorld, normalize( vec3(  0.86, 0.30, -0.41 ) ) ), 0.0 );

    // Razor crystal mirror flash (switches crisply facet-to-facet as camera or hover tilt moves!)
    float flash = max(
      max( max( pow( d0, 84.0 ), pow( d1, 84.0 ) ), max( pow( d2, 78.0 ), pow( d3, 78.0 ) ) ),
      max( pow( d4, 72.0 ), pow( d5, 72.0 ) )
    );
    // Rich internal facet sheen across lit crown bevels
    float sheen = min(
      pow( d0, 16.0 ) * 0.68 +
      pow( d1, 16.0 ) * 0.62 +
      pow( d2, 16.0 ) * 0.64 +
      pow( d3, 16.0 ) * 0.58 +
      pow( d4, 14.0 ) * 0.62 +
      pow( d5, 14.0 ) * 0.62,
      1.15
    );

    // Subtle spectral diamond dispersion shimmer on grazing crystal flash peaks
    float dispPhase = dot( gemRWorld, vec3( 8.4, 5.2, 7.1 ) );
    vec3 prismTint = 1.0 + uGemOptics.y * vec3(
      sin( dispPhase ),
      sin( dispPhase + 2.094 ),
      sin( dispPhase + 4.188 )
    );
    vec3 flashColor = vec3( 1.0, 0.99, 0.96 ) * prismTint;
    vec3 sheenColor = mix( vec3( 0.92, 0.95, 1.0 ), uGemFireTint, 0.68 );

    // Linear HDR crystal fire + subtle crisp glossy glaze inside gemstone silhouette
    outgoingLight += gemMask * uGemOptics.x * gemFresnel * (
      sheenColor * sheen * 0.48 +
      flashColor * flash * 1.44
    );
  }
#endif
#include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

function createV2Texture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
  supersample = 1,
): THREE.CanvasTexture {
  const cached = v2TexCache.get(key);
  if (cached) return cached;

  const isColor = colorSpace === THREE.SRGBColorSpace;
  const ss = isColor ? supersample : 1;
  const pw = Math.round(width * ss);
  const ph = Math.round(height * ss);

  const canvas = document.createElement('canvas');
  canvas.width = pw;
  canvas.height = ph;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (ss !== 1) ctx.scale(ss, ss);
    draw(ctx, width, height);
  }

  const gpu = getGpuProfile();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.minFilter = isColor
    ? THREE.LinearMipmapNearestFilter
    : THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = isColor ? gpu.defaultAnisotropy : gpu.dataAnisotropy;
  tex.needsUpdate = true;
  v2TexCache.set(key, tex);
  return tex;
}

function createV2DataTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  crispMipmaps = false,
  scale = 1,
): THREE.CanvasTexture {
  const cached = v2TexCache.get(key);
  if (cached) return cached;

  const gpu = getGpuProfile();
  const pw = Math.max(64, Math.round(width * scale));
  const ph = Math.max(64, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = pw;
  canvas.height = ph;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (scale !== 1) ctx.scale(pw / width, ph / height);
    draw(ctx, width, height);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  if (crispMipmaps) {
    tex.minFilter = THREE.LinearMipmapNearestFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = gpu.cardAnisotropy;
  } else {
    tex.anisotropy = gpu.dataAnisotropy;
  }
  tex.needsUpdate = true;
  v2TexCache.set(key, tex);
  return tex;
}

/**
 * Frame-paced GPU texture upload queue: spreads simultaneous AVIF artwork arrivals
 * (up to 3 Canvas2D redraws + texSubImage2D/generateMipmap uploads per frame) so
 * integrated GPUs never stall for 200ms when 12+ cards finish decoding at once.
 */
const pendingTextureUploadQueue: (() => void)[] = [];
let uploadFlushScheduled = false;

function scheduleBatchedTextureUpload(job: () => void): void {
  pendingTextureUploadQueue.push(job);
  if (uploadFlushScheduled) return;
  uploadFlushScheduled = true;

  const flush = () => {
    const budget = getGpuProfile().tier === 'balanced' ? 2 : 4;
    let ran = 0;
    while (pendingTextureUploadQueue.length > 0 && ran < budget) {
      const next = pendingTextureUploadQueue.shift();
      next?.();
      ran += 1;
    }
    if (ran > 0) {
      requestRenderFrame();
    }
    if (pendingTextureUploadQueue.length > 0) {
      requestAnimationFrame(flush);
    } else {
      uploadFlushScheduled = false;
    }
  };

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(flush);
  } else {
    flush();
  }
}

/**
 * Creates a cached GPU-budgeted HiDPI CanvasTexture backed by an optional static oil-painting image.
 * Vector typography, gilded borders, gem cuts, and cost medallions rasterize at 768x1056 (high)
 * or 512x704 (balanced integrated GPU) — still 2.5x-3.5x supersampled over screen pixels while
 * slashing uncompressed texture VRAM by up to 75%.
 */
function createAsyncArtTexture(
  key: string,
  width: number,
  height: number,
  artUrl: string | null,
  render: (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    artImg: HTMLImageElement | null,
  ) => void,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
  supersample?: number,
): THREE.CanvasTexture {
  const cached = v2TexCache.get(key);
  if (cached) return cached;

  const gpu = getGpuProfile();
  const isColor = colorSpace === THREE.SRGBColorSpace;
  const ss = isColor ? (supersample ?? gpu.cardSupersample) : 1;
  const pw = Math.round(width * ss);
  const ph = Math.round(height * ss);

  const canvas = document.createElement('canvas');
  canvas.width = pw;
  canvas.height = ph;
  const ctx = canvas.getContext('2d');

  let loadedImg: HTMLImageElement | null = null;
  let dirtyQueued = false;

  const drawFrame = () => {
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (ss !== 1) ctx.scale(ss, ss);
    render(ctx, width, height, loadedImg);
    ctx.restore();
  };

  const queueRedraw = () => {
    if (dirtyQueued) return;
    dirtyQueued = true;
    scheduleBatchedTextureUpload(() => {
      dirtyQueued = false;
      drawFrame();
      tex.needsUpdate = true;
    });
  };

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.minFilter = isColor
    ? THREE.LinearMipmapNearestFilter
    : THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = isColor ? gpu.cardAnisotropy : gpu.dataAnisotropy;

  if (artUrl) {
    loadedImg = loadArtImage(artUrl, (img) => {
      loadedImg = img;
      queueRedraw();
    });
  }

  drawFrame();
  tex.needsUpdate = true;
  v2TexCache.set(key, tex);

  // If Cinzel webfont finishes loading after frame 0, redraw once cleanly so lining numerals upgrade seamlessly
  if (isColor) {
    onCinzelFontReady(() => {
      queueRedraw();
    });
  }

  return tex;
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const cr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.lineTo(x + w - cr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + cr);
  ctx.lineTo(x + w, y + h - cr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - cr, y + h);
  ctx.lineTo(x + cr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - cr);
  ctx.lineTo(x, y + cr);
  ctx.quadraticCurveTo(x, y, x + cr, y);
  ctx.closePath();
}

const linenTileCache = new Map<string, HTMLCanvasElement>();

/** Fast 64x64 cached CanvasPattern linen weave (200x faster than per-pixel fillRect loops) */
function drawLinenTexture(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  lightAlpha: number,
  darkAlpha: number,
  step = 4,
): void {
  const key = `${step}-${lightAlpha.toFixed(3)}-${darkAlpha.toFixed(3)}`;
  let tile = linenTileCache.get(key);
  if (!tile) {
    const T = 64;
    tile = document.createElement('canvas');
    tile.width = T;
    tile.height = T;
    const tCtx = tile.getContext('2d');
    if (tCtx) {
      tCtx.fillStyle = `rgba(255, 250, 235, ${lightAlpha * 0.48})`;
      for (let y = 0; y < T; y += step * 2) {
        tCtx.fillRect(0, y, T, 1);
      }
      tCtx.fillStyle = `rgba(0, 0, 0, ${darkAlpha * 0.45})`;
      for (let x = 0; x < T; x += step * 2) {
        tCtx.fillRect(x, 0, 1, T);
      }
      const flecks = Math.floor((T * T) / (step * step * 3));
      for (let i = 0; i < flecks; i++) {
        const x = (i * 197 + ((i * 31) % 23)) % T;
        const y = (i * 317 + Math.floor(i / 41) * 19) % T;
        tCtx.fillStyle =
          (i + (i >> 2)) % 2 === 0
            ? `rgba(255, 252, 240, ${lightAlpha})`
            : `rgba(0, 0, 0, ${darkAlpha})`;
        tCtx.fillRect(x, y, 1.5, 1.5);
      }
    }
    linenTileCache.set(key, tile);
  }
  const pat = ctx.createPattern(tile, 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
  }
}

/** Draw tiny Renaissance gilded corner flourishes inside the inner filigree frame */
function drawCornerFlourishes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  inset: number,
  strokeStyle: string | CanvasGradient,
  fillStyle: string | CanvasGradient,
  size = 24,
): void {
  const corners: readonly [number, number, number, number][] = [
    [inset, inset, 1, 1],
    [w - inset, inset, -1, 1],
    [inset, h - inset, 1, -1],
    [w - inset, h - inset, -1, -1],
  ];

  for (const [cx, cy, sx, sy] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);

    // Delicate curved Renaissance bracket scroll
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(4, size);
    ctx.quadraticCurveTo(6, 6, size, 4);
    ctx.stroke();

    // Small diamond fleuron nestled in corner
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    ctx.moveTo(10, 5.5);
    ctx.lineTo(14.5, 10);
    ctx.lineTo(10, 14.5);
    ctx.lineTo(5.5, 10);
    ctx.closePath();
    ctx.fill();

    // Tiny accent dot along each arm
    ctx.beginPath();
    ctx.arc(size + 5, 4, 1.7, 0, Math.PI * 2);
    ctx.arc(4, size + 5, 1.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}

/** Draw a faceted 4-plane brushed gold diamond lozenge hallmark */
function drawGoldDiamondLozenge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2;

  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
  ctx.fillStyle = '#c89b3c';
  ctx.fill();

  ctx.shadowColor = 'transparent';

  // Top-left lit facet
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
  ctx.fillStyle = '#fff5cc';
  ctx.fill();

  // Top-right warm gold facet
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy);
  ctx.closePath();
  ctx.fillStyle = '#e7be5b';
  ctx.fill();

  // Bottom-left bronze facet
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.closePath();
  ctx.fillStyle = '#b98628';
  ctx.fill();

  // Bottom-right deep antique gold facet
  ctx.beginPath();
  ctx.moveTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx, cy);
  ctx.closePath();
  ctx.fillStyle = '#7e5514';
  ctx.fill();

  // Hairline perimeter catchlight
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255, 248, 220, 0.72)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.restore();
}

function drawSparkleMote(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
): void {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 1.85);
  glow.addColorStop(0, color);
  glow.addColorStop(0.55, 'rgba(232, 202, 138, 0.12)');
  glow.addColorStop(1, 'rgba(232, 202, 138, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.85, 0, Math.PI * 2);
  ctx.fill();

  const cr = r * 0.68;
  ctx.fillStyle = 'rgba(243, 230, 200, 0.78)';
  ctx.beginPath();
  ctx.moveTo(x, y - cr);
  ctx.lineTo(x + cr * 0.28, y - cr * 0.28);
  ctx.lineTo(x + cr, y);
  ctx.lineTo(x + cr * 0.28, y + cr * 0.28);
  ctx.lineTo(x, y + cr);
  ctx.lineTo(x - cr * 0.28, y + cr * 0.28);
  ctx.lineTo(x - cr, y);
  ctx.lineTo(x - cr * 0.28, y - cr * 0.28);
  ctx.closePath();
  ctx.fill();
}

// ============================================================================
// 3. EDGE-TO-EDGE CARD FRONT ARTWORK V2 + PAIRED PBR MAPS
// ============================================================================

interface CardRichPalette {
  bgTop: string;
  bgMid: string;
  bgDeep: string;
  radiance: string;
  warmGlow: string;
  crystalLight: string;
  crystalMid: string;
  crystalDark: string;
  crystalRim: string;
  silhouetteFar: string;
  silhouetteMid: string;
  silhouetteNear: string;
  tintHighlight: string;
}

const CARD_PALETTES_V2: Record<GemColor, CardRichPalette> = {
  white: {
    bgTop: '#424954',
    bgMid: '#292f38',
    bgDeep: '#13161d',
    radiance: 'rgba(232, 220, 194, 0.20)',
    warmGlow: 'rgba(236, 206, 146, 0.20)',
    crystalLight: '#dfd3bc',
    crystalMid: '#948b7e',
    crystalDark: '#3f3d44',
    crystalRim: '#f3e6c8',
    silhouetteFar: 'rgba(210, 198, 174, 0.14)',
    silhouetteMid: 'rgba(24, 27, 34, 0.60)',
    silhouetteNear: 'rgba(13, 15, 20, 0.85)',
    tintHighlight: '#e8d8b5',
  },
  blue: {
    bgTop: '#1c355c',
    bgMid: '#12223f',
    bgDeep: '#091224',
    radiance: 'rgba(104, 152, 204, 0.20)',
    warmGlow: 'rgba(236, 200, 134, 0.22)',
    crystalLight: '#9fb8cf',
    crystalMid: '#285291',
    crystalDark: '#0e1e42',
    crystalRim: '#e8d8b5',
    silhouetteFar: 'rgba(138, 168, 204, 0.14)',
    silhouetteMid: 'rgba(13, 24, 48, 0.64)',
    silhouetteNear: 'rgba(7, 13, 29, 0.86)',
    tintHighlight: '#b9cde0',
  },
  green: {
    bgTop: '#194534',
    bgMid: '#0f2d22',
    bgDeep: '#071711',
    radiance: 'rgba(92, 168, 128, 0.19)',
    warmGlow: 'rgba(236, 204, 136, 0.22)',
    crystalLight: '#98c2a5',
    crystalMid: '#1e6e4c',
    crystalDark: '#0a2e1f',
    crystalRim: '#ebe0be',
    silhouetteFar: 'rgba(128, 178, 146, 0.14)',
    silhouetteMid: 'rgba(10, 32, 24, 0.65)',
    silhouetteNear: 'rgba(5, 18, 13, 0.86)',
    tintHighlight: '#a8cfb4',
  },
  red: {
    bgTop: '#5e1d26',
    bgMid: '#3a1118',
    bgDeep: '#1c070b',
    radiance: 'rgba(212, 114, 118, 0.20)',
    warmGlow: 'rgba(240, 200, 132, 0.24)',
    crystalLight: '#d89b96',
    crystalMid: '#9e2334',
    crystalDark: '#470a14',
    crystalRim: '#f3e2c4',
    silhouetteFar: 'rgba(210, 146, 140, 0.14)',
    silhouetteMid: 'rgba(46, 12, 18, 0.65)',
    silhouetteNear: 'rgba(24, 6, 10, 0.86)',
    tintHighlight: '#e0b4a8',
  },
  black: {
    bgTop: '#3b333d',
    bgMid: '#231e26',
    bgDeep: '#100d12',
    radiance: 'rgba(178, 158, 174, 0.18)',
    warmGlow: 'rgba(238, 198, 128, 0.24)',
    crystalLight: '#bcb0b8',
    crystalMid: '#564c5c',
    crystalDark: '#1a161e',
    crystalRim: '#ede0c2',
    silhouetteFar: 'rgba(182, 168, 176, 0.14)',
    silhouetteMid: 'rgba(26, 22, 29, 0.66)',
    silhouetteNear: 'rgba(13, 11, 15, 0.88)',
    tintHighlight: '#d2c4c6',
  },
};

/** Sculpted multi-faceted oil-glazed gem spire lit by warm beeswax candlelight */
function drawFacetedCrystalSpire(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  width: number,
  height: number,
  tiltRad: number,
  pal: CardRichPalette,
): void {
  ctx.save();
  ctx.translate(baseX, baseY);
  ctx.rotate(tiltRad);

  const hw = width * 0.5;
  const shoulderY = -height * 0.72;
  const tipY = -height;
  const ridgeX = -width * 0.08;

  // Left candlelit jewel oil-glaze plane
  const leftGrad = ctx.createLinearGradient(-hw, tipY, ridgeX, 0);
  leftGrad.addColorStop(0, pal.crystalLight);
  leftGrad.addColorStop(0.42, pal.crystalMid);
  leftGrad.addColorStop(1, pal.crystalDark);
  ctx.beginPath();
  ctx.moveTo(0, tipY);
  ctx.lineTo(-hw, shoulderY);
  ctx.lineTo(-hw * 0.88, 0);
  ctx.lineTo(ridgeX, 0);
  ctx.closePath();
  ctx.fillStyle = leftGrad;
  ctx.fill();

  // Right deep-glaze shadow plane
  const rightGrad = ctx.createLinearGradient(ridgeX, tipY, hw, 0);
  rightGrad.addColorStop(0, pal.crystalMid);
  rightGrad.addColorStop(0.48, pal.crystalDark);
  rightGrad.addColorStop(1, 'rgba(10, 8, 10, 0.94)');
  ctx.beginPath();
  ctx.moveTo(0, tipY);
  ctx.lineTo(hw, shoulderY * 0.96);
  ctx.lineTo(hw * 0.88, 0);
  ctx.lineTo(ridgeX, 0);
  ctx.closePath();
  ctx.fillStyle = rightGrad;
  ctx.fill();

  // Warm ivory-champagne crown facet catchlight (oil-painted, never neon white)
  ctx.beginPath();
  ctx.moveTo(0, tipY);
  ctx.lineTo(-hw, shoulderY);
  ctx.lineTo(ridgeX, shoulderY * 0.88);
  ctx.closePath();
  ctx.fillStyle = 'rgba(243, 230, 200, 0.22)';
  ctx.fill();

  // Soft grounding oil shadow at crystal base so spires seat organically into stone
  const rootShadow = ctx.createLinearGradient(0, -height * 0.28, 0, 0);
  rootShadow.addColorStop(0, 'rgba(8, 6, 10, 0)');
  rootShadow.addColorStop(1, 'rgba(8, 6, 10, 0.42)');
  ctx.beginPath();
  ctx.moveTo(-hw * 0.92, -height * 0.28);
  ctx.lineTo(hw * 0.92, -height * 0.28);
  ctx.lineTo(hw * 0.88, 0);
  ctx.lineTo(-hw * 0.88, 0);
  ctx.closePath();
  ctx.fillStyle = rootShadow;
  ctx.fill();

  // Warm candlelit champagne center ridge & sunlit left rim hairline
  ctx.strokeStyle = 'rgba(243, 230, 200, 0.42)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, tipY);
  ctx.lineTo(ridgeX, -height * 0.1);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(232, 216, 181, 0.30)';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(0, tipY);
  ctx.lineTo(-hw, shoulderY);
  ctx.lineTo(-hw * 0.88, -height * 0.08);
  ctx.stroke();

  ctx.restore();
}

/** Quiet engraved Renaissance astrolabe / guild-compass geometric halo behind the vignette */
function drawAstrolabeWatermark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(246, 218, 148, 0.11)';
  ctx.lineWidth = 1.2;

  // Concentric astrolabe rings
  for (const r of [radius, radius * 0.82, radius * 0.56]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Degree ticks between outer rings
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI * 2) / 36;
    const r0 = i % 3 === 0 ? radius * 0.82 : radius * 0.89;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.stroke();
  }

  // Faint octagonal star inscribing the guild circle
  ctx.strokeStyle = 'rgba(246, 218, 148, 0.08)';
  for (let k = 0; k < 2; k++) {
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + k * (Math.PI / 4);
      const px = cx + Math.cos(a) * radius * 0.82;
      const py = cy + Math.sin(a) * radius * 0.82;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }

  ctx.restore();
}

/** Tier I Vignette: Atmospheric Gem Mine & Lapidary Crystal Cavern */
function drawTier1MineVignette(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pal: CardRichPalette,
  variant: number,
): void {
  const cx = w * 0.6;
  const cy = h * 0.54;
  const vShift = ((variant % 3) - 1) * 18;

  // Warm tallow-lantern glow from deep cavern mouth
  const lantern = ctx.createRadialGradient(
    cx + vShift * 0.5,
    cy + 26,
    12,
    cx + vShift * 0.5,
    cy + 16,
    240,
  );
  lantern.addColorStop(0, 'rgba(240, 208, 142, 0.25)');
  lantern.addColorStop(0.42, pal.radiance);
  lantern.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = lantern;
  ctx.fillRect(0, 140, w, h - 140);

  drawAstrolabeWatermark(ctx, cx, cy - 16, 162);

  // Far misty cavern mountain ridge
  ctx.fillStyle = pal.silhouetteFar;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.72);
  ctx.lineTo(w * 0.24, h * 0.52);
  ctx.lineTo(w * 0.48, h * 0.6);
  ctx.lineTo(w * 0.76 + vShift * 0.4, h * 0.44);
  ctx.lineTo(w, h * 0.58);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Midground sculpted stone mine tunnel archway
  ctx.save();
  ctx.fillStyle = pal.silhouetteMid;
  ctx.beginPath();
  ctx.moveTo(0, 144);
  ctx.lineTo(w, 144);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  // Cut out vaulted arch opening in the rock wall
  const archCx = cx + vShift * 0.3;
  const archBaseY = h * 0.77;
  ctx.moveTo(archCx - 134, archBaseY);
  ctx.lineTo(archCx - 134, h * 0.52);
  ctx.bezierCurveTo(
    archCx - 134,
    h * 0.32,
    archCx + 134,
    h * 0.32,
    archCx + 134,
    h * 0.52,
  );
  ctx.lineTo(archCx + 134, archBaseY);
  ctx.closePath();
  ctx.fill('evenodd');

  // Subtle gilded stone arch voussoir rim highlight
  ctx.strokeStyle = 'rgba(246, 214, 134, 0.32)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(archCx - 134, archBaseY);
  ctx.lineTo(archCx - 134, h * 0.52);
  ctx.bezierCurveTo(
    archCx - 134,
    h * 0.32,
    archCx + 134,
    h * 0.32,
    archCx + 134,
    h * 0.52,
  );
  ctx.lineTo(archCx + 134, archBaseY);
  ctx.stroke();
  ctx.restore();

  // Warm miner's lantern pendant hanging at arch keystone
  const lampX = archCx;
  const lampY = h * 0.41;
  ctx.strokeStyle = 'rgba(246, 214, 134, 0.52)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(lampX, h * 0.36);
  ctx.lineTo(lampX, lampY);
  ctx.stroke();

  const lampHalo = ctx.createRadialGradient(lampX, lampY + 8, 2, lampX, lampY + 8, 40);
  lampHalo.addColorStop(0, 'rgba(245, 224, 168, 0.62)');
  lampHalo.addColorStop(0.38, 'rgba(218, 162, 68, 0.24)');
  lampHalo.addColorStop(1, 'rgba(218, 162, 68, 0)');
  ctx.fillStyle = lampHalo;
  ctx.beginPath();
  ctx.arc(lampX, lampY + 8, 40, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f0ddb0';
  ctx.beginPath();
  ctx.moveTo(lampX, lampY);
  ctx.lineTo(lampX + 7, lampY + 8);
  ctx.lineTo(lampX, lampY + 17);
  ctx.lineTo(lampX - 7, lampY + 8);
  ctx.closePath();
  ctx.fill();

  // Ground rocky outcrop shelf
  ctx.fillStyle = pal.silhouetteNear;
  ctx.beginPath();
  ctx.moveTo(w * 0.14, h);
  ctx.lineTo(w * 0.32, h * 0.8);
  ctx.lineTo(w * 0.54, h * 0.75);
  ctx.lineTo(w * 0.82, h * 0.78);
  ctx.lineTo(w, h * 0.72);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Foreground multi-faceted mineral crystal cluster catching specular rim light
  const clusterX = w * 0.63 + vShift * 0.25;
  const clusterY = h * 0.82;
  drawFacetedCrystalSpire(ctx, clusterX - 52, clusterY + 8, 36, 118, -0.34, pal);
  drawFacetedCrystalSpire(ctx, clusterX + 56, clusterY + 12, 34, 108, 0.36, pal);
  drawFacetedCrystalSpire(ctx, clusterX - 24, clusterY + 4, 44, 152, -0.14, pal);
  drawFacetedCrystalSpire(ctx, clusterX + 26, clusterY + 6, 40, 138, 0.18, pal);
  drawFacetedCrystalSpire(ctx, clusterX, clusterY + 4, 54, 196 + (variant % 3) * 10, 0.02, pal);

  // Subtle candlelit bounce pooling at base of crystals
  const baseGlow = ctx.createRadialGradient(clusterX, clusterY - 26, 8, clusterX, clusterY - 26, 112);
  baseGlow.addColorStop(0, pal.warmGlow);
  baseGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = baseGlow;
  ctx.beginPath();
  ctx.arc(clusterX, clusterY - 26, 112, 0, Math.PI * 2);
  ctx.fill();

  // Delicate candlelit dust motes & antique oil catchlights
  const motes: readonly [number, number, number][] = [
    [clusterX - 4, clusterY - 196, 5.2],
    [clusterX + 46, clusterY - 122, 3.8],
    [clusterX - 66, clusterY - 102, 3.6],
    [clusterX + 92, clusterY - 68, 3.2],
    [archCx - 76, h * 0.47, 3.0],
  ];
  for (const [mx, my, mr] of motes) {
    drawSparkleMote(ctx, mx, my, mr, 'rgba(240, 216, 162, 0.52)');
  }
}

/** Tier II Vignette: Venetian Trade Loggia & Goldsmith Guildhall */
function drawTier2GuildVignette(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pal: CardRichPalette,
  variant: number,
): void {
  const cx = w * 0.62;
  const cy = h * 0.5;
  const motif = variant % 3;

  // Warm sunset / beeswax candlelight gilded glow behind Renaissance arcade
  const skyGlow = ctx.createRadialGradient(cx, cy - 12, 16, cx, cy, 245);
  skyGlow.addColorStop(0, 'rgba(240, 210, 148, 0.27)');
  skyGlow.addColorStop(0.44, pal.radiance);
  skyGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = skyGlow;
  ctx.fillRect(0, 140, w, h - 140);

  drawAstrolabeWatermark(ctx, cx, cy - 18, 172);

  // Background horizon & distant Venetian domes / campanile silhouette
  const horizonY = h * 0.67;
  ctx.fillStyle = pal.silhouetteFar;
  ctx.beginPath();
  ctx.moveTo(w * 0.22, horizonY);
  ctx.lineTo(w * 0.34, horizonY - 46);
  ctx.arc(w * 0.46, horizonY - 26, 36, Math.PI, 0);
  ctx.lineTo(w * 0.58, horizonY - 82);
  ctx.lineTo(w * 0.62, horizonY - 108);
  ctx.lineTo(w * 0.66, horizonY - 82);
  ctx.lineTo(w * 0.68, horizonY - 34);
  ctx.arc(w * 0.8, horizonY - 22, 42, Math.PI, 0);
  ctx.lineTo(w, horizonY - 28);
  ctx.lineTo(w, horizonY);
  ctx.closePath();
  ctx.fill();

  // Variant motif inside the Venetian arch
  if (motif === 0) {
    // Merchant caravel with billowing lateen sails on gilded water
    const sx = cx + 6;
    const sy = horizonY + 12;
    ctx.fillStyle = pal.silhouetteNear;
    ctx.beginPath();
    ctx.moveTo(sx - 56, sy - 6);
    ctx.quadraticCurveTo(sx, sy + 14, sx + 58, sy - 10);
    ctx.lineTo(sx + 44, sy + 12);
    ctx.lineTo(sx - 44, sy + 12);
    ctx.closePath();
    ctx.fill();

    // Billowing sail illuminated by warm antique gold rim
    const sailGrad = ctx.createLinearGradient(sx - 34, sy - 92, sx + 38, sy - 12);
    sailGrad.addColorStop(0, 'rgba(242, 224, 180, 0.58)');
    sailGrad.addColorStop(1, 'rgba(196, 154, 78, 0.22)');
    ctx.fillStyle = sailGrad;
    ctx.beginPath();
    ctx.moveTo(sx - 2, sy - 96);
    ctx.quadraticCurveTo(sx + 48, sy - 58, sx + 34, sy - 14);
    ctx.quadraticCurveTo(sx + 6, sy - 24, sx - 2, sy - 14);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(sx - 10, sy - 76);
    ctx.quadraticCurveTo(sx - 46, sy - 46, sx - 42, sy - 16);
    ctx.lineTo(sx - 10, sy - 16);
    ctx.closePath();
    ctx.fill();

    // Mast & pennant
    ctx.strokeStyle = 'rgba(255, 240, 195, 0.62)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx - 4, sy - 106);
    ctx.lineTo(sx - 4, sy - 6);
    ctx.stroke();

    // Shimmering water reflections
    ctx.strokeStyle = 'rgba(255, 232, 168, 0.28)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const wy = sy + 20 + i * 10;
      const ww = 54 - i * 10;
      ctx.beginPath();
      ctx.moveTo(sx - ww, wy);
      ctx.lineTo(sx + ww, wy);
      ctx.stroke();
    }
  } else {
    // Vaulted stained-glass rosette & goldsmith's hanging guild balance / chandelier
    const rx = cx;
    const ry = h * 0.44;
    ctx.save();
    ctx.strokeStyle = 'rgba(252, 224, 148, 0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(rx, ry, 54, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + Math.cos(a) * 54, ry + Math.sin(a) * 54);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Sculpted Venetian Renaissance triple-arch colonnade framing the scene
  ctx.save();
  ctx.fillStyle = pal.silhouetteMid;
  const cols = [w * 0.31, w * 0.52, w * 0.74, w * 0.94];
  const archTopY = h * 0.36;
  const baseLineY = h * 0.78;

  // Top entablature frieze
  ctx.fillRect(w * 0.24, archTopY - 26, w * 0.76, 26);

  // Pointed Gothic-Venetian arches between columns
  for (let i = 0; i < cols.length - 1; i++) {
    const x0 = cols[i];
    const x1 = cols[i + 1];
    const mid = (x0 + x1) * 0.5;
    ctx.beginPath();
    ctx.moveTo(x0, archTopY);
    ctx.lineTo(x1, archTopY);
    ctx.lineTo(x1, archTopY + 62);
    ctx.quadraticCurveTo(x1, archTopY + 14, mid, archTopY + 4);
    ctx.quadraticCurveTo(x0, archTopY + 14, x0, archTopY + 62);
    ctx.closePath();
    ctx.fill();

    // Fine gilded arch outline
    ctx.strokeStyle = 'rgba(246, 214, 134, 0.32)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0 + 6, archTopY + 62);
    ctx.quadraticCurveTo(x0 + 8, archTopY + 18, mid, archTopY + 8);
    ctx.quadraticCurveTo(x1 - 8, archTopY + 18, x1 - 6, archTopY + 62);
    ctx.stroke();
  }

  // Slender columns with capitals
  for (const colX of cols) {
    ctx.fillStyle = pal.silhouetteNear;
    ctx.fillRect(colX - 6, archTopY + 52, 12, baseLineY - (archTopY + 52));
    // Gold capital & base ring
    ctx.fillStyle = 'rgba(240, 204, 118, 0.45)';
    ctx.fillRect(colX - 10, archTopY + 48, 20, 5);
    ctx.fillRect(colX - 9, baseLineY - 5, 18, 5);
  }

  // Marble balustrade terrace floor
  ctx.fillStyle = pal.silhouetteNear;
  ctx.fillRect(w * 0.22, baseLineY, w * 0.78, h - baseLineY);
  ctx.strokeStyle = 'rgba(246, 214, 134, 0.32)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(w * 0.24, baseLineY);
  ctx.lineTo(w, baseLineY);
  ctx.stroke();
  ctx.restore();

  // Foreground right: sculpted jewel crystal reliquary rising from terrace plinth
  const px = w * 0.69;
  const py = h * 0.84;
  drawFacetedCrystalSpire(ctx, px - 36, py + 4, 34, 114, -0.26, pal);
  drawFacetedCrystalSpire(ctx, px + 36, py + 6, 32, 102, 0.28, pal);
  drawFacetedCrystalSpire(ctx, px, py + 2, 48, 166, 0.0, pal);

  drawSparkleMote(ctx, px, py - 166, 5.5, 'rgba(240, 218, 165, 0.56)');
  drawSparkleMote(ctx, cx - 54, h * 0.39, 3.6, 'rgba(238, 212, 156, 0.48)');
  drawSparkleMote(ctx, px + 44, py - 102, 3.6, 'rgba(240, 218, 165, 0.48)');
}

/** Tier III Vignette: Royal Treasury & Grand Gothic Cathedral Rose Vault */
function drawTier3CathedralVignette(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pal: CardRichPalette,
  variant: number,
): void {
  const cx = w * 0.6;
  const cy = h * 0.47;

  // Atmospheric antique-gold cathedral candlelight beams radiating behind rose window
  ctx.save();
  ctx.translate(cx, cy);
  const rayCount = 16;
  for (let i = 0; i < rayCount; i++) {
    const a = (i * Math.PI * 2) / rayCount + variant * 0.14;
    const beamGrad = ctx.createLinearGradient(0, 0, Math.cos(a) * 320, Math.sin(a) * 320);
    beamGrad.addColorStop(0, 'rgba(240, 210, 145, 0.16)');
    beamGrad.addColorStop(0.5, 'rgba(218, 178, 96, 0.05)');
    beamGrad.addColorStop(1, 'rgba(218, 178, 96, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 320, a - 0.075, a + 0.075);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Warm antique-gold cathedral candlelight rose-window halo
  const halo = ctx.createRadialGradient(cx, cy, 12, cx, cy, 225);
  halo.addColorStop(0, 'rgba(240, 210, 145, 0.28)');
  halo.addColorStop(0.4, pal.radiance);
  halo.addColorStop(0.74, 'rgba(218, 176, 92, 0.09)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 140, w, h - 140);

  // Grand Gothic Cathedral Rose Window Filigree Wheel in brushed antique gold
  ctx.save();
  ctx.translate(cx, cy);
  const roseR = 138;

  ctx.strokeStyle = 'rgba(238, 206, 138, 0.38)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, roseR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(238, 206, 138, 0.25)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, roseR * 0.86, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, roseR * 0.44, 0, Math.PI * 2);
  ctx.stroke();

  // 12 tracery spokes & lancet petals
  const petals = 12;
  for (let i = 0; i < petals; i++) {
    const a = (i * Math.PI * 2) / petals;
    ctx.save();
    ctx.rotate(a);

    ctx.strokeStyle = 'rgba(238, 206, 138, 0.32)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(roseR * 0.18, 0);
    ctx.lineTo(roseR * 0.86, 0);
    ctx.stroke();

    // Lancet petal arch between spokes
    ctx.strokeStyle = 'rgba(240, 214, 154, 0.24)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(roseR * 0.66, 0, roseR * 0.16, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    // Outer oculus bead
    ctx.fillStyle = 'rgba(240, 214, 154, 0.38)';
    ctx.beginPath();
    ctx.arc(roseR * 0.93, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // Center antique-gold rosette
  ctx.fillStyle = 'rgba(240, 212, 150, 0.24)';
  ctx.beginPath();
  ctx.arc(0, 0, roseR * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Royal Treasury Cathedral Spires & Vaulted Pavilion Silhouette
  ctx.fillStyle = pal.silhouetteMid;
  ctx.beginPath();
  ctx.moveTo(w * 0.24, h);
  ctx.lineTo(w * 0.24, h * 0.62);
  ctx.lineTo(w * 0.32, h * 0.49);
  ctx.lineTo(w * 0.4, h * 0.62);
  ctx.lineTo(w * 0.46, h * 0.64);
  ctx.lineTo(w * 0.6, h * 0.52);
  ctx.lineTo(w * 0.74, h * 0.64);
  ctx.lineTo(w * 0.8, h * 0.62);
  ctx.lineTo(w * 0.88, h * 0.47);
  ctx.lineTo(w * 0.96, h * 0.62);
  ctx.lineTo(w, h * 0.64);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Stepped marble royal dais foreground
  ctx.fillStyle = pal.silhouetteNear;
  ctx.beginPath();
  ctx.moveTo(w * 0.22, h);
  ctx.lineTo(w * 0.3, h * 0.86);
  ctx.lineTo(w * 0.92, h * 0.86);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(248, 218, 134, 0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.3, h * 0.86);
  ctx.lineTo(w * 0.92, h * 0.86);
  ctx.stroke();

  // Monumental Imperial Jewel Spire centerpiece rising before the rose window
  const sx = w * 0.62;
  const sy = h * 0.86;
  drawFacetedCrystalSpire(ctx, sx - 58, sy + 2, 34, 128, -0.32, pal);
  drawFacetedCrystalSpire(ctx, sx + 58, sy + 2, 34, 128, 0.32, pal);
  drawFacetedCrystalSpire(ctx, sx - 28, sy + 2, 42, 178, -0.14, pal);
  drawFacetedCrystalSpire(ctx, sx + 28, sy + 2, 42, 178, 0.14, pal);
  drawFacetedCrystalSpire(ctx, sx, sy + 2, 60, 248, 0, pal);

  // Subtle candlelit gold finials & oil catchlights
  drawSparkleMote(ctx, sx, sy - 248, 6.5, 'rgba(242, 220, 168, 0.60)');
  drawSparkleMote(ctx, sx - 54, sy - 165, 4.2, 'rgba(240, 216, 162, 0.52)');
  drawSparkleMote(ctx, sx + 58, sy - 160, 4.2, 'rgba(240, 216, 162, 0.52)');
  drawSparkleMote(ctx, cx - 108, cy - 68, 3.6, 'rgba(238, 212, 156, 0.46)');
  drawSparkleMote(ctx, cx + 114, cy - 54, 3.6, 'rgba(238, 212, 156, 0.46)');
}

/**
 * Museum-grade Edge-to-Edge Development Card Front Texture (512x704).
 * Composites bespoke 16th-century chiaroscuro oil paintings underneath dynamic
 * gilded hairlines, engraved prestige points, brass-bezel gem bonus, and sculpted
 * cost medallions — with seamless procedural fallback while loading or pending.
 */
export function getCardFrontTextureV2(card: DevelopmentCard): THREE.CanvasTexture {
  return createAsyncArtTexture(
    `card-front-v7-${card.id}`,
    512,
    704,
    getCardArtUrl(card.id),
    (ctx, w, h, artImg) => {
      const pal = CARD_PALETTES_V2[card.bonus];
      const headerH = 144;

      if (artImg) {
        // 1A. Full-bleed museum-grade Renaissance oil painting edge-to-edge
        ctx.drawImage(artImg, 0, 0, w, h);

        // Whisper-fine woven canvas grain + warm Flemish varnish glaze
        drawLinenTexture(ctx, w, h, 0.014, 0.018, 4);
        ctx.fillStyle = 'rgba(196, 152, 74, 0.028)';
        ctx.fillRect(0, headerH, w, h - headerH);

        // Soft dark legibility cushion pooling behind lower-left cost medallions
        const costVig = ctx.createRadialGradient(78, h - 140, 18, 78, h - 140, 225);
        costVig.addColorStop(0, 'rgba(5, 7, 13, 0.50)');
        costVig.addColorStop(0.58, 'rgba(5, 7, 13, 0.18)');
        costVig.addColorStop(1, 'rgba(5, 7, 13, 0)');
        ctx.fillStyle = costVig;
        ctx.fillRect(0, headerH, w * 0.62, h - headerH);

        // Subtle perimeter vignette so the brushed-gold outer hairline gleams cleanly
        const edgeVig = ctx.createRadialGradient(
          w * 0.52,
          h * 0.5,
          w * 0.36,
          w * 0.5,
          h * 0.5,
          h * 0.64,
        );
        edgeVig.addColorStop(0, 'rgba(0, 0, 0, 0)');
        edgeVig.addColorStop(0.78, 'rgba(0, 0, 0, 0.11)');
        edgeVig.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
        ctx.fillStyle = edgeVig;
        ctx.fillRect(0, 0, w, h);

        // 3A. Translucent smoked-velvet header glaze letting the top painting breathe through
        const headerGrad = ctx.createLinearGradient(0, 0, 0, headerH);
        headerGrad.addColorStop(0, 'rgba(16, 17, 24, 0.34)');
        headerGrad.addColorStop(0.5, 'rgba(10, 12, 19, 0.46)');
        headerGrad.addColorStop(1, 'rgba(8, 10, 16, 0.60)');
        ctx.fillStyle = headerGrad;
        ctx.fillRect(0, 0, w, headerH);
      } else {
        // 1B. Procedural Renaissance oil-glaze backdrop fallback
        const bgGrad = ctx.createLinearGradient(0, 0, w * 0.78, h);
        bgGrad.addColorStop(0, pal.bgTop);
        bgGrad.addColorStop(0.52, pal.bgMid);
        bgGrad.addColorStop(1, pal.bgDeep);
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // Subtle tactile woven canvas linen texture across the entire card
        drawLinenTexture(ctx, w, h, 0.032, 0.04, 4);

        // 2B. Bespoke Tier-Based Renaissance Scenic Vignette
        if (card.tier === 1) {
          drawTier1MineVignette(ctx, w, h, pal, card.artVariant);
        } else if (card.tier === 2) {
          drawTier2GuildVignette(ctx, w, h, pal, card.artVariant);
        } else {
          drawTier3CathedralVignette(ctx, w, h, pal, card.artVariant);
        }

        // Subtle antique Flemish oil-varnish warm candlelit glaze unifying the vignette
        ctx.fillStyle = 'rgba(196, 152, 74, 0.055)';
        ctx.fillRect(0, headerH, w, h - headerH);

        // Soft dark legibility shadow pooling behind the lower-left cost medallions
        const costVig = ctx.createRadialGradient(78, h - 140, 20, 78, h - 140, 240);
        costVig.addColorStop(0, 'rgba(5, 8, 15, 0.62)');
        costVig.addColorStop(0.6, 'rgba(5, 8, 15, 0.25)');
        costVig.addColorStop(1, 'rgba(5, 8, 15, 0)');
        ctx.fillStyle = costVig;
        ctx.fillRect(0, headerH, w * 0.65, h - headerH);

        // Subtle rich edge vignette around perimeter so the gold hairline gleams cleanly
        const edgeVig = ctx.createRadialGradient(
          w * 0.52,
          h * 0.48,
          w * 0.34,
          w * 0.5,
          h * 0.5,
          h * 0.62,
        );
        edgeVig.addColorStop(0, 'rgba(0, 0, 0, 0)');
        edgeVig.addColorStop(0.76, 'rgba(0, 0, 0, 0.14)');
        edgeVig.addColorStop(1, 'rgba(0, 0, 0, 0.38)');
        ctx.fillStyle = edgeVig;
        ctx.fillRect(0, 0, w, h);

        // 3B. Translucent warm velvet/parchment header band seamlessly meeting the card edge
        const headerGrad = ctx.createLinearGradient(0, 0, 0, headerH);
        headerGrad.addColorStop(0, 'rgba(244, 232, 204, 0.18)');
        headerGrad.addColorStop(0.45, 'rgba(18, 20, 28, 0.38)');
        headerGrad.addColorStop(1, 'rgba(10, 11, 18, 0.56)');
        ctx.fillStyle = headerGrad;
        ctx.fillRect(0, 0, w, headerH);
      }

    // Subtle warm beeswax champagne top highlight shimmer inside header
    const topShimmer = ctx.createLinearGradient(0, 0, w, 0);
    topShimmer.addColorStop(0, 'rgba(244, 228, 186, 0.06)');
    topShimmer.addColorStop(0.5, 'rgba(244, 228, 186, 0.14)');
    topShimmer.addColorStop(1, 'rgba(244, 228, 186, 0.05)');
    ctx.fillStyle = topShimmer;
    ctx.fillRect(0, 0, w, 24);

    // Double hairline antique-gold header rule + centered diamond ornament
    const ruleGrad = ctx.createLinearGradient(12, 0, w - 12, 0);
    ruleGrad.addColorStop(0, '#8f6922');
    ruleGrad.addColorStop(0.28, '#e8c46a');
    ruleGrad.addColorStop(0.5, '#fff4ca');
    ruleGrad.addColorStop(0.72, '#e8c46a');
    ruleGrad.addColorStop(1, '#8f6922');
    ctx.fillStyle = ruleGrad;
    ctx.fillRect(10, headerH - 1.5, w - 20, 3.2);

    ctx.fillStyle = 'rgba(244, 212, 134, 0.55)';
    ctx.fillRect(20, headerH + 5, w - 40, 1.2);

    drawGoldDiamondLozenge(ctx, w * 0.5, headerH + 1, 9, 6.5);

    // 4. Single Sleek Gilded Outer Hairline Border + Delicate Inner Filigree + Corner Flourishes
    const goldFrameGrad = ctx.createLinearGradient(0, 0, w, h);
    if (card.tier === 3) {
      goldFrameGrad.addColorStop(0, '#fff3c4');
      goldFrameGrad.addColorStop(0.32, '#ebbf52');
      goldFrameGrad.addColorStop(0.65, '#cfa038');
      goldFrameGrad.addColorStop(1, '#f8db7a');
    } else if (card.tier === 2) {
      goldFrameGrad.addColorStop(0, '#fce9b2');
      goldFrameGrad.addColorStop(0.4, '#dca945');
      goldFrameGrad.addColorStop(0.75, '#b88329');
      goldFrameGrad.addColorStop(1, '#ecc366');
    } else {
      goldFrameGrad.addColorStop(0, '#f4e6c6');
      goldFrameGrad.addColorStop(0.38, '#cfa963');
      goldFrameGrad.addColorStop(0.72, '#a38142');
      goldFrameGrad.addColorStop(1, '#e6cd94');
    }

    // Primary single satin gold hairline (concentric with physical 29.5px rounded corner -> r = 20)
    traceRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
    ctx.strokeStyle = goldFrameGrad;
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // Whisper-fine inner filigree hairline (inset = 19, concentric r = 11)
    traceRoundedRect(ctx, 19, 19, w - 38, h - 38, 11);
    ctx.strokeStyle = 'rgba(248, 224, 158, 0.36)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Tiny Renaissance corner flourishes
    drawCornerFlourishes(
      ctx,
      w,
      h,
      19,
      'rgba(248, 224, 158, 0.52)',
      'rgba(255, 242, 196, 0.68)',
      22,
    );

    // 5. Top-left Prestige Points — tall, stately cap-height Roman lining serif numerals (replaces Georgia's squat oldstyle 1/2)
    if (card.points > 0) {
      ctx.save();
      ctx.font = '700 88px "Cinzel", "Times New Roman", "Baskerville", serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      // Soft grounded drop shadow
      ctx.shadowColor = 'rgba(4, 7, 14, 0.85)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 4;

      const ptGrad = ctx.createLinearGradient(0, 28, 0, 120);
      ptGrad.addColorStop(0, '#fffdf5');
      ptGrad.addColorStop(0.55, '#fae9be');
      ptGrad.addColorStop(1, '#d9b35f');

      ctx.fillStyle = ptGrad;
      ctx.fillText(String(card.points), 44, 78);

      // Whisper-thin warm bronze contour for crisp readability
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(30, 22, 10, 0.55)';
      ctx.strokeText(String(card.points), 44, 78);
      ctx.restore();
    }

    // 6. Top-right Permanent Gem Bonus cradled in an engraved circular brass bezel recess
    const gemCx = w - 84;
    const gemCy = 74;
    ctx.save();
    // Recessed dark velvet jewel setting dish
    const dishGrad = ctx.createRadialGradient(gemCx - 8, gemCy - 10, 4, gemCx, gemCy, 50);
    dishGrad.addColorStop(0, 'rgba(28, 34, 48, 0.82)');
    dishGrad.addColorStop(0.7, 'rgba(10, 14, 22, 0.88)');
    dishGrad.addColorStop(1, 'rgba(4, 6, 12, 0.94)');
    ctx.beginPath();
    ctx.arc(gemCx, gemCy, 49, 0, Math.PI * 2);
    ctx.fillStyle = dishGrad;
    ctx.fill();

    // Satin brushed gold bezel ring around recess
    const bezelGrad = ctx.createLinearGradient(
      gemCx - 48,
      gemCy - 48,
      gemCx + 48,
      gemCy + 48,
    );
    bezelGrad.addColorStop(0, '#fff4cc');
    bezelGrad.addColorStop(0.45, '#ddb14e');
    bezelGrad.addColorStop(1, '#855c18');
    ctx.beginPath();
    ctx.arc(gemCx, gemCy, 49, 0, Math.PI * 2);
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = bezelGrad;
    ctx.stroke();

    // Fine inner engraved setting ring
    ctx.beginPath();
    ctx.arc(gemCx, gemCy, 43.5, 0, Math.PI * 2);
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = 'rgba(255, 240, 192, 0.34)';
    ctx.stroke();

    // 4 tiny cardinal gold setting prongs
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.arc(gemCx + Math.cos(a) * 48.5, gemCy + Math.sin(a) * 48.5, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = '#fce7a4';
      ctx.fill();
    }
    ctx.restore();

    // Full-size razor-sharp painted lapidary gemstone (paired with exact per-facet normalMap & clearcoatMap!)
    drawGemIcon(ctx, card.bonus, gemCx, gemCy, 42);

    // 7. Luxury Sculpted Gem-Enamel Cost Medallions (bottom-left stack)
    const costs = GEM_COLORS.map((c) => [c, card.cost[c]] as const).filter(
      ([, amt]) => amt > 0,
    );
    const medR = 35.5;
    const stepY = 82;
    const startY = h - 70;
    const bx = 76;

    costs.forEach(([gemColor, amount], idx) => {
      const by = startY - idx * stepY;
      const gMeta = GEM_META[gemColor];

      ctx.save();
      // Grounded drop shadow
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 11;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 4;

      // Rich glossy spherical cabochon enamel gradient
      const enamelGrad = ctx.createRadialGradient(
        bx - 11,
        by - 12,
        3,
        bx,
        by,
        medR,
      );
      enamelGrad.addColorStop(0, gMeta.lightHex);
      enamelGrad.addColorStop(0.58, gMeta.hex);
      enamelGrad.addColorStop(1, gMeta.darkHex);

      ctx.beginPath();
      ctx.arc(bx, by, medR, 0, Math.PI * 2);
      ctx.fillStyle = enamelGrad;
      ctx.fill();

      // Clear shadow for surface highlights & fine bezel
      ctx.shadowColor = 'transparent';

      // Delicate upper-left glass cabochon reflection crescent
      ctx.save();
      ctx.beginPath();
      ctx.arc(bx, by, medR - 2.5, 0, Math.PI * 2);
      ctx.clip();
      const gloss = ctx.createRadialGradient(
        bx - 12,
        by - 16,
        2,
        bx - 10,
        by - 12,
        medR * 0.78,
      );
      gloss.addColorStop(0, 'rgba(248, 238, 216, 0.34)');
      gloss.addColorStop(0.55, 'rgba(244, 232, 204, 0.07)');
      gloss.addColorStop(1, 'rgba(244, 232, 204, 0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(bx - medR, by - medR, medR * 2, medR * 2);
      ctx.restore();

      // Refined thin antique-champagne gold bezel ring (sleek brushed steel for white diamond)
      const rimGrad = ctx.createLinearGradient(
        bx - medR,
        by - medR,
        bx + medR,
        by + medR,
      );
      if (gemColor === 'white') {
        rimGrad.addColorStop(0, '#64748b');
        rimGrad.addColorStop(0.5, '#334155');
        rimGrad.addColorStop(1, '#1e293b');
      } else {
        rimGrad.addColorStop(0, '#fff3c4');
        rimGrad.addColorStop(0.5, '#dfb556');
        rimGrad.addColorStop(1, '#8c631c');
      }
      ctx.beginPath();
      ctx.arc(bx, by, medR, 0, Math.PI * 2);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = rimGrad;
      ctx.stroke();

      // Crisp high-contrast cost numeral
      ctx.font = '800 42px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = gMeta.textHex;
      if (gemColor !== 'white') {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetY = 1.5;
      }
      ctx.fillText(String(amount), bx, by + 2);
      ctx.restore();
    });

    // 8. Subtle Brushed-Gold Tier Diamond Lozenges at bottom-right
    for (let t = 0; t < card.tier; t++) {
      const ly = h - 50 - t * 26;
      drawGoldDiamondLozenge(ctx, w - 48, ly, 7.2, 10.2);
    }
    },
  );
}

/**
 * Paired non-color PBR maps for V2 Edge-to-Edge Development Card Fronts.
 * Matte woven linen cardstock (~0.76) with satin brushed gold ONLY on the single
 * border, filigree, header rule, gem bezel, and tier hallmarks.
 */
export interface CardFrontPbrBundle {
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  clearcoatMap: THREE.CanvasTexture;
}

const cardFrontPbrCache = new Map<string, CardFrontPbrBundle>();

/**
 * Paired non-color PBR maps for V2 Edge-to-Edge Development Card Fronts (cached per tier + bonus gem):
 * - Card artwork & linen paper: pure matte dielectric (`roughness ~ 0.86`, `metalness = 0`, `clearcoat = 0`)
 *   so oil paintings & cost numbers stay 100% glare-free from every angle.
 * - Gold foil borders, filigree, header rule & circular bezel ring: satin brushed gold (`roughness ~ 0.34`, `metalness = 0.78`).
 * - Top-right gemstone polygon: pure dielectric (`metalness = 0.0` so colors NEVER turn dark or muddy!)
 *   paired with `roughness = 0.08`, `clearcoatMap = 1.0`, and an exact pixel-aligned multi-facet tangent-space
 *   `normalMap` so every cut facet catches crisp, living, angle-dependent crystal fire!
 */
export function getCardPbrMapsV2(
  tier: CardTier,
  bonus: GemColor,
): CardFrontPbrBundle {
  const key = `card-front-pbr-v7-t${tier}-${bonus}`;
  const cached = cardFrontPbrCache.get(key);
  if (cached) return cached;

  const gpu = getGpuProfile();
  const w = 512;
  const h = 704;
  const headerH = 144;
  const gemCx = w - 84;
  const gemCy = 74;

  const drawTierLozengesMask = (ctx: CanvasRenderingContext2D, fill: string) => {
    ctx.fillStyle = fill;
    for (let t = 0; t < tier; t++) {
      const cx = w - 48;
      const cy = h - 50 - t * 26;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10.5);
      ctx.lineTo(cx + 7.5, cy);
      ctx.lineTo(cx, cy + 10.5);
      ctx.lineTo(cx - 7.5, cy);
      ctx.closePath();
      ctx.fill();
    }
  };

  // Deduplicated across bonus colors (only 3 tier maps total instead of 15) at 0.5x (256x352): -95% VRAM!
  const metalnessMap = createV2DataTexture(
    `card-front-pbr-v7-metal-t${tier}`,
    w,
    h,
    (ctx) => {
      // Pure dielectric across card linen, artwork, cost badges, AND gemstone interior
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      // Satin brushed gold-leaf metalness strictly on hairline borders, header rule, bezel ring & tier pips
      traceRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
      ctx.strokeStyle = '#c4c4c4';
      ctx.lineWidth = 5;
      ctx.stroke();

      traceRoundedRect(ctx, 19, 19, w - 38, h - 38, 11);
      ctx.strokeStyle = '#9c9c9c';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = '#c4c4c4';
      ctx.fillRect(10, headerH - 1.5, w - 20, 3.5);
      ctx.fillStyle = '#909090';
      ctx.fillRect(20, headerH + 5, w - 40, 1.5);
      ctx.beginPath();
      ctx.moveTo(w * 0.5, headerH - 6);
      ctx.lineTo(w * 0.5 + 9, headerH + 1);
      ctx.lineTo(w * 0.5, headerH + 8);
      ctx.lineTo(w * 0.5 - 9, headerH + 1);
      ctx.closePath();
      ctx.fillStyle = '#c8c8c8';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(gemCx, gemCy, 49, 0, Math.PI * 2);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#c8c8c8';
      ctx.stroke();

      drawTierLozengesMask(ctx, '#c4c4c4');
    },
    false,
    0.5,
  );

  // Deduplicated across tiers (only 5 gem maps total instead of 15) at 0.5x (256x352): -92% VRAM!
  const roughnessMap = createV2DataTexture(
    `card-front-pbr-v7-rough-${bonus}`,
    w,
    h,
    (ctx) => {
      // Velvety matte museum linen cardstock (~0.86) across artwork & header
      ctx.fillStyle = '#dbdbdb';
      ctx.fillRect(0, 0, w, h);
      drawLinenTexture(ctx, w, h, 0.035, 0.045, 3);

      // Satin brushed gold-leaf border, filigree, header rule & circular bezel ring (~0.34)
      traceRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
      ctx.strokeStyle = '#585858';
      ctx.lineWidth = 5.5;
      ctx.stroke();

      traceRoundedRect(ctx, 19, 19, w - 38, h - 38, 11);
      ctx.strokeStyle = '#6c6c6c';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = '#585858';
      ctx.fillRect(10, headerH - 1.5, w - 20, 3.5);

      ctx.beginPath();
      ctx.arc(gemCx, gemCy, 49, 0, Math.PI * 2);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#525252';
      ctx.stroke();

      // Optically polished Mohs 9-10 crystal gloss (~0.07) strictly inside the cut gemstone polygon!
      drawGemSilhouetteMask(ctx, bonus, gemCx, gemCy, 42, '#121212');
    },
    false,
    0.5,
  );

  // Deduplicated across tiers (only 5 gem normal maps total instead of 15!)
  const normalMap = createV2DataTexture(
    `card-front-pbr-v7-normal-${bonus}`,
    w,
    h,
    (ctx) => {
      // Flat neutral tangent-space normal (0, 0, +1) everywhere on card linen & artwork
      ctx.fillStyle = 'rgb(128,128,255)';
      ctx.fillRect(0, 0, w, h);

      // Subtle crisp tangent bevel on circular gold bezel rim
      const bezelR = 49;
      for (let i = 0; i < 32; i++) {
        const a0 = (i / 32) * Math.PI * 2;
        const a1 = ((i + 1) / 32) * Math.PI * 2;
        const am = (a0 + a1) * 0.5;
        const nx = Math.cos(am) * 0.28;
        const ny = -Math.sin(am) * 0.28;
        const nz = 0.96;
        ctx.strokeStyle = `rgb(${Math.round((nx * 0.5 + 0.5) * 255)},${Math.round((ny * 0.5 + 0.5) * 255)},${Math.round((nz * 0.5 + 0.5) * 255)})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(gemCx, gemCy, bezelR, a0, a1 + 0.02);
        ctx.stroke();
      }

      // Pixel-aligned multi-facet 3D crystal normals strictly over the painted gemstone facets!
      drawGemFacetNormalMap(ctx, bonus, gemCx, gemCy, 42);
    },
    true,
    gpu.cardNormalScale,
  );

  // Deduplicated across tiers (only 5 gem mask maps total instead of 15) at 0.5x (256x352)!
  const clearcoatMap = createV2DataTexture(
    `card-front-pbr-v7-gemmask-${bonus}`,
    w,
    h,
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      drawGemSilhouetteMask(ctx, bonus, gemCx, gemCy, 42, '#ffffff');
    },
    false,
    0.5,
  );

  const bundle: CardFrontPbrBundle = {
    roughnessMap,
    metalnessMap,
    normalMap,
    clearcoatMap,
  };
  cardFrontPbrCache.set(key, bundle);
  return bundle;
}

// ============================================================================
// 4. EDGE-TO-EDGE CARD BACK V2 + PAIRED PBR MAPS
// ============================================================================

const CARD_BACK_STYLES_V2: Record<
  CardTier,
  { bg1: string; bg2: string; bg3: string; glow: string; label: string }
> = {
  1: {
    bg1: '#1a543f',
    bg2: '#0f3326',
    bg3: '#071b14',
    glow: 'rgba(164, 198, 160, 0.15)',
    label: 'I',
  },
  2: {
    bg1: '#7d4614',
    bg2: '#4a2709',
    bg3: '#241204',
    glow: 'rgba(236, 198, 114, 0.18)',
    label: 'II',
  },
  3: {
    bg1: '#3c2564',
    bg2: '#22143d',
    bg3: '#100920',
    glow: 'rgba(218, 192, 148, 0.16)',
    label: 'III',
  },
};

/** Subtle Renaissance damask diamond lattice watermark */
function drawDamaskLattice(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cellSize: number,
  lineStyle: string,
  dotStyle: string,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.strokeStyle = lineStyle;
  ctx.lineWidth = 1.1;

  for (let d = -h; d < w + h; d += cellSize) {
    ctx.beginPath();
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d + h, y + h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x + d, y + h);
    ctx.lineTo(x + d + h, y);
    ctx.stroke();
  }

  // Tiny damask quatrefoil florets at lattice intersections
  ctx.fillStyle = dotStyle;
  const half = cellSize * 0.5;
  for (let gx = x; gx <= x + w + cellSize; gx += half) {
    for (let gy = y; gy <= y + h + cellSize; gy += half) {
      const ix = Math.round((gx - x) / half);
      const iy = Math.round((gy - y) / half);
      if ((ix + iy) % 2 !== 0) continue;
      ctx.beginPath();
      ctx.moveTo(gx, gy - 4);
      ctx.lineTo(gx + 4, gy);
      ctx.lineTo(gx, gy + 4);
      ctx.lineTo(gx - 4, gy);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();
}

/** Edge-to-Edge Ornate Card Back Texture V2 (1024x1408 2x HiDPI, classical gilded diamond & velvet design) */
export function getCardBackTextureV2(tier: CardTier): THREE.CanvasTexture {
  return createV2Texture(
    `card-back-v6-t${tier}`,
    512,
    704,
    (ctx, w, h) => {
    const st = CARD_BACK_STYLES_V2[tier];
    const cx = w * 0.5;
    const cy = h * 0.44;

    // 1. Edge-to-edge rich velvet gradient (ZERO dark outer padding!)
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, st.bg1);
    bg.addColorStop(0.54, st.bg2);
    bg.addColorStop(1, st.bg3);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    drawLinenTexture(ctx, w, h, 0.028, 0.036, 4);

    // Subtle central jewel radiance
    const rad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 290);
    rad.addColorStop(0, st.glow);
    rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    // Intricate Renaissance damask diamond lattice inside inner frame
    drawDamaskLattice(
      ctx,
      24,
      24,
      w - 48,
      h - 48,
      46,
      'rgba(246, 214, 134, 0.11)',
      'rgba(255, 238, 182, 0.12)',
    );

    // Perimeter depth vignette
    const vig = ctx.createRadialGradient(cx, h * 0.5, 160, cx, h * 0.5, 420);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.36)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // 2. Single crisp metallic antique-gold outer frame + delicate inner filigree
    const goldGrad = ctx.createLinearGradient(0, 0, w, h);
    goldGrad.addColorStop(0, '#fff2c2');
    goldGrad.addColorStop(0.42, '#dfb24a');
    goldGrad.addColorStop(0.75, '#b68324');
    goldGrad.addColorStop(1, '#f4d378');

    traceRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
    ctx.strokeStyle = goldGrad;
    ctx.lineWidth = 5;
    ctx.stroke();

    traceRoundedRect(ctx, 21, 21, w - 42, h - 42, 11);
    ctx.strokeStyle = 'rgba(248, 224, 158, 0.48)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    drawCornerFlourishes(
      ctx,
      w,
      h,
      21,
      'rgba(248, 224, 158, 0.62)',
      '#f7d982',
      28,
    );

    // 3. Engraved "SPLENDOR" filigree header wordmark
    ctx.save();
    ctx.font = '600 24px "Cinzel", "Times New Roman", "Baskerville", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 241, 198, 0.78)';
    ctx.fillText('S P L E N D O R', cx, 78);

    // Tiny flanking ornamental hairlines
    ctx.strokeStyle = 'rgba(246, 214, 134, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(64, 78);
    ctx.lineTo(132, 78);
    ctx.moveTo(w - 132, 78);
    ctx.lineTo(w - 64, 78);
    ctx.stroke();
    ctx.restore();

    // 4. Sculpted Central Antique-Gold Diamond Cartouche
    ctx.save();
    ctx.translate(cx, cy);

    // Subtle filigree compass halo behind cartouche
    ctx.strokeStyle = 'rgba(246, 214, 134, 0.24)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 134, 0, Math.PI * 2);
    ctx.stroke();

    // Outer rotated square diamond frame
    ctx.rotate(Math.PI / 4);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;

    const cartGrad = ctx.createLinearGradient(-92, -92, 92, 92);
    cartGrad.addColorStop(0, 'rgba(18, 20, 30, 0.84)');
    cartGrad.addColorStop(1, 'rgba(6, 8, 14, 0.92)');
    ctx.fillStyle = cartGrad;
    ctx.fillRect(-88, -88, 176, 176);

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = goldGrad;
    ctx.lineWidth = 5.5;
    ctx.strokeRect(-88, -88, 176, 176);

    // Inner hairline diamond
    ctx.strokeStyle = 'rgba(255, 238, 186, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-76, -76, 152, 152);
    ctx.restore();

    // 4 cardinal diamond accents at cartouche vertices
    for (const [dx, dy] of [
      [0, -134],
      [134, 0],
      [0, 134],
      [-134, 0],
    ] as const) {
      drawGoldDiamondLozenge(ctx, cx + dx, cy + dy, 6.5, 6.5);
    }

    // Sculpted Serif Roman Numeral I / II / III
    ctx.save();
    ctx.font = '700 94px "Cinzel", "Times New Roman", "Baskerville", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;

    const numGrad = ctx.createLinearGradient(0, cy - 42, 0, cy + 44);
    numGrad.addColorStop(0, '#fffbef');
    numGrad.addColorStop(0.55, '#f5d988');
    numGrad.addColorStop(1, '#c89738');
    ctx.fillStyle = numGrad;
    ctx.fillText(st.label, cx, cy + 4);
    ctx.restore();

    // 5. Faceted Gold Tier Lozenges positioned cleanly above deck count medallion zone
    const lozY = h - 208;
    const spacing = 42;
    const startX = cx - ((tier - 1) * spacing) / 2;
    for (let i = 0; i < tier; i++) {
      drawGoldDiamondLozenge(ctx, startX + i * spacing, lozY, 10, 14);
    }
  }, THREE.SRGBColorSpace, getGpuProfile().cardBackSupersample);
}

/** Paired non-color PBR maps for V2 Edge-to-Edge Procedural Card Backs */
export function getCardBackPbrMapsV2(tier: CardTier): PbrMapSet {
  const key = `card-back-pbr-v6-t${tier}`;
  const cached = v2PbrCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 704;
  const cx = w * 0.5;
  const cy = h * 0.44;
  const label = CARD_BACK_STYLES_V2[tier].label;
  const lozY = h - 208;
  const spacing = 42;
  const startX = cx - ((tier - 1) * spacing) / 2;

  const drawFoil = (
    ctx: CanvasRenderingContext2D,
    primary: string,
    secondary: string,
    innerFill: string,
  ) => {
    traceRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
    ctx.strokeStyle = primary;
    ctx.lineWidth = 6;
    ctx.stroke();

    traceRoundedRect(ctx, 21, 21, w - 42, h - 42, 11);
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = innerFill;
    ctx.fillRect(-88, -88, 176, 176);
    ctx.strokeStyle = primary;
    ctx.lineWidth = 6.5;
    ctx.strokeRect(-88, -88, 176, 176);
    ctx.restore();

    ctx.font = '700 94px "Cinzel", "Times New Roman", "Baskerville", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = primary;
    ctx.fillText(label, cx, cy + 4);

    ctx.font = '600 24px "Cinzel", "Times New Roman", "Baskerville", serif';
    ctx.fillStyle = secondary;
    ctx.fillText('S P L E N D O R', cx, 78);

    ctx.fillStyle = primary;
    for (let i = 0; i < tier; i++) {
      const lx = startX + i * spacing;
      ctx.beginPath();
      ctx.moveTo(lx, lozY - 14);
      ctx.lineTo(lx + 10, lozY);
      ctx.lineTo(lx, lozY + 14);
      ctx.lineTo(lx - 10, lozY);
      ctx.closePath();
      ctx.fill();
    }
  };

  const metalnessMap = createV2DataTexture(`${key}-metal`, w, h, (ctx) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    drawFoil(ctx, '#888888', '#686868', '#000000');
  }, false, 0.5);

  const roughnessMap = createV2DataTexture(`${key}-rough`, w, h, (ctx) => {
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(0, 0, w, h);
    drawLinenTexture(ctx, w, h, 0.045, 0.055, 3);
    drawFoil(ctx, '#767676', '#8a8a8a', '#c8c8c8');
  }, false, 0.5);

  const bumpMap = createV2DataTexture(`${key}-bump`, w, h, (ctx) => {
    ctx.fillStyle = '#747474';
    ctx.fillRect(0, 0, w, h);
    drawLinenTexture(ctx, w, h, 0.035, 0.035, 3);
    drawFoil(ctx, '#c4c4c4', '#a4a4a4', '#686868');
  }, false, 0.5);

  const bundle: PbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  v2PbrCache.set(key, bundle);
  return bundle;
}

const sharedCardBackMatCache = new Map<CardTier, THREE.MeshStandardMaterial>();

/** Shared per-tier card-back material (reused across DeckStack & flying CardMesh instances) */
export function getSharedCardBackMaterial(tier: CardTier): THREE.MeshStandardMaterial {
  const existing = sharedCardBackMatCache.get(tier);
  if (existing) return existing;
  const backTex = getCardBackTextureV2(tier);
  const backPbr = getCardBackPbrMapsV2(tier);
  const mat = applyCrispMapLodBias(
    new THREE.MeshStandardMaterial({
      map: backTex,
      roughnessMap: backPbr.roughnessMap,
      metalnessMap: backPbr.metalnessMap,
      bumpMap: backPbr.bumpMap,
      bumpScale: 0.0028,
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: 0.36,
    }),
  );
  sharedCardBackMatCache.set(tier, mat);
  return mat;
}

// ============================================================================
// 5. EDGE-TO-EDGE NOBLE PLAQUE V2 + PAIRED PBR MAPS
// ============================================================================

const NOBLE_PALETTES_V2: readonly { p1: string; p2: string; p3: string; gold: string }[] = [
  { p1: '#631f34', p2: '#39101d', p3: '#1b060d', gold: '#f4ca6c' },
  { p1: '#1e3c64', p2: '#10233d', p3: '#071120', gold: '#ecc76e' },
  { p1: '#1a5241', p2: '#0d3126', p3: '#061913', gold: '#f1cf86' },
  { p1: '#4d2661', p2: '#2c1438', p3: '#14081b', gold: '#f4d36a' },
  { p1: '#693718', p2: '#3d1e0c', p3: '#1d0d04', gold: '#f6cb64' },
];

/** Sculpted multi-toned 24k gold Royal Crown Crest */
function drawSculptedRoyalCrown(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  goldHex: string,
): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;

  // Crown body silhouette
  const bodyGrad = ctx.createLinearGradient(rx - 70, ry - 48, rx + 70, ry + 42);
  bodyGrad.addColorStop(0, '#fff4c4');
  bodyGrad.addColorStop(0.38, goldHex);
  bodyGrad.addColorStop(0.72, '#c8922c');
  bodyGrad.addColorStop(1, '#7c5112');

  ctx.beginPath();
  ctx.moveTo(rx - 62, ry + 34);
  ctx.lineTo(rx - 74, ry - 26);
  ctx.lineTo(rx - 30, ry + 4);
  ctx.lineTo(rx, ry - 52);
  ctx.lineTo(rx + 30, ry + 4);
  ctx.lineTo(rx + 74, ry - 26);
  ctx.lineTo(rx + 62, ry + 34);
  ctx.closePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.shadowColor = 'transparent';

  // Sculpted left sunlit facet on center peak
  ctx.beginPath();
  ctx.moveTo(rx, ry - 52);
  ctx.lineTo(rx, ry + 34);
  ctx.lineTo(rx - 30, ry + 4);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 252, 232, 0.34)';
  ctx.fill();

  // Right shaded bevel on center peak
  ctx.beginPath();
  ctx.moveTo(rx, ry - 52);
  ctx.lineTo(rx + 30, ry + 4);
  ctx.lineTo(rx, ry + 34);
  ctx.closePath();
  ctx.fillStyle = 'rgba(84, 46, 8, 0.28)';
  ctx.fill();

  // Crisp gold contour
  ctx.strokeStyle = 'rgba(255, 248, 218, 0.72)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(rx - 62, ry + 34);
  ctx.lineTo(rx - 74, ry - 26);
  ctx.lineTo(rx - 30, ry + 4);
  ctx.lineTo(rx, ry - 52);
  ctx.lineTo(rx + 30, ry + 4);
  ctx.lineTo(rx + 74, ry - 26);
  ctx.lineTo(rx + 62, ry + 34);
  ctx.closePath();
  ctx.stroke();

  // Crown embossed circlet base band
  const bandGrad = ctx.createLinearGradient(rx - 64, ry + 36, rx + 64, ry + 56);
  bandGrad.addColorStop(0, '#fff2bf');
  bandGrad.addColorStop(0.5, '#e2b249');
  bandGrad.addColorStop(1, '#8c5d16');
  traceRoundedRect(ctx, rx - 64, ry + 37, 128, 17, 5);
  ctx.fillStyle = bandGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 40, 8, 0.65)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Inlaid jewel cabochons along crown band (antique sapphire, crimson ruby, Florentine emerald)
  const jewels: readonly [number, string, string][] = [
    [rx - 38, '#7aa4d4', '#1e4280'],
    [rx, '#dc7b84', '#8f182d'],
    [rx + 38, '#5eb388', '#0e593b'],
  ];
  for (const [jx, jLight, jDark] of jewels) {
    const jGrad = ctx.createRadialGradient(jx - 2, ry + 43, 1, jx, ry + 45.5, 6);
    jGrad.addColorStop(0, jLight);
    jGrad.addColorStop(1, jDark);
    ctx.beginPath();
    ctx.arc(jx, ry + 45.5, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = jGrad;
    ctx.fill();
    ctx.strokeStyle = '#efe0b8';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  // Crown finial pearls
  const finials: readonly [number, number, number][] = [
    [rx, ry - 56, 7.5],
    [rx - 75, ry - 30, 6],
    [rx + 75, ry - 30, 6],
  ];
  for (const [fx, fy, fr] of finials) {
    const pGrad = ctx.createRadialGradient(fx - 2, fy - 2, 1, fx, fy, fr);
    pGrad.addColorStop(0, '#f6ebd0');
    pGrad.addColorStop(0.55, '#e8cf90');
    pGrad.addColorStop(1, '#94631c');
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fillStyle = pGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(84, 48, 8, 0.6)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.restore();
}

/** Edge-to-Edge Noble Plaque Texture V2 (512x512, museum-grade Renaissance court portraits!) */
export function getNobleTextureV2(noble: NobleTile): THREE.CanvasTexture {
  return createAsyncArtTexture(
    `noble-v6-${noble.id}`,
    512,
    512,
    getNobleArtUrl(noble.id),
    (ctx, w, h, artImg) => {
      const pal = NOBLE_PALETTES_V2[noble.crestVariant % NOBLE_PALETTES_V2.length];
      const stripW = 166;
      const rx = stripW + (w - stripW) * 0.5;

      if (artImg) {
        // 1A. Full-bleed Renaissance court portrait framed cleanly in the right 68%
        ctx.drawImage(artImg, 0, 0, w, h);
        drawLinenTexture(ctx, w, h, 0.014, 0.018, 4);

        // 2A. Refined translucent chiaroscuro glaze behind the left requirement strip
        const stripGrad = ctx.createLinearGradient(0, 0, stripW + 24, 0);
        stripGrad.addColorStop(0, 'rgba(8, 10, 16, 0.70)');
        stripGrad.addColorStop(0.76, 'rgba(12, 14, 22, 0.56)');
        stripGrad.addColorStop(0.88, 'rgba(14, 16, 24, 0.36)');
        stripGrad.addColorStop(1, 'rgba(14, 16, 24, 0)');
        ctx.fillStyle = stripGrad;
        ctx.fillRect(0, 0, stripW + 24, h);

        // Double hairline antique-gold vertical divider
        const vDivGrad = ctx.createLinearGradient(0, 12, 0, h - 12);
        vDivGrad.addColorStop(0, '#997024');
        vDivGrad.addColorStop(0.5, '#fff0be');
        vDivGrad.addColorStop(1, '#997024');
        ctx.fillStyle = vDivGrad;
        ctx.fillRect(stripW - 1.5, 10, 3.0, h - 20);
        ctx.fillStyle = 'rgba(248, 224, 158, 0.40)';
        ctx.fillRect(stripW + 4.5, 22, 1.1, h - 44);

        // 3A. Rich lower-right chiaroscuro plaque cushion behind the monarch name (sits cleanly below face/collar)
        const nameVig = ctx.createLinearGradient(0, h - 146, 0, h);
        nameVig.addColorStop(0, 'rgba(5, 6, 11, 0)');
        nameVig.addColorStop(0.32, 'rgba(5, 6, 11, 0.66)');
        nameVig.addColorStop(0.75, 'rgba(4, 5, 10, 0.88)');
        nameVig.addColorStop(1, 'rgba(4, 5, 10, 0.94)');
        ctx.fillStyle = nameVig;
        ctx.fillRect(stripW, h - 146, w - stripW, 146);

        // Delicate gold hairline rule + diamond lozenge framing the nameplate top edge
        ctx.strokeStyle = 'rgba(248, 224, 158, 0.52)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(rx - 108, h - 104);
        ctx.lineTo(rx + 108, h - 104);
        ctx.stroke();
        drawGoldDiamondLozenge(ctx, rx, h - 104, 5.5, 4.2);

        // Large, immediately legible Noble Name (full royal title shown in ceremonial click modal)
        const charCount = noble.name.length;
        const nameFontPx =
          charCount <= 5 ? 52 : charCount === 6 ? 46 : charCount === 7 ? 42 : 38;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${nameFontPx}px "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "STZhongsong", "PingFang SC", "Microsoft YaHei", serif`;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(8, 6, 4, 0.82)';
        ctx.strokeText(noble.name, rx, h - 58, w - stripW - 34);
        ctx.fillStyle = '#fffbf0';
        ctx.fillText(noble.name, rx, h - 58, w - stripW - 34);
        ctx.restore();
      } else {
        // 1B. Procedural royal tapestry fallback while portrait loads
        const bg = ctx.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, pal.p1);
        bg.addColorStop(0.55, pal.p2);
        bg.addColorStop(1, pal.p3);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        drawLinenTexture(ctx, w, h, 0.028, 0.036, 4);

        drawDamaskLattice(
          ctx,
          stripW,
          12,
          w - stripW - 12,
          h - 24,
          44,
          'rgba(246, 214, 134, 0.1)',
          'rgba(255, 238, 184, 0.12)',
        );

        const stripGrad = ctx.createLinearGradient(0, 0, stripW, 0);
        stripGrad.addColorStop(0, 'rgba(10, 12, 20, 0.56)');
        stripGrad.addColorStop(0.65, 'rgba(22, 26, 38, 0.42)');
        stripGrad.addColorStop(1, 'rgba(255, 250, 236, 0.14)');
        ctx.fillStyle = stripGrad;
        ctx.fillRect(0, 0, stripW, h);

        const vDivGrad = ctx.createLinearGradient(0, 12, 0, h - 12);
        vDivGrad.addColorStop(0, '#997024');
        vDivGrad.addColorStop(0.5, '#fff0be');
        vDivGrad.addColorStop(1, '#997024');
        ctx.fillStyle = vDivGrad;
        ctx.fillRect(stripW - 1.5, 10, 3.2, h - 20);
        ctx.fillStyle = 'rgba(248, 224, 158, 0.45)';
        ctx.fillRect(stripW + 4.5, 22, 1.2, h - 44);

        const ry = h * 0.41;
        const halo = ctx.createRadialGradient(rx, ry, 10, rx, ry, 150);
        halo.addColorStop(0, 'rgba(242, 218, 158, 0.27)');
        halo.addColorStop(0.55, 'rgba(224, 184, 100, 0.11)');
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(rx, ry, 150, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.translate(rx, ry);
        for (let i = 0; i < 16; i++) {
          const a = (i * Math.PI * 2) / 16;
          const len = i % 2 === 0 ? 124 : 96;
          const rayGrad = ctx.createLinearGradient(
            0,
            0,
            Math.cos(a) * len,
            Math.sin(a) * len,
          );
          rayGrad.addColorStop(0, 'rgba(255, 242, 198, 0.34)');
          rayGrad.addColorStop(1, 'rgba(244, 202, 108, 0)');
          ctx.strokeStyle = rayGrad;
          ctx.lineWidth = i % 2 === 0 ? 2.2 : 1.2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
          ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(248, 224, 158, 0.28)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, 108, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        drawSculptedRoyalCrown(ctx, rx, ry, pal.gold);

        ctx.strokeStyle = 'rgba(248, 224, 158, 0.42)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(rx - 96, h - 132);
        ctx.lineTo(rx + 96, h - 132);
        ctx.stroke();
        drawGoldDiamondLozenge(ctx, rx, h - 132, 6, 4.5);

        const charCount = noble.name.length;
        const nameFontPx =
          charCount <= 5 ? 52 : charCount === 6 ? 46 : charCount === 7 ? 42 : 38;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;

        ctx.font = `700 ${nameFontPx}px "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "STZhongsong", "PingFang SC", "Microsoft YaHei", serif`;
        ctx.fillStyle = '#fffbf0';
        ctx.fillText(noble.name, rx, h - 72, w - stripW - 34);
        ctx.restore();
      }

    // 4. Single Sleek Outer Gold Border + Inner Filigree + Corner Flourishes
    const borderGrad = ctx.createLinearGradient(0, 0, w, h);
    borderGrad.addColorStop(0, '#fff2c2');
    borderGrad.addColorStop(0.45, pal.gold);
    borderGrad.addColorStop(1, '#9e6f1e');

    traceRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 5;
    ctx.stroke();

    traceRoundedRect(ctx, 19, 19, w - 38, h - 38, 11);
    ctx.strokeStyle = 'rgba(248, 224, 158, 0.36)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    drawCornerFlourishes(
      ctx,
      w,
      h,
      19,
      'rgba(248, 224, 158, 0.54)',
      '#fce7a2',
      20,
    );

    // 5. Top-left Prestige Points ("3") — tall cap-height Roman lining serif
    ctx.save();
    ctx.font = '700 94px "Cinzel", "Times New Roman", "Baskerville", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    const ptGrad = ctx.createLinearGradient(0, 26, 0, 122);
    ptGrad.addColorStop(0, '#fffdf5');
    ptGrad.addColorStop(0.55, '#fae7b8');
    ptGrad.addColorStop(1, '#d4aa52');
    ctx.fillStyle = ptGrad;
    ctx.fillText(String(noble.points), stripW * 0.5 + 2, 78);
    ctx.restore();

    // 6. Sleek inlaid gem-card requirement tiles (generous readable numerals)
    const reqs = GEM_COLORS.map((c) => [c, noble.requirements[c]] as const).filter(
      ([, amt]) => amt > 0,
    );
    const tileW = 68;
    const tileH = 82;
    const gap = 14;
    const totalH = reqs.length * tileH + (reqs.length - 1) * gap;
    const startY = h - 34 - totalH;

    reqs.forEach(([gemColor, amt], idx) => {
      const tx = stripW * 0.5 + 2 - tileW * 0.5;
      const ty = startY + idx * (tileH + gap);
      const gMeta = GEM_META[gemColor];

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
      ctx.shadowBlur = 9;
      ctx.shadowOffsetY = 4;

      const tileGrad = ctx.createLinearGradient(tx, ty, tx + tileW, ty + tileH);
      tileGrad.addColorStop(0, gMeta.lightHex);
      tileGrad.addColorStop(0.45, gMeta.hex);
      tileGrad.addColorStop(1, gMeta.darkHex);

      traceRoundedRect(ctx, tx, ty, tileW, tileH, 10);
      ctx.fillStyle = tileGrad;
      ctx.fill();

      ctx.shadowColor = 'transparent';

      // Subtle glossy upper sheen inside card tile
      ctx.save();
      ctx.clip();
      const sheen = ctx.createLinearGradient(tx, ty, tx, ty + tileH * 0.45);
      sheen.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
      sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(tx, ty, tileW, tileH * 0.45);
      ctx.restore();

      // Thin antique-gold bezel rim (sleek brushed slate for white diamond)
      traceRoundedRect(ctx, tx, ty, tileW, tileH, 10);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = gemColor === 'white' ? '#334155' : '#e8c468';
      ctx.stroke();

      // Requirement numeral
      ctx.font = '800 48px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = gMeta.textHex;
      if (gemColor !== 'white') {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetY = 1.5;
      }
      ctx.fillText(String(amt), tx + tileW * 0.5, ty + tileH * 0.5 + 2);
      ctx.restore();
    });
    },
  );
}

/**
 * Paired non-color PBR maps for V2 Edge-to-Edge Noble Plaques (512x512).
 * Satin-varnished linen oil portrait canvas on the right (zero metallic ghost crown!)
 * paired with brushed metallic gold foil strictly on the border, filigree, and divider.
 */
export function getNoblePbrMapsV2(): PbrMapSet {
  const key = 'noble-pbr-v5';
  const cached = v2PbrCache.get(key);
  if (cached) return cached;

  const w = 512;
  const h = 512;
  const stripW = 166;

  const metalnessMap = createV2DataTexture(`${key}-metal`, w, h, (ctx) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    traceRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
    ctx.strokeStyle = '#909090';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    traceRoundedRect(ctx, 19, 19, w - 38, h - 38, 11);
    ctx.strokeStyle = '#707070';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#909090';
    ctx.fillRect(stripW - 1.5, 10, 3.5, h - 20);
  }, false, 0.5);

  const roughnessMap = createV2DataTexture(`${key}-rough`, w, h, (ctx) => {
    // Uniform glare-free matte-satin Renaissance gallery canvas (~0.83) across portrait & requirement strip
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(0, 0, w, h);
    drawLinenTexture(ctx, w, h, 0.035, 0.04, 3);

    traceRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
    ctx.strokeStyle = '#787878';
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.fillStyle = '#787878';
    ctx.fillRect(stripW - 1.5, 10, 3.5, h - 20);
  }, false, 0.5);

  const bumpMap = createV2DataTexture(`${key}-bump`, w, h, (ctx) => {
    ctx.fillStyle = '#767676';
    ctx.fillRect(0, 0, w, h);
    drawLinenTexture(ctx, w, h, 0.035, 0.035, 3);

    traceRoundedRect(ctx, 10, 10, w - 20, h - 20, 20);
    ctx.strokeStyle = '#bebebe';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    ctx.fillStyle = '#b4b4b4';
    ctx.fillRect(stripW - 1.5, 10, 3.5, h - 20);
  }, false, 0.5);

  const bundle: PbrMapSet = { roughnessMap, metalnessMap, bumpMap };
  v2PbrCache.set(key, bundle);
  return bundle;
}

// ============================================================================
// 6. SOFT FEATHERED CARD / NOBLE AURA GLOW & RECESSED DECK TRAY TEXTURES
// ============================================================================

/**
 * Seamless feathered rounded-rectangle volumetric outer-rim glow texture for AdditiveBlending.
 * Mathematically aligned to wrap cleanly OUTSIDE the physical rounded card/noble silhouette
 * (never buried underneath the opaque card!) with smooth Gaussian falloff to 0 before quad edges.
 *
 * Variants:
 * - 'card': crisp luminous outer rim + velvety Gaussian halo (for directly affordable / selected cards)
 * - 'card-gold': dual-filigree molten outer rim + 4 subtle royal corner starlight glints (gold-wildcard affordable)
 * - 'noble': square rounded noble halo
 */
export function getCardAuraTexture(
  shape: 'card' | 'card-direct' | 'card-gold' | 'noble' = 'card',
): THREE.CanvasTexture {
  const isNoble = shape === 'noble';
  const isDirect = shape === 'card-direct';
  const isGoldWild = shape === 'card-gold';
  const w = 256;
  const h = isNoble ? 256 : 332;

  return createV2Texture(`card-aura-feathered-v7-${shape}`, w, h, (ctx, cw, ch) => {
    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    const lw = 384;
    const lh = isNoble ? 384 : 496;
    ctx.scale(cw / lw, ch / lh);
    cw = lw;
    ch = lh;

    // Exact physical silhouette ratio on planeGeometry:
    //   Card:  1.24x1.70 on 1.60x2.06 plane -> insetX = 0.1125, insetY = 0.0874, cr = 18px
    //   Noble: 1.12x1.12 on 1.54x1.54 plane -> inset  = 0.1364, cr = 17px
    const insetX = isNoble ? cw * 0.136 : cw * 0.1125;
    const insetY = isNoble ? ch * 0.136 : ch * 0.0874;
    const rw = cw - insetX * 2;
    const rh = ch - insetY * 2;
    const cr = isNoble ? 17 : 18;

    if (isGoldWild) {
      // Designed for THREE.NormalBlending + toneMapped=false over deep pine-emerald carpet:
      // Pure warm 24k molten amber-gold outer bloom -> sunlit gold-leaf rim -> dashed filigree + 4 corner stars.
      // NormalBlending prevents emerald carpet green bleed at low alpha.
      const bloomSteps = 14;
      for (let i = 0; i < bloomSteps; i++) {
        const t = i / (bloomSteps - 1);
        const expand = 2 + t * 21;
        const falloff = Math.pow(1 - t, 2.15);
        const alpha = 0.23 * falloff;
        const r = Math.round(255 - t * 17);
        const g = Math.round(178 - t * 62);
        const b = Math.round(32 - t * 20);

        traceRoundedRect(
          ctx,
          insetX - expand,
          insetY - expand,
          rw + expand * 2,
          rh + expand * 2,
          cr + expand * 0.85,
        );
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`;
        ctx.lineWidth = 7.4;
        ctx.stroke();
      }

      // Crisp sunlit 24k gold-leaf contour rim hugging outside card silhouette (+3.5px)
      ctx.save();
      ctx.shadowColor = 'rgba(255, 148, 14, 0.95)';
      ctx.shadowBlur = 11;
      traceRoundedRect(
        ctx,
        insetX - 3.5,
        insetY - 3.5,
        rw + 7,
        rh + 7,
        cr + 3,
      );
      ctx.strokeStyle = 'rgba(255, 224, 108, 0.96)';
      ctx.lineWidth = 5.0;
      ctx.stroke();
      ctx.restore();

      // Outer dashed antique-gold filigree ring (+13px)
      ctx.save();
      ctx.shadowColor = 'rgba(255, 142, 12, 0.9)';
      ctx.shadowBlur = 7;
      traceRoundedRect(
        ctx,
        insetX - 13,
        insetY - 13,
        rw + 26,
        rh + 26,
        cr + 11,
      );
      ctx.setLineDash([14, 10]);
      ctx.strokeStyle = 'rgba(255, 202, 68, 0.88)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Four corner gleaming gold starlight glints (amber halo + bright champagne-gold core)
      const corners: readonly [number, number][] = [
        [insetX - 2, insetY - 2],
        [cw - insetX + 2, insetY - 2],
        [insetX - 2, ch - insetY + 2],
        [cw - insetX + 2, ch - insetY + 2],
      ];
      for (const [gx, gy] of corners) {
        drawSparkleMote(ctx, gx, gy, 17, 'rgba(255, 168, 28, 0.88)');
        drawSparkleMote(ctx, gx, gy, 11, 'rgba(255, 240, 168, 0.98)');
      }
    } else {
      // Cool moonlit jade-celadon (card-direct) or neutral white (card/noble) for THREE.AdditiveBlending
      const bloomRgb = isDirect ? '74, 224, 206' : '255, 255, 255';
      const rimShadow = isDirect
        ? 'rgba(92, 236, 218, 0.92)'
        : 'rgba(255, 255, 255, 0.92)';
      const rimStroke = isDirect
        ? 'rgba(196, 255, 245, 0.90)'
        : 'rgba(255, 255, 255, 0.86)';

      // 1. Wide velvety outer Gaussian bloom strictly expanding OUTSIDE the card edge (+2px .. +33px)
      const bloomSteps = 16;
      for (let i = 0; i < bloomSteps; i++) {
        const t = i / (bloomSteps - 1);
        const expand = 2 + t * 30;
        const falloff = Math.exp(-t * t * 3.4);
        const alpha = 0.115 * falloff;

        traceRoundedRect(
          ctx,
          insetX - expand,
          insetY - expand,
          rw + expand * 2,
          rh + expand * 2,
          cr + expand * 0.85,
        );
        ctx.strokeStyle = `rgba(${bloomRgb}, ${alpha.toFixed(4)})`;
        ctx.lineWidth = 7.5;
        ctx.stroke();
      }

      // 2. Crisp luminous outer contour rim hugging just outside the beveled card silhouette (+3.5px)
      ctx.save();
      ctx.shadowColor = rimShadow;
      ctx.shadowBlur = 12;
      traceRoundedRect(
        ctx,
        insetX - 3.5,
        insetY - 3.5,
        rw + 7,
        rh + 7,
        cr + 3,
      );
      ctx.strokeStyle = rimStroke;
      ctx.lineWidth = 5.2;
      ctx.stroke();
      ctx.restore();
    }

    // 4. Soft perimeter fade mask guaranteeing 0.0 alpha along all 4 quad edges
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const fadeW = cw * 0.065;
    const fadeH = ch * 0.055;

    const topFade = ctx.createLinearGradient(0, 0, 0, fadeH);
    topFade.addColorStop(0, 'rgba(0,0,0,1)');
    topFade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topFade;
    ctx.fillRect(0, 0, cw, fadeH);

    const botFade = ctx.createLinearGradient(0, ch - fadeH, 0, ch);
    botFade.addColorStop(0, 'rgba(0,0,0,0)');
    botFade.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = botFade;
    ctx.fillRect(0, ch - fadeH, cw, fadeH);

    const leftFade = ctx.createLinearGradient(0, 0, fadeW, 0);
    leftFade.addColorStop(0, 'rgba(0,0,0,1)');
    leftFade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = leftFade;
    ctx.fillRect(0, 0, fadeW, ch);

    const rightFade = ctx.createLinearGradient(cw - fadeW, 0, cw, 0);
    rightFade.addColorStop(0, 'rgba(0,0,0,0)');
    rightFade.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = rightFade;
    ctx.fillRect(cw - fadeW, 0, fadeW, ch);
    ctx.restore();
    ctx.restore();
  });
}

/** Recessed velvet deck cradle texture matching the rounded deck tray geometry */
export function getDeckTrayTexture(): THREE.CanvasTexture {
  return createV2Texture('deck-tray-velvet-v4', 256, 342, (ctx, pw, ph) => {
    const w = 384;
    const h = 512;
    ctx.save();
    ctx.scale(pw / w, ph / h);
    // Rich recessed dark warm walnut-obsidian velvet bed
    const bg = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      20,
      w * 0.5,
      h * 0.5,
      h * 0.56,
    );
    bg.addColorStop(0, 'rgba(18, 16, 13, 0.72)');
    bg.addColorStop(0.76, 'rgba(12, 11, 9, 0.84)');
    bg.addColorStop(1, 'rgba(7, 6, 5, 0.92)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle inlaid antique-gold stitched tray hairline
    traceRoundedRect(ctx, 11, 11, w - 22, h - 22, 24);
    ctx.strokeStyle = 'rgba(218, 182, 92, 0.32)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Inner delicate corner dashes
    traceRoundedRect(ctx, 20, 20, w - 40, h - 40, 16);
    ctx.strokeStyle = 'rgba(218, 182, 92, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  });
}
