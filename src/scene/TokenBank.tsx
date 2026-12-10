import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { GemColor, TOKEN_COLORS, TokenColor } from '../game-core';
import {
  getBankTokenWorldPos,
  selectCanLocalHumanAct,
  useGameStore,
} from '../store/useGameStore';
import { soundEngine } from '../audio/soundEngine';
import { CHIP_HEIGHT, CHIP_RADIUS } from './layout';
import { requestRenderFrame } from './renderScheduler';
import { getSoftCircleShadowTexture } from './textures/shadowTextures';
import { getSelectionHaloTexture } from './textures/textureFactory';
import {
  getEmptyChipWellTexture,
  getLuxuryChipRimPbrMaps,
  getLuxuryChipRimTexture,
  getLuxuryChipWellPbrMaps,
  getLuxuryChipWellTexture,
  getTokenStackBadgeTexture,
} from './textures/chipTextures';

const CHIP_HALF_H = CHIP_HEIGHT / 2; // 0.046
const WELL_FLOOR_Y = CHIP_HALF_H - 0.011; // 0.035
const WELL_INNER_R = CHIP_RADIUS * 0.625; // 0.24375

type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];

/**
 * Builds an exact-UV LatheGeometry from explicit (radius, y, vTex) profile control points,
 * eliminating redundant coplanar rings while keeping 0.000mm rim texture alignment.
 */
function buildExactUvLatheGeo(
  profile: readonly { r: number; y: number; v: number }[],
  segments: number,
): THREE.BufferGeometry {
  const pts = profile.map((p) => new THREE.Vector2(p.r, p.y));
  const geo = new THREE.LatheGeometry(pts, segments);
  const uvAttr = geo.getAttribute('uv');
  const ringLen = profile.length;
  for (let s = 0; s <= segments; s++) {
    for (let j = 0; j < ringLen; j++) {
      uvAttr.setY(s * ringLen + j, profile[j].v);
    }
  }
  uvAttr.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Precision sculpted poker-chip ceramic body (28-segment exact-UV LatheGeometry, 10 points):
 * Eliminates hidden flat underside rings & redundant wall subdivisions (-56% triangles) while
 * keeping exact 0.000mm UV alignment for the gold fillet, twin-bar inlays, chamfers & knurling.
 */
function buildSculptedChipBodyGeo(): THREE.BufferGeometry {
  const R = CHIP_RADIUS;
  const H = CHIP_HALF_H;
  return buildExactUvLatheGeo(
    [
      { r: R * 0.88, y: -H, v: 3 / 16 }, // bottom outer rim edge
      { r: R * 0.968, y: -H + 0.005, v: 4 / 16 }, // bottom chamfer 1
      { r: R * 0.995, y: -H + 0.0135, v: 5 / 16 }, // bottom chamfer 2
      { r: R, y: -H + 0.023, v: 6 / 16 }, // outer wall bottom
      { r: R, y: H - 0.023, v: 10 / 16 }, // outer wall top
      { r: R * 0.995, y: H - 0.0135, v: 11 / 16 }, // top chamfer 2
      { r: R * 0.968, y: H - 0.005, v: 12 / 16 }, // top chamfer 1
      { r: R * 0.915, y: H, v: 13 / 16 }, // top rim outer
      { r: R * 0.69, y: H, v: 15 / 16 }, // top rim inner under bezel
      { r: WELL_INNER_R * 0.96, y: WELL_FLOOR_Y, v: 1.0 }, // inner top well
    ],
    20,
  );
}

/**
 * Ultra-lean outer wall & bevel collar geometry for buried lower stacked chips (6 rings x 20 segs)
 * omits hidden top rim & inner well covered by the chip above.
 */
function buildBuriedChipWallGeo(): THREE.BufferGeometry {
  const R = CHIP_RADIUS;
  const H = CHIP_HALF_H;
  return buildExactUvLatheGeo(
    [
      { r: R * 0.968, y: -H + 0.005, v: 4 / 16 },
      { r: R * 0.995, y: -H + 0.0135, v: 5 / 16 },
      { r: R, y: -H + 0.023, v: 6 / 16 },
      { r: R, y: H - 0.023, v: 10 / 16 },
      { r: R * 0.995, y: H - 0.0135, v: 11 / 16 },
      { r: R * 0.915, y: H, v: 13 / 16 },
    ],
    20,
  );
}

/**
 * Double-stepped watchmaker machined precious-metal bezel collar (LatheGeometry, 24 segments,
 * strict CCW winding in (r, y)): physically seals the porcelain rim lip down onto the enamel
 * watch-dial floor with crisp micro-chamfers and zero gap from any camera angle.
 */
function buildMachinedBezelSeatGeo(): THREE.LatheGeometry {
  const R = CHIP_RADIUS;
  const H = CHIP_HALF_H;
  const pts = [
    new THREE.Vector2(WELL_INNER_R - 0.006, WELL_FLOOR_Y - 0.002),
    new THREE.Vector2(R * 0.685, H - 0.004),
    new THREE.Vector2(R * 0.718, H - 0.001),
    new THREE.Vector2(R * 0.712, H + 0.0032),
    new THREE.Vector2(R * 0.696, H + 0.0042),
    new THREE.Vector2(R * 0.684, H + 0.0072),
    new THREE.Vector2(R * 0.662, H + 0.0070),
    new THREE.Vector2(R * 0.650, H + 0.0035),
    new THREE.Vector2(WELL_INNER_R, WELL_FLOOR_Y + 0.002),
    new THREE.Vector2(WELL_INNER_R - 0.006, WELL_FLOOR_Y - 0.002),
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}

/** Precision recessed watch-dial enamel disc tucked solidly underneath the machined bezel lip */
function buildEnamelWellDiscGeo(): THREE.CircleGeometry {
  const geo = new THREE.CircleGeometry(WELL_INNER_R + 0.005, 24);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * Flush-inlaid beveled dark-walnut circular coaster outer collar (LatheGeometry, 24 segments,
 * strictly CCW in (r, y) so all top/outer bevel normals face cleanly upward & outward).
 * Relative to TokenStack y = 0.014, its outer feather foot tucks cleanly beneath the 0.011 wool carpet
 * and rises with a silky cabinetmaker chamfer to y_world = 0.0188 — zero blocky slab shadow!
 */
function buildSocketWalnutCollarGeo(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.450, -0.0045), // outer foot embedded cleanly beneath wool carpet (y_world = 0.0095)
    new THREE.Vector2(0.445, -0.0018), // silky beveled emergence from emerald wool (y_world = 0.0122)
    new THREE.Vector2(0.438, 0.0022), // smooth walnut shoulder curve
    new THREE.Vector2(0.432, 0.0046), // rounded outer lip
    new THREE.Vector2(0.425, 0.0048), // satin dark-walnut crown crest (y_world = 0.0188)
    new THREE.Vector2(0.422, 0.0026), // precision rebate step seating the brass inlay collar
    new THREE.Vector2(0.420, -0.0020), // sealed cleanly underneath brass collar
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Low-profile machined chamfered antique-brass circular bezel ring (LatheGeometry, 24 segments,
 * strictly CCW in (r, y)) seated flush inside the dark-walnut coaster collar.
 * Rises just 0.010 off the 0.011 wool carpet (crest at y_world = 0.021) and seals tightly down onto
 * the color-coded empty-slot floor disc at y_local = 0.000 (y_world = 0.014) with zero seam gap.
 */
function buildSocketBrassBezelGeo(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.426, 0.0020), // locked flush inside walnut rebate
    new THREE.Vector2(0.423, 0.0058), // outer machined micro-chamfer
    new THREE.Vector2(0.419, 0.0070), // brushed antique-brass outer crest (y_world = 0.0210)
    new THREE.Vector2(0.413, 0.0070), // crisp narrow top bevel rim
    new THREE.Vector2(0.409, 0.0052), // inner chamfer catching warm specular glint
    new THREE.Vector2(0.405, 0.0008), // tapered inner well wall cradling the resting chip
    new THREE.Vector2(0.403, -0.0012), // seals cleanly onto the empty-slot floor disc
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// Procedural Bespoke 3D Lapidary Gemstone Geometry Engine
// ============================================================================

/** Pushes a triangle with mathematically guaranteed outward-facing normal relative to refCenter */
function pushOutwardTri(
  positions: number[],
  a: Vec3,
  b: Vec3,
  c: Vec3,
  refCenter: Vec3,
): void {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const acx = c[0] - a[0];
  const acy = c[1] - a[1];
  const acz = c[2] - a[2];

  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;

  const mx = (a[0] + b[0] + c[0]) / 3 - refCenter[0];
  const my = (a[1] + b[1] + c[1]) / 3 - refCenter[1];
  const mz = (a[2] + b[2] + c[2]) / 3 - refCenter[2];

  if (nx * mx + ny * my + nz * mz >= 0) {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  } else {
    positions.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
  }
}

/** Pushes a triangle whose normal is strictly aligned with desiredDir (dot >= 0) */
function pushDirectedTri(
  positions: number[],
  a: Vec3,
  b: Vec3,
  c: Vec3,
  desiredDir: Vec3,
): void {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const acx = c[0] - a[0];
  const acy = c[1] - a[1];
  const acz = c[2] - a[2];

  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;

  const dot = nx * desiredDir[0] + ny * desiredDir[1] + nz * desiredDir[2];
  if (dot >= 0) {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  } else {
    positions.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
  }
}

/** Ensures a 2D polygon in tabletop (x, z) coordinates runs clockwise when viewed from +Y */
function ensureClockwiseXZ(poly: readonly Vec2[]): Vec2[] {
  let area2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i];
    const [x1, z1] = poly[(i + 1) % poly.length];
    area2 += x0 * z1 - x1 * z0;
  }
  return area2 >= 0 ? [...poly] : [...poly].reverse();
}

/** Computes polygon centroid in (x, z) */
function polygonCentroidXZ(poly: readonly Vec2[]): Vec2 {
  let sx = 0;
  let sz = 0;
  for (const [x, z] of poly) {
    sx += x;
    sz += z;
  }
  return [sx / poly.length, sz / poly.length];
}

/** Uniformly scales a polygon around its centroid (or custom pivot) keeping all edges parallel */
function scalePolygonXZ(
  poly: readonly Vec2[],
  factor: number,
  pivot?: Vec2,
): Vec2[] {
  const [cx, cz] = pivot ?? polygonCentroidXZ(poly);
  return poly.map(([x, z]) => [cx + (x - cx) * factor, cz + (z - cz) * factor]);
}

/** Converts 32x32 SVG polygon coordinates (GemBadge.tsx) to centered tabletop (x, z) coordinates */
function svgPolyToXZ(
  svgPts: readonly Vec2[],
  scale: number,
  centerX = 16,
  centerY = 16,
): Vec2[] {
  return ensureClockwiseXZ(
    svgPts.map(([sx, sy]) => [(sx - centerX) * scale, (sy - centerY) * scale]),
  );
}

/**
 * Uniform edge-normal miter offset for a clockwise XZ polygon.
 * Positive offset expands outward; negative offset insets inward with uniform wall thickness.
 */
function offsetPolygonXZ(poly: readonly Vec2[], offset: number): Vec2[] {
  const cw = ensureClockwiseXZ(poly);
  const n = cw.length;
  const edgeNormals: Vec2[] = [];

  for (let i = 0; i < n; i++) {
    const [x0, z0] = cw[i];
    const [x1, z1] = cw[(i + 1) % n];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    // Outward normal for CW polygon in (x, z)
    edgeNormals.push([dz / len, -dx / len]);
  }

  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const nPrev = edgeNormals[(i - 1 + n) % n];
    const nNext = edgeNormals[i];
    let bx = nPrev[0] + nNext[0];
    let bz = nPrev[1] + nNext[1];
    const bLen = Math.hypot(bx, bz) || 1;
    bx /= bLen;
    bz /= bLen;

    const cosHalf = Math.max(0.56, bx * nNext[0] + bz * nNext[1]);
    const miter = offset / cosHalf;
    out.push([cw[i][0] + bx * miter, cw[i][1] + bz * miter]);
  }
  return out;
}

interface FacetTier {
  poly: readonly Vec2[];
  y: number;
}

/**
 * Multi-tier faceted polygon crystal mesh builder:
 * Connects consecutive concentric polygon tiers with exact coplanar flat-shaded outward triangles
 * and caps the crown table cleanly.
 */
function buildMultiTierFacetedCrystal(
  tiers: readonly FacetTier[],
  capTopCenter?: Vec3,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normTiers = tiers.map((t) => ({
    poly: ensureClockwiseXZ(t.poly),
    y: t.y,
  }));

  const girdle = normTiers[Math.min(1, normTiers.length - 1)];
  const [cx, cz] = polygonCentroidXZ(girdle.poly);
  const minY = normTiers[0].y;
  const maxY = normTiers[normTiers.length - 1].y;
  const refCenter: Vec3 = [cx, minY + (maxY - minY) * 0.28, cz];

  for (let t = 0; t < normTiers.length - 1; t++) {
    const lower = normTiers[t];
    const upper = normTiers[t + 1];
    const n = lower.poly.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a0: Vec3 = [lower.poly[i][0], lower.y, lower.poly[i][1]];
      const a1: Vec3 = [lower.poly[j][0], lower.y, lower.poly[j][1]];
      const b0: Vec3 = [upper.poly[i][0], upper.y, upper.poly[i][1]];
      const b1: Vec3 = [upper.poly[j][0], upper.y, upper.poly[j][1]];
      pushOutwardTri(positions, a0, a1, b1, refCenter);
      pushOutwardTri(positions, a0, b1, b0, refCenter);
    }
  }

  // Cap top table polygon
  const topTier = normTiers[normTiers.length - 1];
  const [tcx, tcz] = polygonCentroidXZ(topTier.poly);
  const apex: Vec3 = capTopCenter ?? [tcx, topTier.y, tcz];
  const tn = topTier.poly.length;
  for (let i = 0; i < tn; i++) {
    const j = (i + 1) % tn;
    const p0: Vec3 = [topTier.poly[i][0], topTier.y, topTier.poly[i][1]];
    const p1: Vec3 = [topTier.poly[j][0], topTier.y, topTier.poly[j][1]];
    pushOutwardTri(positions, p0, p1, apex, refCenter);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Conformal jeweler's gallery cup matching EACH crystal's exact 5/6/8/6/4-vertex girdle polygon
 * with uniform metal wall thickness and 0.000mm gap.
 */
function buildConformalPolygonSetting(
  girdlePoly: readonly Vec2[],
  girdleY: number,
): THREE.BufferGeometry {
  const cw = ensureClockwiseXZ(girdlePoly);
  const outerBase = offsetPolygonXZ(cw, 0.0175);
  const outerMid = offsetPolygonXZ(cw, 0.013);
  const outerLip = offsetPolygonXZ(cw, 0.0065);
  const innerLip = offsetPolygonXZ(cw, -0.0045);
  const innerBase = offsetPolygonXZ(cw, -0.0155);

  const rings: { poly: Vec2[]; y: number }[] = [
    { poly: outerBase, y: -0.002 },
    { poly: outerMid, y: girdleY * 0.62 },
    { poly: outerLip, y: girdleY + 0.0042 },
    { poly: innerLip, y: girdleY + 0.0022 },
    { poly: innerBase, y: 0.0 },
  ];

  const positions: number[] = [];
  const n = cw.length;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = cw[j][0] - cw[i][0];
    const dz = cw[j][1] - cw[i][1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = dz / len;
    const nz = -dx / len;

    const bandDirs: Vec3[] = [
      [nx, 0.24, nz], // outer lower wall
      [nx, 0.56, nz], // outer upper chamfer
      [0, 1, 0], // top lip crest
      [-nx, 0.35, -nz], // inner seating wall
    ];

    for (let r = 0; r < rings.length - 1; r++) {
      const lo = rings[r];
      const hi = rings[r + 1];
      const a0: Vec3 = [lo.poly[i][0], lo.y, lo.poly[i][1]];
      const a1: Vec3 = [lo.poly[j][0], lo.y, lo.poly[j][1]];
      const b0: Vec3 = [hi.poly[i][0], hi.y, hi.poly[i][1]];
      const b1: Vec3 = [hi.poly[j][0], hi.y, hi.poly[j][1]];
      pushDirectedTri(positions, a0, a1, b1, bandDirs[r]);
      pushDirectedTri(positions, a0, b1, b0, bandDirs[r]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// Integrated Cast-Bronze Pedestal & Sloped 15° Jewel-Enamel Tally Escutcheon
// ============================================================================

const TALLY_CENTER_X = 0.625;
const TALLY_CENTER_Z = 0.02;
const TALLY_TILT_RAD = (9 * Math.PI) / 180; // Gentle 9° museum nameplate slope (clear in classic view, glare-free in top-down view)
const TALLY_TILT_TAN = Math.tan(TALLY_TILT_RAD);
const TALLY_TILT_COS = Math.cos(TALLY_TILT_RAD);
const TALLY_TILT_SIN = Math.sin(TALLY_TILT_RAD);
const TALLY_RIM_CENTER_Y = 0.048;
const TALLY_HALF_W = 0.155; // spans local x = 0.470..0.780 -> world right edge 4.960 (< 5.04 border)
const TALLY_HALF_H = 0.150; // spans local z = -0.130..+0.170
const TALLY_CHAMFER = 0.044;

function tallyRimY(zRel: number): number {
  return TALLY_RIM_CENTER_Y - zRel * TALLY_TILT_TAN;
}

/** Local (0,0)-centered 45°-chamfered octagon outline for the cast-bronze tally escutcheon */
const TALLY_OUTER_OCT_LOCAL: readonly Vec2[] = ensureClockwiseXZ([
  [-TALLY_HALF_W + TALLY_CHAMFER, -TALLY_HALF_H],
  [TALLY_HALF_W - TALLY_CHAMFER, -TALLY_HALF_H],
  [TALLY_HALF_W, -TALLY_HALF_H + TALLY_CHAMFER],
  [TALLY_HALF_W, TALLY_HALF_H - TALLY_CHAMFER],
  [TALLY_HALF_W - TALLY_CHAMFER, TALLY_HALF_H],
  [-TALLY_HALF_W + TALLY_CHAMFER, TALLY_HALF_H],
  [-TALLY_HALF_W, TALLY_HALF_H - TALLY_CHAMFER],
  [-TALLY_HALF_W, -TALLY_HALF_H + TALLY_CHAMFER],
]);

/**
 * Flush-inlaid dark-walnut base skirt wrapping the sloped cast-bronze tally housing and
 * flowing directly into the circular socket's walnut coaster collar (zero emerald-wool gap).
 */
function buildIntegratedTallyWalnutSkirtGeo(): THREE.BufferGeometry {
  const positions: number[] = [];

  // 1. Octagonal dark-walnut beveled plinth skirt matching buildSocketWalnutCollarGeo() profile
  const rings: { poly: Vec2[]; y: number }[] = [
    { poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, 0.021), y: -0.0045 },
    { poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, 0.016), y: -0.0014 },
    { poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, 0.011), y: 0.0024 },
    { poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, 0.006), y: 0.0046 },
    { poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, -0.006), y: 0.0044 },
  ];

  const n = TALLY_OUTER_OCT_LOCAL.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = TALLY_OUTER_OCT_LOCAL[j][0] - TALLY_OUTER_OCT_LOCAL[i][0];
    const dz = TALLY_OUTER_OCT_LOCAL[j][1] - TALLY_OUTER_OCT_LOCAL[i][1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = dz / len;
    const nz = -dx / len;

    const bandDirs: Vec3[] = [
      [nx * 0.72, 0.68, nz * 0.72],
      [nx * 0.62, 0.78, nz * 0.62],
      [nx * 0.42, 0.9, nz * 0.42],
      [0, 1, 0],
    ];

    for (let r = 0; r < rings.length - 1; r++) {
      const lo = rings[r];
      const hi = rings[r + 1];
      const a0: Vec3 = [lo.poly[i][0] + TALLY_CENTER_X, lo.y, lo.poly[i][1] + TALLY_CENTER_Z];
      const a1: Vec3 = [lo.poly[j][0] + TALLY_CENTER_X, lo.y, lo.poly[j][1] + TALLY_CENTER_Z];
      const b0: Vec3 = [hi.poly[i][0] + TALLY_CENTER_X, hi.y, hi.poly[i][1] + TALLY_CENTER_Z];
      const b1: Vec3 = [hi.poly[j][0] + TALLY_CENTER_X, hi.y, hi.poly[j][1] + TALLY_CENTER_Z];
      pushDirectedTri(positions, a0, a1, b1, bandDirs[r]);
      pushDirectedTri(positions, a0, b1, b0, bandDirs[r]);
    }
  }

  // 2. Concave dark-walnut under-bridge footing hugging r = 0.432 (strictly outside brass ring)
  const thetaCenter = Math.atan2(TALLY_CENTER_Z, TALLY_CENTER_X);
  const profileV = [-1.18, -1.08, -0.96, 0.96, 1.08, 1.18] as const;
  const profileY = [-0.0045, 0.0018, 0.0044, 0.0044, 0.0018, -0.0045] as const;
  const stripDirs: readonly Vec3[] = [
    [0, 0.62, -0.78],
    [0, 0.86, -0.5],
    [0, 1, 0],
    [0, 0.86, 0.5],
    [0, 0.62, 0.78],
  ];

  const steps = 6;
  const sampleWalnut = (t: number, pIdx: number): Vec3 => {
    const v = profileV[pIdx];
    const ang0 = thetaCenter + v * 0.34;
    const x0 = Math.cos(ang0) * 0.432;
    const z0 = Math.sin(ang0) * 0.432;
    const x1 = 0.478;
    const z1 = TALLY_CENTER_Z + v * 0.104;
    const zMid = (1 - t) * (Math.sin(thetaCenter) * 0.432) + t * TALLY_CENTER_Z;
    const x = (1 - t) * x0 + t * x1;
    const baseZ = (1 - t) * z0 + t * z1;
    const z = zMid + (baseZ - zMid) * (1 - 0.1 * Math.sin(t * Math.PI));
    return [x, profileY[pIdx], z];
  };

  for (let s = 0; s < steps; s++) {
    const t0 = s / steps;
    const t1 = (s + 1) / steps;
    for (let p = 0; p < profileV.length - 1; p++) {
      const a0 = sampleWalnut(t0, p);
      const a1 = sampleWalnut(t1, p);
      const b0 = sampleWalnut(t0, p + 1);
      const b1 = sampleWalnut(t1, p + 1);
      pushDirectedTri(positions, a0, a1, b1, stripDirs[p]);
      pushDirectedTri(positions, a0, b1, b0, stripDirs[p]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Unified cast antique-bronze tabletop tally pedestal (single merged BufferGeometry):
 * 1. Sculpted tapered cast-bronze lug bridge sweeping seamlessly from the circular socket's
 *    brass bezel (r = 0.414, zero intrusion into the chip well) into the escutcheon body.
 * 2. Multi-step beveled 3D octagonal cast-bronze tally housing angled 15° toward the player (+Z)
 *    with a precision recessed enamel pocket and level flared architectural base plinth.
 */
function buildIntegratedTallyPlinthGeo(): THREE.BufferGeometry {
  const positions: number[] = [];

  // Part 1: Tapered cast-bronze connecting lug bridge (10 longitudinal stations, 7 cross-section pts)
  const thetaCenter = Math.atan2(TALLY_CENTER_Z, TALLY_CENTER_X);
  const bridgeV = [-1.04, -1.0, -0.78, 0.0, 0.78, 1.0, 1.04] as const;
  const bridgeBandDirs: readonly Vec3[] = [
    [0, 0.16, -0.98],
    [0, 0.68, -0.73],
    [-0.22, 0.96, -0.18],
    [-0.22, 0.96, 0.18],
    [0, 0.68, 0.73],
    [0, 0.16, 0.98],
  ];

  const sampleBridge = (t: number, pIdx: number): Vec3 => {
    const v = bridgeV[pIdx];
    const ang0 = thetaCenter + v * 0.34;
    const x0 = Math.cos(ang0) * 0.414;
    const z0 = Math.sin(ang0) * 0.414;
    const x1 = 0.49; // embedded 20mm inside solid bronze housing wall, strictly clear of enamel pocket
    const z1 = TALLY_CENTER_Z + v * 0.098;
    const zMid = (1 - t) * (Math.sin(thetaCenter) * 0.414) + t * TALLY_CENTER_Z;
    const x = (1 - t) * x0 + t * x1;
    const baseZ = (1 - t) * z0 + t * z1;
    const z = zMid + (baseZ - zMid) * (1 - 0.1 * Math.sin(t * Math.PI));

    let y: number;
    if (pIdx === 0 || pIdx === 6) {
      y = -0.0035;
    } else if (pIdx === 1 || pIdx === 5) {
      y = 0.0052;
    } else {
      const s = Math.pow(t, 1.35);
      const yEnd = 0.026 - v * 0.098 * 0.16;
      const spineLift = pIdx === 3 ? 0.0032 * Math.sin(t * Math.PI * 0.78) : 0;
      y = (1 - s) * 0.0066 + s * yEnd + spineLift;
    }
    return [x, y, z];
  };

  const bridgeSteps = 10;
  for (let s = 0; s < bridgeSteps; s++) {
    const t0 = s / bridgeSteps;
    const t1 = (s + 1) / bridgeSteps;
    for (let p = 0; p < bridgeV.length - 1; p++) {
      const a0 = sampleBridge(t0, p);
      const a1 = sampleBridge(t1, p);
      const b0 = sampleBridge(t0, p + 1);
      const b1 = sampleBridge(t1, p + 1);
      pushDirectedTri(positions, a0, a1, b1, bridgeBandDirs[p]);
      pushDirectedTri(positions, a0, b1, b0, bridgeBandDirs[p]);
    }
  }

  // Part 2: Sculpted 8-ring beveled octagonal cast-bronze tally escutcheon housing (15° player slope)
  const housingRings: { poly: Vec2[]; yFn: (zRel: number) => number }[] = [
    { poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, 0.007), yFn: () => -0.0035 }, // Flared cast base foot
    { poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, 0.005), yFn: () => 0.0055 }, // Level plinth molding wall
    { poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, 0.0), yFn: () => 0.0075 }, // Level plinth shoulder bevel
    {
      poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, -0.005),
      yFn: (z) => tallyRimY(z) - 0.0042, // Tapered lectern upper wall
    },
    {
      poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, -0.01),
      yFn: (z) => tallyRimY(z), // Outer 45° bezel crest
    },
    {
      poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, -0.026),
      yFn: (z) => tallyRimY(z), // Flat 16mm brushed bronze top bezel
    },
    {
      poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, -0.031),
      yFn: (z) => tallyRimY(z) - 0.0062, // Inner recessed enamel pocket drop bevel
    },
    {
      poly: offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, -0.044),
      yFn: (z) => tallyRimY(z) - 0.0078, // Pocket floor seal beneath enamel tablet
    },
  ];

  const n = TALLY_OUTER_OCT_LOCAL.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = TALLY_OUTER_OCT_LOCAL[j][0] - TALLY_OUTER_OCT_LOCAL[i][0];
    const dz = TALLY_OUTER_OCT_LOCAL[j][1] - TALLY_OUTER_OCT_LOCAL[i][1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = dz / len;
    const nz = -dx / len;

    const bandDirs: Vec3[] = [
      [nx, 0.1, nz], // 0->1: outer plinth vertical wall
      [nx * 0.65, 0.76, nz * 0.65], // 1->2: horizontal plinth shoulder bevel
      [nx, 0.14, nz], // 2->3: tapered lectern body wall
      [nx * 0.68, 0.72, nz * 0.68], // 3->4: outer 45° top chamfer
      [0, TALLY_TILT_COS, TALLY_TILT_SIN], // 4->5: sloped flat bronze top bezel
      [-nx * 0.65, 0.72, -nz * 0.65], // 5->6: inner pocket drop bevel
      [0, TALLY_TILT_COS, TALLY_TILT_SIN], // 6->7: pocket floor seal
    ];

    for (let r = 0; r < housingRings.length - 1; r++) {
      const lo = housingRings[r];
      const hi = housingRings[r + 1];
      const a0: Vec3 = [
        lo.poly[i][0] + TALLY_CENTER_X,
        lo.yFn(lo.poly[i][1]),
        lo.poly[i][1] + TALLY_CENTER_Z,
      ];
      const a1: Vec3 = [
        lo.poly[j][0] + TALLY_CENTER_X,
        lo.yFn(lo.poly[j][1]),
        lo.poly[j][1] + TALLY_CENTER_Z,
      ];
      const b0: Vec3 = [
        hi.poly[i][0] + TALLY_CENTER_X,
        hi.yFn(hi.poly[i][1]),
        hi.poly[i][1] + TALLY_CENTER_Z,
      ];
      const b1: Vec3 = [
        hi.poly[j][0] + TALLY_CENTER_X,
        hi.yFn(hi.poly[j][1]),
        hi.poly[j][1] + TALLY_CENTER_Z,
      ];
      pushDirectedTri(positions, a0, a1, b1, bandDirs[r]);
      pushDirectedTri(positions, a0, b1, b0, bandDirs[r]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Two symmetric sculpted 3D domed antique-bronze mounting pin heads (r = 0.0108)
 * seated flush on the 15° sloped top & bottom bronze bezel crests (single draw call).
 */
function buildTallyPinsGeo(): THREE.BufferGeometry {
  const pinProto = new THREE.SphereGeometry(0.0108, 12, 8);
  const srcPos = pinProto.attributes.position;
  const srcNorm = pinProto.attributes.normal;
  const srcIdx = pinProto.index;
  const domeFlatten = 0.54;
  const invFlatten = 1 / domeFlatten;

  const pinZOffsets = [-(TALLY_HALF_H - 0.018), TALLY_HALF_H - 0.018] as const;
  const positions: number[] = [];
  const normals: number[] = [];

  for (const zRel of pinZOffsets) {
    const ox = TALLY_CENTER_X;
    // Tuck 0.0006 along the sloped normal into the bezel so the rivet sits seamlessly flush
    const oy = tallyRimY(zRel) - 0.0006 * TALLY_TILT_COS;
    const oz = TALLY_CENTER_Z + zRel - 0.0006 * TALLY_TILT_SIN;

    const pushVert = (vi: number) => {
      const lx = srcPos.getX(vi);
      const ly = srcPos.getY(vi) * domeFlatten;
      const lz = srcPos.getZ(vi);

      // Rotate by +TALLY_TILT_RAD around X so flattened dome normal aligns to (0, cos 15°, sin 15°)
      const ry = ly * TALLY_TILT_COS - lz * TALLY_TILT_SIN;
      const rz = ly * TALLY_TILT_SIN + lz * TALLY_TILT_COS;
      positions.push(lx + ox, ry + oy, rz + oz);

      const snx = srcNorm.getX(vi);
      const sny = srcNorm.getY(vi) * invFlatten;
      const snz = srcNorm.getZ(vi);
      const nLen = Math.hypot(snx, sny, snz) || 1;
      const nnx = snx / nLen;
      const nny = sny / nLen;
      const nnz = snz / nLen;
      const rny = nny * TALLY_TILT_COS - nnz * TALLY_TILT_SIN;
      const rnz = nny * TALLY_TILT_SIN + nnz * TALLY_TILT_COS;
      normals.push(nnx, rny, rnz);
    };

    if (srcIdx) {
      for (let k = 0; k < srcIdx.count; k++) {
        pushVert(srcIdx.getX(k));
      }
    } else {
      for (let k = 0; k < srcPos.count; k++) {
        pushVert(k);
      }
    }
  }

  pinProto.dispose();
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return merged;
}

/**
 * Recessed 15°-sloped octagonal fired-enamel tally tablet face seated cleanly inside the
 * cast-bronze escutcheon pocket (-0.0046 below bronze rim lip, +0.0032 above pocket seal)
 * with exact UV mapping aligned 1:1 with getTokenStackBadgeTexture().
 */
function buildTallyFacePlateGeo(): THREE.BufferGeometry {
  const poly = offsetPolygonXZ(TALLY_OUTER_OCT_LOCAL, -0.0295);
  const hwInner = TALLY_HALF_W - 0.0295;
  const hhInner = TALLY_HALF_H - 0.0295;
  const recessY = 0.0046;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const desiredNormal: Vec3 = [0, TALLY_TILT_COS, TALLY_TILT_SIN];
  const centerPos: Vec3 = [TALLY_CENTER_X, tallyRimY(0) - recessY, TALLY_CENTER_Z];
  const centerUv: Vec2 = [0.5, 0.5];

  const toVertex = ([vx, vz]: Vec2): { pos: Vec3; uv: Vec2 } => ({
    pos: [vx + TALLY_CENTER_X, tallyRimY(vz) - recessY, vz + TALLY_CENTER_Z],
    uv: [(vx + hwInner) / (2 * hwInner), 1 - (vz + hhInner) / (2 * hhInner)],
  });

  const pushTri = (
    a: { pos: Vec3; uv: Vec2 },
    b: { pos: Vec3; uv: Vec2 },
    c: { pos: Vec3; uv: Vec2 },
  ) => {
    const abx = b.pos[0] - a.pos[0];
    const aby = b.pos[1] - a.pos[1];
    const abz = b.pos[2] - a.pos[2];
    const acx = c.pos[0] - a.pos[0];
    const acy = c.pos[1] - a.pos[1];
    const acz = c.pos[2] - a.pos[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const dot = nx * desiredNormal[0] + ny * desiredNormal[1] + nz * desiredNormal[2];
    const ordered = dot >= 0 ? [a, b, c] : [a, c, b];
    for (const v of ordered) {
      positions.push(v.pos[0], v.pos[1], v.pos[2]);
      normals.push(desiredNormal[0], desiredNormal[1], desiredNormal[2]);
      uvs.push(v.uv[0], v.uv[1]);
    }
  };

  const n = poly.length;
  const centerVert = { pos: centerPos, uv: centerUv };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    pushTri(centerVert, toVertex(poly[j]), toVertex(poly[i]));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

// ============================================================================
// Exact Iconic Gem Outlines Derived 1:1 from GemBadge.tsx (32x32 SVG coords)
// ============================================================================

const GEM_GIRDLE_Y: Record<GemColor, number> = {
  white: 0.022,
  blue: 0.022,
  green: 0.021,
  red: 0.023,
  black: 0.022,
};

// 1. White Diamond: Exact 5-point classic brilliant diamond silhouette (GemBadge.tsx)
const DIAMOND_OUTLINE = svgPolyToXZ(
  [
    [9, 5],
    [23, 5],
    [29.2, 12],
    [16, 28.5],
    [2.8, 12],
  ],
  0.0142,
  16,
  15.8,
);

// 2. Blue Sapphire: Exact 6-point upright elongated royal hexagon (GemBadge.tsx)
const SAPPHIRE_OUTLINE = svgPolyToXZ(
  [
    [16, 2.6],
    [26.4, 8.6],
    [26.4, 23.4],
    [16, 29.4],
    [5.6, 23.4],
    [5.6, 8.6],
  ],
  0.0146,
);

// 3. Green Emerald: Exact 8-point rectangular beveled octagon step-cut (GemBadge.tsx)
const EMERALD_OUTLINE = svgPolyToXZ(
  [
    [9.6, 3],
    [22.4, 3],
    [27.6, 8.2],
    [27.6, 23.8],
    [22.4, 29],
    [9.6, 29],
    [4.4, 23.8],
    [4.4, 8.2],
  ],
  0.0137,
);

// 4. Red Ruby: Exact 6-point high-shouldered royal shield / crest (GemBadge.tsx)
const RUBY_OUTLINE = svgPolyToXZ(
  [
    [16, 2.6],
    [26.8, 11.6],
    [22.6, 24.8],
    [16, 29.4],
    [9.4, 24.8],
    [5.2, 11.6],
  ],
  0.0145,
);

// 5. Black Onyx: Exact 4-point razor-sharp tall vertical diamond/marquise lozenge (GemBadge.tsx)
const ONYX_OUTLINE = svgPolyToXZ(
  [
    [16, 2],
    [27.4, 16],
    [16, 30],
    [4.6, 16],
  ],
  0.0138,
);

const GEM_OUTLINES: Record<GemColor, readonly Vec2[]> = {
  white: DIAMOND_OUTLINE,
  blue: SAPPHIRE_OUTLINE,
  green: EMERALD_OUTLINE,
  red: RUBY_OUTLINE,
  black: ONYX_OUTLINE,
};

/**
 * Bespoke sculpted 3D 5-point classic Brilliant Diamond:
 * Matches GemBadge.tsx's iconic crown table, kite shoulder bevels, crisp horizontal girdle ridge,
 * and 3 dramatic converging pavilion facets sweeping down to the sharp south tip!
 */
function buildDiamondCrystalGeo(): THREE.BufferGeometry {
  const positions: number[] = [];
  const girdleY = GEM_GIRDLE_Y.white;
  const baseSkirt = scalePolygonXZ(DIAMOND_OUTLINE, 0.88, [0, -0.015]);
  const refCenter: Vec3 = [0, 0.018, -0.015];

  // Lower base skirt walls connecting into the conformal bezel cup
  const n = DIAMOND_OUTLINE.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a0: Vec3 = [baseSkirt[i][0], 0.002, baseSkirt[i][1]];
    const a1: Vec3 = [baseSkirt[j][0], 0.002, baseSkirt[j][1]];
    const b0: Vec3 = [DIAMOND_OUTLINE[i][0], girdleY, DIAMOND_OUTLINE[i][1]];
    const b1: Vec3 = [DIAMOND_OUTLINE[j][0], girdleY, DIAMOND_OUTLINE[j][1]];
    pushOutwardTri(positions, a0, a1, b1, refCenter);
    pushOutwardTri(positions, a0, b1, b0, refCenter);
  }

  // Exact outer 5 girdle vertices: V0 top-left, V1 top-right, V2 right shoulder, V3 bottom point, V4 left shoulder
  const V0: Vec3 = [DIAMOND_OUTLINE[0][0], girdleY, DIAMOND_OUTLINE[0][1]];
  const V1: Vec3 = [DIAMOND_OUTLINE[1][0], girdleY, DIAMOND_OUTLINE[1][1]];
  const V2: Vec3 = [DIAMOND_OUTLINE[2][0], girdleY, DIAMOND_OUTLINE[2][1]];
  const V3: Vec3 = [DIAMOND_OUTLINE[3][0], girdleY, DIAMOND_OUTLINE[3][1]];
  const V4: Vec3 = [DIAMOND_OUTLINE[4][0], girdleY, DIAMOND_OUTLINE[4][1]];

  // Raised horizontal girdle ridge (z matches shoulders V4/V2) & upper crown table
  const shoulderZ = DIAMOND_OUTLINE[2][1];
  const GL: Vec3 = [-0.074, 0.068, shoulderZ];
  const GR: Vec3 = [0.074, 0.068, shoulderZ];
  const TL: Vec3 = [-0.064, 0.074, -0.106];
  const TR: Vec3 = [0.064, 0.074, -0.106];

  // 1. Steep top-back crown bevel (coplanar quad: V0-V1 // TL-TR)
  pushOutwardTri(positions, V0, V1, TR, refCenter);
  pushOutwardTri(positions, V0, TR, TL, refCenter);

  // 2. Gleaming upper crown table (coplanar quad: TL-TR // GL-GR)
  pushOutwardTri(positions, TL, TR, GR, refCenter);
  pushOutwardTri(positions, TL, GR, GL, refCenter);

  // 3. Left kite & star crown bevels (catches cool left gallery rim light)
  pushOutwardTri(positions, V4, V0, GL, refCenter);
  pushOutwardTri(positions, V0, TL, GL, refCenter);

  // 4. Right kite & star crown bevels (catches warm antique-gold right light)
  pushOutwardTri(positions, V1, V2, GR, refCenter);
  pushOutwardTri(positions, V1, GR, TR, refCenter);

  // 5. Three dramatic converging pavilion facets sweeping down to the sharp pavilion point V3!
  pushOutwardTri(positions, V4, GL, V3, refCenter);
  pushOutwardTri(positions, GL, GR, V3, refCenter);
  pushOutwardTri(positions, GR, V2, V3, refCenter);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted 3D Venetian Gold Bullion components:
 * 1. Milled 24k inner coin collar + recessed engraved channel + satin bullion field (strict CCW Lathe)
 * 2. 24 merged sculpted milled rim beads around the coin collar crest (single draw call)
 * 3. True 3D beveled ExtrudeGeometry 3-peak Royal Crown + raised embossed base band + 3 finial pearls
 */
function buildGoldBullionRingGeo(): THREE.LatheGeometry {
  // Strictly CCW in (r, y) so all top/outer/inner-bevel normals point cleanly outward/upward
  const pts = [
    new THREE.Vector2(0.001, -0.002),
    new THREE.Vector2(0.205, -0.002),
    new THREE.Vector2(0.204, 0.022),
    new THREE.Vector2(0.197, 0.031),
    new THREE.Vector2(0.183, 0.031),
    new THREE.Vector2(0.174, 0.019),
    new THREE.Vector2(0.167, 0.01),
    new THREE.Vector2(0.161, 0.0135),
    new THREE.Vector2(0.001, 0.0135),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

function buildGoldRimBeadsGeo(): THREE.BufferGeometry {
  const beadProto = new THREE.SphereGeometry(0.0068, 8, 6);
  const srcPos = beadProto.attributes.position;
  const srcNorm = beadProto.attributes.normal;
  const srcIdx = beadProto.index;
  const beadCount = 24;
  const trackR = 0.19;
  const trackY = 0.0315;

  const positions: number[] = [];
  const normals: number[] = [];

  for (let b = 0; b < beadCount; b++) {
    const ang = (b / beadCount) * Math.PI * 2;
    const ox = Math.cos(ang) * trackR;
    const oz = Math.sin(ang) * trackR;

    const pushVert = (vi: number) => {
      positions.push(
        srcPos.getX(vi) + ox,
        srcPos.getY(vi) * 0.65 + trackY,
        srcPos.getZ(vi) + oz,
      );
      normals.push(srcNorm.getX(vi), srcNorm.getY(vi), srcNorm.getZ(vi));
    };

    if (srcIdx) {
      for (let k = 0; k < srcIdx.count; k++) {
        pushVert(srcIdx.getX(k));
      }
    } else {
      for (let k = 0; k < srcPos.count; k++) {
        pushVert(k);
      }
    }
  }

  beadProto.dispose();
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return merged;
}

function buildGoldRoyalCrownGeo(): THREE.BufferGeometry {
  // Shape (x, y) rotates by -PI/2 around X -> (x, z_extrude, -y), so +y points NORTH (-Z)
  const crownShape = new THREE.Shape();
  crownShape.moveTo(-0.104, -0.078);
  crownShape.lineTo(-0.126, 0.044); // Left royal peak
  crownShape.lineTo(-0.055, -0.008); // Left valley
  crownShape.lineTo(0.0, 0.102); // Center tall royal peak
  crownShape.lineTo(0.055, -0.008); // Right valley
  crownShape.lineTo(0.126, 0.044); // Right royal peak
  crownShape.lineTo(0.104, -0.078); // Base right
  crownShape.closePath();

  const geo = new THREE.ExtrudeGeometry(crownShape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.0075,
    bevelSize: 0.0055,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.021, 0);
  geo.computeVertexNormals();
  return geo;
}

function buildGoldCrownBandGeo(): THREE.BufferGeometry {
  // Sculpted embossed lower crown band bar seated proudly across the base of the 3-peak crown
  const w = 0.112;
  const yBot = -0.098;
  const yTop = -0.068;
  const r = 0.008;
  const band = new THREE.Shape();
  band.moveTo(-w + r, yBot);
  band.lineTo(w - r, yBot);
  band.quadraticCurveTo(w, yBot, w, yBot + r);
  band.lineTo(w, yTop - r);
  band.quadraticCurveTo(w, yTop, w - r, yTop);
  band.lineTo(-w + r, yTop);
  band.quadraticCurveTo(-w, yTop, -w, yTop - r);
  band.lineTo(-w, yBot + r);
  band.quadraticCurveTo(-w, yBot, -w + r, yBot);
  band.closePath();

  const geo = new THREE.ExtrudeGeometry(band, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.0045,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.021, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Exact corner jeweler claw prong coordinates derived directly from each crystal's girdle corners */
function buildGemProngPositions(color: GemColor): [number, number, number][] {
  const poly = GEM_OUTLINES[color];
  const y = GEM_GIRDLE_Y[color] + 0.005;

  if (color === 'green') {
    // Classic 4 corner-chamfer emerald prongs seated directly on the 4 beveled emerald corners
    const cornerPairs: readonly [number, number][] = [
      [7, 0],
      [1, 2],
      [3, 4],
      [5, 6],
    ];
    return cornerPairs.map(([a, b]) => {
      const mx = (poly[a][0] + poly[b][0]) * 0.5;
      const mz = (poly[a][1] + poly[b][1]) * 0.5;
      return [mx * 1.035, y, mz * 1.035];
    });
  }

  // All iconic polygon corner vertices for Diamond (5), Sapphire (6), Ruby (6), Onyx (4)
  const [cx, cz] = polygonCentroidXZ(poly);
  return poly.map(([vx, vz]) => {
    const dx = vx - cx;
    const dz = vz - cz;
    const len = Math.hypot(dx, dz) || 1;
    const push = 0.0065;
    return [vx + (dx / len) * push, y, vz + (dz / len) * push];
  });
}

// ============================================================================
// Shared Static & Merged Geometries (constructed once at module load)
// ============================================================================

/** Merges multiple indexed or non-indexed position+normal BufferGeometries into a single draw call */
function mergePosNormParts(
  parts: readonly {
    geo: THREE.BufferGeometry;
    offset?: [number, number, number];
    scale?: [number, number, number];
  }[],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];

  for (const part of parts) {
    const ox = part.offset?.[0] ?? 0;
    const oy = part.offset?.[1] ?? 0;
    const oz = part.offset?.[2] ?? 0;
    const sx = part.scale?.[0] ?? 1;
    const sy = part.scale?.[1] ?? 1;
    const sz = part.scale?.[2] ?? 1;
    const invSx = 1 / sx;
    const invSy = 1 / sy;
    const invSz = 1 / sz;

    const pAttr = part.geo.getAttribute('position');
    const nAttr = part.geo.getAttribute('normal');
    const idx = part.geo.index;

    const pushVert = (vi: number) => {
      positions.push(
        pAttr.getX(vi) * sx + ox,
        pAttr.getY(vi) * sy + oy,
        pAttr.getZ(vi) * sz + oz,
      );
      if (nAttr) {
        const nx = nAttr.getX(vi) * invSx;
        const ny = nAttr.getY(vi) * invSy;
        const nz = nAttr.getZ(vi) * invSz;
        const len = Math.hypot(nx, ny, nz) || 1;
        normals.push(nx / len, ny / len, nz / len);
      } else {
        normals.push(0, 1, 0);
      }
    };

    if (idx) {
      for (let k = 0; k < idx.count; k++) pushVert(idx.getX(k));
    } else {
      for (let k = 0; k < pAttr.count; k++) pushVert(k);
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

const sharedChipBodyGeo = buildSculptedChipBodyGeo();
const sharedBuriedChipWallGeo = buildBuriedChipWallGeo();
const sharedBezelSeatGeo = buildMachinedBezelSeatGeo();
const sharedWellDiscGeo = buildEnamelWellDiscGeo();
const sharedSocketWalnutCollarGeo = buildSocketWalnutCollarGeo();
const sharedSocketBrassBezelGeo = buildSocketBrassBezelGeo();
const sharedTallyWalnutSkirtGeo = buildIntegratedTallyWalnutSkirtGeo();
const sharedTallyPlinthGeo = buildIntegratedTallyPlinthGeo();
const sharedTallyPinsGeo = buildTallyPinsGeo();
const sharedTallyFacePlateGeo = buildTallyFacePlateGeo();

/** Single merged walnut collar + tally skirt geometry (instanced once across all 6 sockets) */
const sharedMergedSocketWalnutGeo = mergePosNormParts([
  { geo: sharedSocketWalnutCollarGeo },
  { geo: sharedTallyWalnutSkirtGeo },
]);

/** Single merged cast-bronze circular socket bezel + sloped tally housing per stack */
const sharedMergedSocketBrassGeo = mergePosNormParts([
  { geo: sharedSocketBrassBezelGeo },
  { geo: sharedTallyPlinthGeo },
]);

const sharedSocketFloorDiscGeo = (() => {
  const geo = new THREE.CircleGeometry(0.409, 24);
  geo.rotateX(-Math.PI / 2);
  return geo;
})();
const sharedChipShadowPlaneGeo = new THREE.PlaneGeometry(1, 1);
const sharedSelectionPoolGeo = new THREE.PlaneGeometry(1.32, 1.32);
const sharedSelectionVeilGeo = new THREE.PlaneGeometry(1.04, 1.04);
const sharedHitCylinderGeo = new THREE.CylinderGeometry(
  CHIP_RADIUS + 0.06,
  CHIP_RADIUS + 0.06,
  1,
  12,
);
const sharedHitCylinderMat = new THREE.MeshBasicMaterial();
const sharedSocketWalnutMat = new THREE.MeshStandardMaterial({
  color: '#24150c',
  roughness: 0.66,
  metalness: 0.05,
  envMapIntensity: 0.56,
});
const SHARED_BRONZE_MATS = {
  idle: new THREE.MeshStandardMaterial({
    color: '#a08042',
    emissive: '#000000',
    emissiveIntensity: 0,
    roughness: 0.33,
    metalness: 0.92,
    envMapIntensity: 1.45,
  }),
  hover: new THREE.MeshStandardMaterial({
    color: '#cea656',
    emissive: '#7a5c22',
    emissiveIntensity: 0.3,
    roughness: 0.26,
    metalness: 0.92,
    envMapIntensity: 1.45,
  }),
  staged: new THREE.MeshStandardMaterial({
    color: '#c8a050',
    emissive: '#6f531e',
    emissiveIntensity: 0.26,
    roughness: 0.26,
    metalness: 0.92,
    envMapIntensity: 1.45,
  }),
  empty: new THREE.MeshStandardMaterial({
    color: '#624f2d',
    emissive: '#000000',
    emissiveIntensity: 0,
    roughness: 0.46,
    metalness: 0.92,
    envMapIntensity: 1.45,
  }),
} as const;
const SHARED_PIN_MATS = {
  idle: new THREE.MeshStandardMaterial({
    color: '#c29e54',
    emissive: '#000000',
    emissiveIntensity: 0,
    roughness: 0.18,
    metalness: 0.95,
    envMapIntensity: 1.75,
  }),
  hover: new THREE.MeshStandardMaterial({
    color: '#e5c476',
    emissive: '#7a5c22',
    emissiveIntensity: 0.255,
    roughness: 0.18,
    metalness: 0.95,
    envMapIntensity: 1.75,
  }),
  staged: new THREE.MeshStandardMaterial({
    color: '#e5c476',
    emissive: '#6f531e',
    emissiveIntensity: 0.221,
    roughness: 0.18,
    metalness: 0.95,
    envMapIntensity: 1.75,
  }),
  empty: new THREE.MeshStandardMaterial({
    color: '#78633b',
    emissive: '#000000',
    emissiveIntensity: 0,
    roughness: 0.32,
    metalness: 0.95,
    envMapIntensity: 1.75,
  }),
} as const;
const sharedProngGeo = new THREE.SphereGeometry(0.0128, 6, 6);
const sharedCrownPearlGeo = new THREE.SphereGeometry(0.0185, 8, 6);

const goldBullionRingGeo = buildGoldBullionRingGeo();
const goldRimBeadsGeo = buildGoldRimBeadsGeo();
const goldCrownGeo = buildGoldRoyalCrownGeo();
const goldCrownBandGeo = buildGoldCrownBandGeo();

const GOLD_CROWN_PEARLS: readonly { pos: [number, number, number]; scale: number }[] = [
  { pos: [0, 0.046, -0.114], scale: 1.0 },
  { pos: [-0.135, 0.043, -0.052], scale: 0.84 },
  { pos: [0.135, 0.043, -0.052], scale: 0.84 },
];

/** Single draw-call merged 24k Gold Royal Crown assembly (rim beads + crown + band + 3 finial pearls) */
const MERGED_GOLD_CROWN_GEO = mergePosNormParts([
  { geo: goldRimBeadsGeo },
  { geo: goldCrownGeo },
  { geo: goldCrownBandGeo },
  ...GOLD_CROWN_PEARLS.map((p) => ({
    geo: sharedCrownPearlGeo,
    offset: p.pos,
    scale: [p.scale, p.scale * 0.86, p.scale] as [number, number, number],
  })),
]);

const GEM_CRYSTAL_GEOS: Record<GemColor, THREE.BufferGeometry> = {
  // White Diamond: Bespoke sculpted 5-point classic brilliant diamond
  white: buildDiamondCrystalGeo(),

  // Blue Sapphire: Exact 6-vertex upright royal hexagon with 12 bold beveled crown facets
  blue: buildMultiTierFacetedCrystal(
    [
      { poly: scalePolygonXZ(SAPPHIRE_OUTLINE, 0.88), y: 0.002 },
      { poly: SAPPHIRE_OUTLINE, y: GEM_GIRDLE_Y.blue },
      { poly: scalePolygonXZ(SAPPHIRE_OUTLINE, 0.76), y: 0.048 },
      { poly: scalePolygonXZ(SAPPHIRE_OUTLINE, 0.53), y: 0.068 },
    ],
    [0, 0.071, 0],
  ),

  // Green Emerald: Authentic 8-vertex tall rectangular 3-tier concentric stair step-cut!
  green: buildMultiTierFacetedCrystal([
    { poly: scalePolygonXZ(EMERALD_OUTLINE, 0.89), y: 0.002 },
    { poly: EMERALD_OUTLINE, y: GEM_GIRDLE_Y.green },
    { poly: scalePolygonXZ(EMERALD_OUTLINE, 0.84), y: 0.039 },
    { poly: scalePolygonXZ(EMERALD_OUTLINE, 0.77), y: 0.042 },
    { poly: scalePolygonXZ(EMERALD_OUTLINE, 0.62), y: 0.057 },
    { poly: scalePolygonXZ(EMERALD_OUTLINE, 0.55), y: 0.06 },
    { poly: scalePolygonXZ(EMERALD_OUTLINE, 0.43), y: 0.07 },
  ]),

  // Red Ruby: Exact 6-vertex high-shouldered royal shield/crest with proud faceted crown
  red: buildMultiTierFacetedCrystal(
    [
      { poly: scalePolygonXZ(RUBY_OUTLINE, 0.88), y: 0.002 },
      { poly: RUBY_OUTLINE, y: GEM_GIRDLE_Y.red },
      { poly: scalePolygonXZ(RUBY_OUTLINE, 0.74), y: 0.051 },
      { poly: scalePolygonXZ(RUBY_OUTLINE, 0.53), y: 0.072 },
    ],
    [0, 0.0755, 0.002],
  ),

  // Black Onyx: Exact 4-vertex razor-sharp elongated marquise/lozenge with crisp mirror bevels
  black: buildMultiTierFacetedCrystal(
    [
      { poly: scalePolygonXZ(ONYX_OUTLINE, 0.87), y: 0.002 },
      { poly: ONYX_OUTLINE, y: GEM_GIRDLE_Y.black },
      { poly: scalePolygonXZ(ONYX_OUTLINE, 0.72), y: 0.049 },
      { poly: scalePolygonXZ(ONYX_OUTLINE, 0.47), y: 0.07 },
    ],
    [0, 0.0735, 0],
  ),
};

const GEM_SETTING_GEOS: Record<GemColor, THREE.BufferGeometry> = {
  white: buildConformalPolygonSetting(DIAMOND_OUTLINE, GEM_GIRDLE_Y.white),
  blue: buildConformalPolygonSetting(SAPPHIRE_OUTLINE, GEM_GIRDLE_Y.blue),
  green: buildConformalPolygonSetting(EMERALD_OUTLINE, GEM_GIRDLE_Y.green),
  red: buildConformalPolygonSetting(RUBY_OUTLINE, GEM_GIRDLE_Y.red),
  black: buildConformalPolygonSetting(ONYX_OUTLINE, GEM_GIRDLE_Y.black),
};

const GEM_PRONG_POSITIONS: Record<GemColor, [number, number, number][]> = {
  white: buildGemProngPositions('white'),
  blue: buildGemProngPositions('blue'),
  green: buildGemProngPositions('green'),
  red: buildGemProngPositions('red'),
  black: buildGemProngPositions('black'),
};

/**
 * Single draw-call merged precious-metal bezel + conformal polygonal cup + all jeweler claw prongs
 * for each of the 5 gem chip types (eliminates 34 separate prong/setting draw calls!).
 */
const MERGED_GEM_BEZEL_SETTING_GEOS: Record<GemColor, THREE.BufferGeometry> = {
  white: mergePosNormParts([
    { geo: sharedBezelSeatGeo },
    { geo: GEM_SETTING_GEOS.white, offset: [0, WELL_FLOOR_Y, 0] },
    ...GEM_PRONG_POSITIONS.white.map((p) => ({
      geo: sharedProngGeo,
      offset: [p[0], p[1] + WELL_FLOOR_Y, p[2]] as [number, number, number],
      scale: [1, 0.85, 1] as [number, number, number],
    })),
  ]),
  blue: mergePosNormParts([
    { geo: sharedBezelSeatGeo },
    { geo: GEM_SETTING_GEOS.blue, offset: [0, WELL_FLOOR_Y, 0] },
    ...GEM_PRONG_POSITIONS.blue.map((p) => ({
      geo: sharedProngGeo,
      offset: [p[0], p[1] + WELL_FLOOR_Y, p[2]] as [number, number, number],
      scale: [1, 0.85, 1] as [number, number, number],
    })),
  ]),
  green: mergePosNormParts([
    { geo: sharedBezelSeatGeo },
    { geo: GEM_SETTING_GEOS.green, offset: [0, WELL_FLOOR_Y, 0] },
    ...GEM_PRONG_POSITIONS.green.map((p) => ({
      geo: sharedProngGeo,
      offset: [p[0], p[1] + WELL_FLOOR_Y, p[2]] as [number, number, number],
      scale: [1, 0.85, 1] as [number, number, number],
    })),
  ]),
  red: mergePosNormParts([
    { geo: sharedBezelSeatGeo },
    { geo: GEM_SETTING_GEOS.red, offset: [0, WELL_FLOOR_Y, 0] },
    ...GEM_PRONG_POSITIONS.red.map((p) => ({
      geo: sharedProngGeo,
      offset: [p[0], p[1] + WELL_FLOOR_Y, p[2]] as [number, number, number],
      scale: [1, 0.85, 1] as [number, number, number],
    })),
  ]),
  black: mergePosNormParts([
    { geo: sharedBezelSeatGeo },
    { geo: GEM_SETTING_GEOS.black, offset: [0, WELL_FLOOR_Y, 0] },
    ...GEM_PRONG_POSITIONS.black.map((p) => ({
      geo: sharedProngGeo,
      offset: [p[0], p[1] + WELL_FLOOR_Y, p[2]] as [number, number, number],
      scale: [1, 0.85, 1] as [number, number, number],
    })),
  ]),
};

// ============================================================================
// Luxury PBR Chip & Gemstone Materials
// ============================================================================

interface ChipMaterialBundle {
  bodyMat: THREE.Material;
  wellMat: THREE.Material;
  bezelMat: THREE.Material;
  crystalMat: THREE.Material;
  goldCrownMat?: THREE.MeshStandardMaterial;
}

const chipMaterialCache = new Map<TokenColor, ChipMaterialBundle>();

const METAL_SETTING_TINT: Record<TokenColor, string> = {
  white: '#e1eaf5', // Polished Platinum / White Gold
  blue: '#d9e6f8', // 18k White Gold
  green: '#e8c46c', // 18k Warm Yellow Gold
  red: '#ebb997', // 18k Rose Gold
  black: '#d4cde2', // Brushed Rhodium Platinum
  gold: '#f5cf6b', // 24k Venetian Gold
};

function getChipMaterials(color: TokenColor): ChipMaterialBundle {
  const existing = chipMaterialCache.get(color);
  if (existing) return existing;

  const isGold = color === 'gold';
  const rimTex = getLuxuryChipRimTexture(color);
  const rimPbr = getLuxuryChipRimPbrMaps(isGold);
  const wellTex = getLuxuryChipWellTexture(color);
  const wellPbr = getLuxuryChipWellPbrMaps();

  const bodyMat = isGold
    ? new THREE.MeshStandardMaterial({
        map: rimTex,
        roughnessMap: rimPbr.roughnessMap,
        metalnessMap: rimPbr.metalnessMap,
        bumpMap: rimPbr.bumpMap,
        bumpScale: 0.009,
        roughness: 1.0,
        metalness: 1.0,
        envMapIntensity: 1.15,
      })
    : new THREE.MeshStandardMaterial({
        map: rimTex,
        roughnessMap: rimPbr.roughnessMap,
        metalnessMap: rimPbr.metalnessMap,
        bumpMap: rimPbr.bumpMap,
        bumpScale: 0.007,
        roughness: 1.0,
        metalness: 1.0,
        envMapIntensity: 0.56,
      });

  const wellMat = new THREE.MeshStandardMaterial({
    map: wellTex,
    roughnessMap: wellPbr.roughnessMap,
    metalnessMap: wellPbr.metalnessMap,
    bumpMap: wellPbr.bumpMap,
    bumpScale: 0.004,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 0.52,
  });

  const bezelMat = new THREE.MeshStandardMaterial({
    color: METAL_SETTING_TINT[color],
    roughness: 0.22,
    metalness: 0.92,
    envMapIntensity: 1.3,
  });

  let crystalMat: THREE.Material;
  let goldCrownMat: THREE.MeshStandardMaterial | undefined;

  switch (color) {
    case 'white':
      // True dielectric brilliant diamond — crisp icy-white body across EVERY angle (never turns dark grey)
      crystalMat = new THREE.MeshStandardMaterial({
        color: '#f2f7fc',
        emissive: '#bcd3ec',
        emissiveIntensity: 0.22,
        roughness: 0.16,
        metalness: 0.08,
        envMapIntensity: 1.15,
        flatShading: true,
      });
      break;
    case 'blue':
      // True dielectric royal sapphire — pure cobalt-sapphire facets from top-down & tilted angles (zero whiteout!)
      crystalMat = new THREE.MeshStandardMaterial({
        color: '#2158e2',
        emissive: '#0f36a6',
        emissiveIntensity: 0.38,
        roughness: 0.17,
        metalness: 0.05,
        envMapIntensity: 1.05,
        flatShading: true,
      });
      break;
    case 'green':
      // True dielectric Colombian emerald
      crystalMat = new THREE.MeshStandardMaterial({
        color: '#10a669',
        emissive: '#065736',
        emissiveIntensity: 0.36,
        roughness: 0.17,
        metalness: 0.05,
        envMapIntensity: 1.05,
        flatShading: true,
      });
      break;
    case 'red':
      // True dielectric Burmese pigeon-blood ruby
      crystalMat = new THREE.MeshStandardMaterial({
        color: '#d91f44',
        emissive: '#6e0b22',
        emissiveIntensity: 0.38,
        roughness: 0.17,
        metalness: 0.05,
        envMapIntensity: 1.05,
        flatShading: true,
      });
      break;
    case 'black':
      // Polished volcanic obsidian lozenge catching crisp pewter edge facets without washing out or turning muddy
      crystalMat = new THREE.MeshStandardMaterial({
        color: '#342c47',
        emissive: '#1b152b',
        emissiveIntensity: 0.34,
        roughness: 0.18,
        metalness: 0.28,
        envMapIntensity: 1.28,
        flatShading: true,
      });
      break;
    case 'gold':
      // Satin brushed 22k gold inner bullion coin collar & recessed field
      crystalMat = new THREE.MeshStandardMaterial({
        color: '#d8a638',
        emissive: '#382003',
        emissiveIntensity: 0.14,
        roughness: 0.26,
        metalness: 0.9,
        envMapIntensity: 1.25,
      });
      // Burnished 24k gold for the sculpted 3D Royal Crown, base band & finial pearls
      goldCrownMat = new THREE.MeshStandardMaterial({
        color: '#f7d874',
        emissive: '#4d2f04',
        emissiveIntensity: 0.18,
        roughness: 0.19,
        metalness: 0.92,
        envMapIntensity: 1.45,
      });
      break;
  }

  const bundle: ChipMaterialBundle = {
    bodyMat,
    wellMat,
    bezelMat,
    crystalMat,
    goldCrownMat,
  };
  chipMaterialCache.set(color, bundle);
  return bundle;
}

export interface SculptedChipVisualProps {
  color: TokenColor;
  showCrystal: boolean;
  showBottomDisc?: boolean;
}

/**
 * Watchmaker-grade sculpted 3D poker chip:
 * - Seamless 64-segment Monaco porcelain-and-gold twin-bar inlaid beveled rim (or milled 24k bullion)
 * - Double-stepped machined precious-metal bezel collar sealing rim-to-well with 0.000mm gap
 * - Recessed sunburst guilloche watch-dial enamel plate tailored per gem for maximum brilliance
 * - Bespoke iconic 3D faceted gemstone matching GemBadge.tsx (5-point Diamond, 6-point Sapphire hex,
 *   8-point 3-step Emerald, 6-point Ruby shield, 4-point Onyx lozenge) with conformal polygonal cup
 *   & corner claw prongs — OR sculpted 3D Venetian Royal Crown embossed bullion medallion for Gold!
 */
export function SculptedChipVisual({
  color,
  showCrystal,
  showBottomDisc = false,
}: SculptedChipVisualProps) {
  const mats = useMemo(() => getChipMaterials(color), [color]);
  const isGold = color === 'gold';
  const gemColor = isGold ? null : (color as GemColor);

  return (
    <>
      {/* Sculpted beveled porcelain / 24k bullion outer rim & knurled wall */}
      <mesh
        geometry={sharedChipBodyGeo}
        material={mats.bodyMat}
      />

      {/* Only render inner bezel collar & recessed enamel dial when visible (top, staged, or flying) */}
      {(showCrystal || showBottomDisc) && (
        <>
          {/* For gem top chips, bezel + conformal setting + all claw prongs render in ONE merged draw call */}
          {showCrystal && gemColor ? (
            <mesh
              geometry={MERGED_GEM_BEZEL_SETTING_GEOS[gemColor]}
              material={mats.bezelMat}
            />
          ) : (
            <mesh
              geometry={sharedBezelSeatGeo}
              material={mats.bezelMat}
            />
          )}

          {/* Recessed watch-dial sunburst guilloche enamel well seated flush beneath bezel lip */}
          <mesh
            geometry={sharedWellDiscGeo}
            material={mats.wellMat}
            position={[0, WELL_FLOOR_Y, 0]}
          />
        </>
      )}

      {/* Underside enamel dial & stepped bezel for tumbling flying chips */}
      {showBottomDisc && (
        <>
          <mesh
            geometry={sharedWellDiscGeo}
            material={mats.wellMat}
            position={[0, -WELL_FLOOR_Y, 0]}
            rotation={[Math.PI, 0, 0]}
          />
          <mesh
            geometry={sharedBezelSeatGeo}
            material={mats.bezelMat}
            rotation={[Math.PI, 0, 0]}
          />
        </>
      )}

      {/* Iconic 3D sculpted gemstone OR merged 3D Gold Royal Crown Medallion */}
      {showCrystal && (
        <group position={[0, WELL_FLOOR_Y, 0]}>
          {isGold ? (
            <>
              {/* Milled 24k Venetian inner coin collar & satin field */}
              <mesh
                geometry={goldBullionRingGeo}
                material={mats.crystalMat}
              />
              {/* Single merged draw call for rim beads + 3-peak Royal Crown + base band + 3 pearls */}
              <mesh
                geometry={MERGED_GOLD_CROWN_GEO}
                material={mats.goldCrownMat ?? mats.bezelMat}
              />
            </>
          ) : (
            gemColor && (
              <mesh
                geometry={GEM_CRYSTAL_GEOS[gemColor]}
                material={mats.crystalMat}
              />
            )
          )}
        </group>
      )}
    </>
  );
}

function getChipStackJitter(color: TokenColor, stackIndex: number) {
  const seed = stackIndex * 19.37 + color.charCodeAt(0) * 3.1;
  return {
    jitterX: Math.sin(seed) * 0.012,
    jitterZ: Math.cos(seed * 1.4) * 0.012,
    showcaseRotY: Math.sin(seed * 2.1) * 0.055,
    buriedRotY: Math.sin(seed * 2.1) * 0.42,
  };
}

interface SingleChipProps {
  color: TokenColor;
  stackIndex: number;
  targetY: number;
  isStaged: boolean;
  isHoveredTop: boolean;
  showCrystal: boolean;
}

function SingleChip({
  color,
  stackIndex,
  targetY,
  isStaged,
  isHoveredTop,
  showCrystal,
}: SingleChipProps) {
  const groupRef = useRef<THREE.Group>(null);

  // Showcase upright alignment (±3 deg) on top/staged chips so every iconic gem & crown faces the player;
  // buried lower chips retain subtle organic hand-stacked rim stripe rotation.
  const { jitterX, jitterZ, showcaseRotY, buriedRotY } = useMemo(
    () => getChipStackJitter(color, stackIndex),
    [color, stackIndex],
  );

  const initialRotY = showCrystal ? showcaseRotY : buriedRotY;

  useFrame((_, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const dt = Math.min(delta, 0.05);

    const desiredRotY = showCrystal ? showcaseRotY : buriedRotY;
    const targetTiltX = isStaged ? 0.105 : isHoveredTop ? 0.11 : 0;
    const desiredScale = isStaged ? 1.06 : isHoveredTop ? 1.035 : 1.0;

    const dy = Math.abs(g.position.y - targetY);
    const drx = Math.abs(g.rotation.x - targetTiltX);
    const dry = Math.abs(g.rotation.y - desiredRotY);
    const drz = Math.abs(g.rotation.z);
    const ds = Math.abs(g.scale.x - desiredScale);

    if (dy + drx + dry + drz + ds <= 0.0008) {
      if (dy > 0) g.position.y = targetY;
      if (drx > 0) g.rotation.x = targetTiltX;
      if (dry > 0) g.rotation.y = desiredRotY;
      if (drz > 0) g.rotation.z = 0;
      if (ds > 0) g.scale.set(desiredScale, 1, desiredScale);
      return;
    }

    g.position.y = THREE.MathUtils.damp(g.position.y, targetY, 12, dt);
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, desiredRotY, 10, dt);
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, targetTiltX, 10, dt);
    g.rotation.z = THREE.MathUtils.damp(g.rotation.z, 0, 10, dt);

    const nextScale = THREE.MathUtils.damp(g.scale.x, desiredScale, 12, dt);
    g.scale.set(nextScale, 1, nextScale);

    requestRenderFrame();
  });

  return (
    <group
      ref={groupRef}
      position={[jitterX, targetY, jitterZ]}
      rotation={[0, initialRotY, 0]}
    >
      <SculptedChipVisual color={color} showCrystal={showCrystal} />
    </group>
  );
}

interface SelectionCausticGlowProps {
  unstagedCount: number;
}

/**
 * Volumetric feathered golden-champagne caustic pool rendered underneath lifted/staged chips.
 * Note: local warm bounce lighting is provided by PooledStagedBounceLight (persistent pointLight)
 * so staging chips NEVER changes NUM_POINT_LIGHTS or triggers runtime GLSL shader recompilation!
 */
function SelectionCausticGlow({ unstagedCount }: SelectionCausticGlowProps) {
  const haloTex = useMemo(() => getSelectionHaloTexture(), []);
  const trayPoolRef = useRef<THREE.Mesh>(null);
  const trayMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const airVeilRef = useRef<THREE.Mesh>(null);
  const airVeilMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const topUnstagedY = unstagedCount * (CHIP_HEIGHT + 0.004);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    let dirty = false;

    if (trayPoolRef.current) {
      const s = trayPoolRef.current.scale.x;
      if (Math.abs(s - 1.01) > 0.002) {
        const nextS = THREE.MathUtils.damp(s, 1.01, 10, dt);
        trayPoolRef.current.scale.set(nextS, nextS, 1);
        dirty = true;
      }
    }

    if (trayMatRef.current) {
      const op = trayMatRef.current.opacity;
      if (Math.abs(op - 0.86) > 0.004) {
        trayMatRef.current.opacity = THREE.MathUtils.damp(op, 0.86, 10, dt);
        dirty = true;
      } else if (op !== 0.86) {
        trayMatRef.current.opacity = 0.86;
      }
    }

    if (airVeilRef.current) {
      const vs = airVeilRef.current.scale.x;
      if (Math.abs(vs - 0.99) > 0.002) {
        const nextVs = THREE.MathUtils.damp(vs, 0.99, 10, dt);
        airVeilRef.current.scale.set(nextVs, nextVs, 1);
        dirty = true;
      }
    }

    if (airVeilMatRef.current) {
      const op = airVeilMatRef.current.opacity;
      if (Math.abs(op - 0.48) > 0.004) {
        airVeilMatRef.current.opacity = THREE.MathUtils.damp(op, 0.48, 10, dt);
        dirty = true;
      } else if (op !== 0.48) {
        airVeilMatRef.current.opacity = 0.48;
      }
    }

    if (dirty) {
      requestRenderFrame();
    }
  });

  return (
    <group>
      {/* Primary soft volumetric caustic pool resting over the inlaid socket & emerald wool */}
      <mesh
        ref={trayPoolRef}
        geometry={sharedSelectionPoolGeo}
        position={[0, 0.011, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[0.92, 0.92, 1]}
        renderOrder={2}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={trayMatRef}
          map={haloTex}
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Secondary delicate caustic cushion directly beneath the levitating chip */}
      {unstagedCount > 0 && (
        <mesh
          ref={airVeilRef}
          geometry={sharedSelectionVeilGeo}
          position={[0, topUnstagedY + 0.014, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[0.9, 0.9, 1]}
          renderOrder={3}
          raycast={() => null}
        >
          <meshBasicMaterial
            ref={airVeilMatRef}
            map={haloTex}
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}

/**
 * Persistent pooled pointLight illuminating lifted/staged chips without EVER mounting or
 * unmounting dynamically — completely eliminating the 2.2s GLSL shader-recompilation freeze!
 */
function PooledStagedBounceLight({
  stagedTokens,
  bank,
}: {
  stagedTokens: Partial<Record<GemColor, number>>;
  bank: Record<TokenColor, number>;
}) {
  const lightRef = useRef<THREE.PointLight>(null);

  const activeTarget = useMemo(() => {
    const entries = (Object.entries(stagedTokens) as [GemColor, number][]).filter(
      ([, n]) => n > 0,
    );
    if (entries.length === 0) return null;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const [color, staged] of entries) {
      const [wx, , wz] = getBankTokenWorldPos(color);
      const unstaged = Math.max(0, (bank[color] ?? 0) - staged);
      sx += wx;
      sy += 0.014 + unstaged * (CHIP_HEIGHT + 0.004) + 0.24;
      sz += wz;
    }
    const inv = 1 / entries.length;
    return [sx * inv, sy * inv, sz * inv] as const;
  }, [stagedTokens, bank]);

  useFrame((_, delta) => {
    const light = lightRef.current;
    if (!light) return;
    const dt = Math.min(delta, 0.05);

    if (activeTarget) {
      const targetInt = 0.58;
      const diff =
        Math.abs(light.position.x - activeTarget[0]) +
        Math.abs(light.position.y - activeTarget[1]) +
        Math.abs(light.position.z - activeTarget[2]) +
        Math.abs(light.intensity - targetInt);
      if (diff <= 0.003) {
        light.position.set(activeTarget[0], activeTarget[1], activeTarget[2]);
        light.intensity = targetInt;
        return;
      }
      light.position.x = THREE.MathUtils.damp(light.position.x, activeTarget[0], 12, dt);
      light.position.y = THREE.MathUtils.damp(light.position.y, activeTarget[1], 12, dt);
      light.position.z = THREE.MathUtils.damp(light.position.z, activeTarget[2], 12, dt);
      light.intensity = THREE.MathUtils.damp(light.intensity, targetInt, 10, dt);
      requestRenderFrame();
    } else if (light.intensity > 0.001) {
      light.intensity = THREE.MathUtils.damp(light.intensity, 0, 10, dt);
      if (light.intensity <= 0.002) light.intensity = 0;
      else requestRenderFrame();
    }
  });

  return (
    <pointLight
      ref={lightRef}
      position={[4.82, 0.4, 0]}
      color="#ffe3a3"
      intensity={0}
      distance={3.2}
      decay={1.8}
    />
  );
}

/** Single InstancedMesh rendering all 6 dark-walnut circular coasters + tally skirts in ONE draw call */
function SharedSocketWalnutInstanced() {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    TOKEN_COLORS.forEach((color, idx) => {
      const [wx, , wz] = getBankTokenWorldPos(color);
      dummy.position.set(wx, 0.014, wz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  return (
    <instancedMesh
      ref={meshRef}
      args={[sharedMergedSocketWalnutGeo, sharedSocketWalnutMat, TOKEN_COLORS.length]}
      receiveShadow
      frustumCulled={false}
    />
  );
}

const MAX_BURIED_CHIPS_PER_STACK = 8;

interface TokenStackProps {
  color: TokenColor;
  count: number;
  stagedCount: number;
  canInteract: boolean;
}

function TokenStack({
  color,
  count,
  stagedCount,
  canInteract,
}: TokenStackProps) {
  const [hovered, setHovered] = useState(false);
  const lastHoverSfxAtRef = useRef(0);
  const buriedMeshRef = useRef<THREE.InstancedMesh>(null);
  const toggleStageToken = useGameStore((s) => s.toggleStageToken);
  const showToast = useGameStore((s) => s.showToast);

  const [wx, , wz] = getBankTokenWorldPos(color);
  const isGold = color === 'gold';
  const chipMats = useMemo(() => getChipMaterials(color), [color]);

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!canInteract) return;
    if (isGold) {
      soundEngine.playChipClink(1.3);
      showToast('黄金筹码不可直接拿取，请点击发展卡或牌库进行「预留」获得', 'gold');
      return;
    }
    toggleStageToken(color as GemColor);
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const wasHovered = hovered;
    setHovered(true);
    requestRenderFrame();
    if (canInteract && count > 0) {
      document.body.style.cursor = 'pointer';
      const now = performance.now();
      if (!wasHovered && now - lastHoverSfxAtRef.current > 140) {
        lastHoverSfxAtRef.current = now;
        soundEngine.playChipHover();
      }
    }
  };

  const handlePointerOut = () => {
    setHovered(false);
    document.body.style.cursor = 'auto';
    requestRenderFrame();
  };

  // All lower chips strictly covered by the exposed top chip & staged chips render via ONE InstancedMesh
  const buriedCount = count > 0 ? Math.max(0, count - stagedCount - 1) : 0;
  const activeChipIndices = useMemo(() => {
    const out: number[] = [];
    for (let i = buriedCount; i < count; i++) out.push(i);
    return out;
  }, [buriedCount, count]);

  useLayoutEffect(() => {
    const mesh = buriedMeshRef.current;
    if (!mesh) return;
    mesh.count = buriedCount;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < buriedCount; i++) {
      const { jitterX, jitterZ, buriedRotY } = getChipStackJitter(color, i);
      const baseY = CHIP_HEIGHT / 2 + 0.001 + i * (CHIP_HEIGHT + 0.004);
      dummy.position.set(jitterX, baseY, jitterZ);
      dummy.rotation.set(0, buriedRotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    requestRenderFrame();
  }, [color, buriedCount]);

  const emptyWellTex = useMemo(() => getEmptyChipWellTexture(color), [color]);
  const chipShadowTex = useMemo(() => getSoftCircleShadowTexture(), []);
  const badgeTex = useMemo(
    () =>
      getTokenStackBadgeTexture(
        stagedCount > 0 ? `+${stagedCount}` : String(count),
        color,
        stagedCount > 0 ? 'staged' : count === 0 ? 'empty' : 'default',
      ),
    [color, count, stagedCount],
  );
  const unstagedCount = Math.max(0, count - stagedCount);
  const isActiveHover = hovered && count > 0;
  const isStagedAny = stagedCount > 0;
  const socketStateKey = isActiveHover
    ? 'hover'
    : isStagedAny
      ? 'staged'
      : count === 0
        ? 'empty'
        : 'idle';
  const hitHeight = Math.max(0.45, count * CHIP_HEIGHT + 0.38);
  const shadowScaleX = CHIP_RADIUS * (3.2 + Math.min(unstagedCount, 7) * 0.065);
  const shadowScaleY = CHIP_RADIUS * (3.2 + Math.min(unstagedCount, 7) * 0.075);

  return (
    <group
      position={[wx, 0.014, wz]}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Merged cast-bronze circular socket bezel ring + lug bridge + 9°-sloped octagonal tally housing */}
      <mesh
        geometry={sharedMergedSocketBrassGeo}
        material={SHARED_BRONZE_MATS[socketStateKey]}
      />

      {/* Two microscopic sculpted 3D burnished-bronze watchmaker mounting pins on the sloped bezel */}
      <mesh
        geometry={sharedTallyPinsGeo}
        material={SHARED_PIN_MATS[socketStateKey]}
        receiveShadow
      />

      {/* Recessed anti-glare kiln-fired Venetian jewel-enamel tally tablet seated flush inside bronze housing */}
      <mesh geometry={sharedTallyFacePlateGeo} receiveShadow>
        <meshStandardMaterial
          map={badgeTex}
          color={stagedCount > 0 ? '#d8d2c6' : '#bbb6aa'}
          emissiveMap={badgeTex}
          emissive="#ffffff"
          emissiveIntensity={stagedCount > 0 ? 0.08 : 0}
          roughness={0.95}
          metalness={0.0}
          envMapIntensity={0.06}
        />
      </mesh>

      {/* Recessed color-coded velvet socket floor medallion tucked cleanly beneath the brass bevel */}
      <mesh
        geometry={sharedSocketFloorDiscGeo}
        position={[0, 0, 0]}
        receiveShadow
      >
        <meshStandardMaterial
          map={emptyWellTex}
          roughness={0.86}
          metalness={0.14}
        />
      </mesh>

      {/* Volumetric golden-champagne caustic pool beneath staged chips */}
      {stagedCount > 0 && (
        <SelectionCausticGlow unstagedCount={unstagedCount} />
      )}

      {/* Invisible wider hit cylinder so clicking a stack feels effortless */}
      <mesh
        geometry={sharedHitCylinderGeo}
        material={sharedHitCylinderMat}
        position={[0, Math.max(0.22, count * CHIP_HEIGHT * 0.55), 0]}
        scale={[1, hitHeight, 1]}
        visible={false}
      />

      {/* Live stack-height-reactive soft Gaussian gallery shadow beneath pedestal & chips (zero jagged edges or stale ghosts) */}
      <mesh
        geometry={sharedChipShadowPlaneGeo}
        position={[
          0.025 + Math.min(unstagedCount, 7) * 0.014,
          -0.001,
          0.032 + Math.min(unstagedCount, 7) * 0.018,
        ]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[shadowScaleX, shadowScaleY, 1]}
        renderOrder={1}
        raycast={() => null}
      >
        <meshBasicMaterial
          map={chipShadowTex}
          transparent
          opacity={count > 0 ? 0.36 + Math.min(unstagedCount, 7) * 0.024 : 0.24}
          depthWrite={false}
        />
      </mesh>

      {/* Single InstancedMesh for all buried lower static chips (ultra-lean 280-tri outer wall only!) */}
      <instancedMesh
        ref={buriedMeshRef}
        args={[sharedBuriedChipWallGeo, chipMats.bodyMat, MAX_BURIED_CHIPS_PER_STACK]}
        frustumCulled={false}
        visible={buriedCount > 0}
      />

      {/* Active top + staged chips with bespoke iconic 3D faceted gemstones & fluid levitation */}
      {activeChipIndices.map((i) => {
        const rankFromTop = count - 1 - i;
        const isStaged = !isGold && rankFromTop < stagedCount;
        const isHoveredTop =
          hovered && !isStaged && rankFromTop === stagedCount && canInteract;
        const baseY = CHIP_HEIGHT / 2 + 0.001 + i * (CHIP_HEIGHT + 0.004);
        const stagedSpread = isStaged
          ? (stagedCount - 1 - rankFromTop) * 0.088
          : 0;
        const lift = isStaged
          ? 0.28 + stagedSpread
          : isHoveredTop
            ? 0.1
            : 0;

        return (
          <SingleChip
            key={i}
            color={color}
            stackIndex={i}
            targetY={baseY + lift}
            isStaged={isStaged}
            isHoveredTop={isHoveredTop}
            showCrystal
          />
        );
      })}
    </group>
  );
}

export function TokenBank() {
  const bank = useGameStore((s) => s.game.bank);
  const phase = useGameStore((s) => s.game.phase);
  const canLocalAct = useGameStore(selectCanLocalHumanAct);
  const stagedTokens = useGameStore((s) => s.stagedTokens);

  const canInteract = phase === 'MAIN_ACTION' && canLocalAct;

  return (
    <group>
      <SharedSocketWalnutInstanced />
      <PooledStagedBounceLight stagedTokens={stagedTokens} bank={bank} />
      {TOKEN_COLORS.map((color) => (
        <TokenStack
          key={color}
          color={color}
          count={bank[color]}
          stagedCount={color === 'gold' ? 0 : (stagedTokens[color] ?? 0)}
          canInteract={canInteract}
        />
      ))}
    </group>
  );
}
