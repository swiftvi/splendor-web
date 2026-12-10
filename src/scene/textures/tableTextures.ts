import * as THREE from 'three';
import { requestRenderFrame } from '../renderScheduler';
import { getGpuProfile } from '../gpuProfile';

export interface AntiqueWoodMapSet {
  albedoMap: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
}

export interface ForgedBrassMapSet {
  albedoMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

let cachedAntiqueWoodMaps: AntiqueWoodMapSet | null = null;
let cachedForgedBrassMaps: ForgedBrassMapSet | null = null;
let cachedRoundedTrimOverlay: THREE.CanvasTexture | null = null;

// ============================================================================
// Canonical Widened Widescreen Heirloom Table Dimensions (aligned to Bank X = 4.82)
// ============================================================================

export const TABLE_CENTER_X = 0.0;
export const TABLE_CENTER_Z = -0.1;

export const CARPET_WIDTH = 12.24;
export const CARPET_HEIGHT = 7.5;
export const CARPET_CORNER_RADIUS = 0.24;

/** Top surface Y of the emerald wool playfield (sharedRoundedCarpetGeo height = 0.022 centered at 0) */
export const FRAME_BASE_Y = 0.011;

/** Inner aperture of the sculpted classical hardwood molding (leaves 0.036 crisp brass bezel reveal) */
const MOLDING_INNER_HW = CARPET_WIDTH * 0.5 + 0.036; // 6.156
const MOLDING_INNER_HH = CARPET_HEIGHT * 0.5 + 0.036; // 3.786
const MOLDING_INNER_R = CARPET_CORNER_RADIUS + 0.036; // 0.276

/** Refined, sleek cabinetmaker carved hardwood frame width bringing wool carpet close to table edge */
const MOLDING_RAIL_WIDTH = 0.35;
const MOLDING_S_REF = 0.665;

export const WALNUT_FRAME_WIDTH = (MOLDING_INNER_HW + MOLDING_RAIL_WIDTH) * 2; // 13.012 (half-extent 6.506)
export const WALNUT_FRAME_HEIGHT = (MOLDING_INNER_HH + MOLDING_RAIL_WIDTH) * 2; // 8.272  (half-extent 4.136)
export const WALNUT_FRAME_CORNER_RADIUS = 0.42;

export const WALNUT_APRON_WIDTH = WALNUT_FRAME_WIDTH - 0.32; // 12.692
export const WALNUT_APRON_HEIGHT = WALNUT_FRAME_HEIGHT - 0.32; // 7.952
export const WALNUT_APRON_CORNER_RADIUS = 0.34;

export const PARTITION_RAIL_X = 3.74;

/** Offset from table center to the 4 rounded outer corner arc centers of the sculpted frame */
export const WALNUT_CORNER_OFFSET_X =
  WALNUT_FRAME_WIDTH * 0.5 - WALNUT_FRAME_CORNER_RADIUS; // 5.146
export const WALNUT_CORNER_OFFSET_Z =
  WALNUT_FRAME_HEIGHT * 0.5 - WALNUT_FRAME_CORNER_RADIUS; // 3.716

/** Outer carved decorative ogee shadow channel coordinates (for seating the 4 mid-rail bronze bosses) */
const OUTER_GROOVE_S = 0.49;
const OUTER_GROOVE_Y = 0.044;
const OUTER_GROOVE_FRAC = OUTER_GROOVE_S / MOLDING_S_REF;

export const MID_RAIL_BOSS_Y = FRAME_BASE_Y + OUTER_GROOVE_Y; // 0.055
export const MID_RAIL_BOSS_OFFSET_X =
  MOLDING_INNER_HW + OUTER_GROOVE_FRAC * MOLDING_RAIL_WIDTH;
export const MID_RAIL_BOSS_OFFSET_Z =
  MOLDING_INNER_HH + OUTER_GROOVE_FRAC * MOLDING_RAIL_WIDTH;

// ============================================================================
// 1. Real CC0 Photogrammetry Antique Worn Wood PBR Maps (Poly Haven)
// ============================================================================

/**
 * Loads real scanned 1024x1024 CC0 photogrammetry antique wood PBR maps
 * (`wood_table_worn` from Poly Haven — authentic centuries-worn, hand-stained,
 * scratched, organically patinated hardwood table).
 *
 * Note: Measured Sobel gradients & tangent-normal R/G channel variance confirm the
 * primary wood grain fibers & pores in `antique_wood_diff.jpg` run HORIZONTALLY along U.
 */
export function getAntiqueWoodMaps(): AntiqueWoodMapSet {
  if (cachedAntiqueWoodMaps) return cachedAntiqueWoodMaps;

  const loader = new THREE.TextureLoader();

  const loadMap = (
    url: string,
    isColor: boolean,
    isAo = false,
  ): THREE.Texture => {
    const tex = loader.load(url, () => requestRenderFrame());
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = isColor
      ? THREE.LinearMipmapNearestFilter
      : THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    const gpu = getGpuProfile();
    tex.anisotropy = isColor ? gpu.defaultAnisotropy : gpu.dataAnisotropy;
    if (isAo) {
      tex.channel = 0;
    }
    tex.needsUpdate = true;
    return tex;
  };

  cachedAntiqueWoodMaps = {
    albedoMap: loadMap('/textures/wood/antique_wood_diff.avif', true),
    normalMap: loadMap('/textures/wood/antique_wood_nor_gl.avif', false),
    roughnessMap: loadMap('/textures/wood/antique_wood_rough.avif', false),
    aoMap: loadMap('/textures/wood/antique_wood_ao.avif', false, true),
  };

  return cachedAntiqueWoodMaps;
}

/**
 * Procedural museum-grade hand-forged & chased antique solid-brass PBR texture suite
 * (albedo + high-contrast specular roughness + metalness + chased filigree bump relief).
 * Maps cleanly onto the UV-unwrapped conformal corner clasps & mid-rail cartouche bosses
 * so raised burnished ridges catch razor-sharp metallic glints while recessed scrollwork
 * holds dark oxidized bronze patina.
 */
export function getForgedAntiqueBrassMaps(): ForgedBrassMapSet {
  if (cachedForgedBrassMaps) return cachedForgedBrassMaps;

  const w = 512;
  const h = 256;

  const makeTex = (
    draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void,
    isColor: boolean,
  ): THREE.CanvasTexture => {
    const pw = isColor ? w : 256;
    const ph = isColor ? h : 128;
    const canvas = document.createElement('canvas');
    canvas.width = pw;
    canvas.height = ph;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (!isColor) ctx.scale(pw / w, ph / h);
      draw(ctx, w, h);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = isColor
      ? THREE.LinearMipmapNearestFilter
      : THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    const gpu = getGpuProfile();
    tex.anisotropy = isColor ? gpu.defaultAnisotropy : gpu.dataAnisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  // Deterministic pseudo-random for brushed metal grain & peen variation
  let seed = 1492;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Pre-generate brushed wire strokes & micro-peen hammered facets shared across all 4 maps
  const brushStrokes = Array.from({ length: 420 }, () => ({
    x: rand() * w,
    y: rand() * h,
    len: 36 + rand() * 140,
    bright: rand() > 0.45,
    alpha: 0.04 + rand() * 0.08,
  }));
  const peenMarks = Array.from({ length: 180 }, () => ({
    x: rand() * w,
    y: rand() * h,
    r: 3 + rand() * 8,
    alpha: 0.03 + rand() * 0.05,
    bright: rand() > 0.5,
  }));

  // Helper tracing the symmetric Renaissance chased corner filigree border & central crest
  const drawChasedMotifs = (
    ctx: CanvasRenderingContext2D,
    grooveStyle: string,
    ridgeStyle: string,
  ) => {
    // 1. Twin chased border moldings along inner rim (v ≈ 0.08) & outer astragal (v ≈ 0.56)
    const drawDoubleBand = (yPos: number, gap: number) => {
      ctx.strokeStyle = grooveStyle;
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(14, yPos);
      ctx.lineTo(w - 14, yPos);
      ctx.stroke();

      ctx.strokeStyle = ridgeStyle;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(14, yPos - gap);
      ctx.lineTo(w - 14, yPos - gap);
      ctx.moveTo(14, yPos + gap);
      ctx.lineTo(w - 14, yPos + gap);
      ctx.stroke();
    };

    drawDoubleBand(h * 0.11, 5.0);
    drawDoubleBand(h * 0.56, 4.5);
    drawDoubleBand(h * 0.87, 4.0);

    // 2. Vertical chased end-lug bands near u = 0.06 & u = 0.94
    for (const bx of [w * 0.055, w * 0.945]) {
      ctx.strokeStyle = grooveStyle;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(bx, h * 0.1);
      ctx.lineTo(bx, h * 0.88);
      ctx.stroke();

      ctx.strokeStyle = ridgeStyle;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(bx + (bx < w * 0.5 ? 5 : -5), h * 0.12);
      ctx.lineTo(bx + (bx < w * 0.5 ? 5 : -5), h * 0.86);
      ctx.stroke();
    }

    // 3. Symmetric Renaissance acanthus / scroll flourishes flanking the 45-degree corner apex (u = 0.5)
    const cx = w * 0.5;
    const cy = h * 0.34;
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(dir, 1);

      // Chased scroll S-curve groove + burnished companion highlight
      ctx.lineCap = 'round';
      ctx.strokeStyle = grooveStyle;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.bezierCurveTo(46, -24, 92, -26, 118, -2);
      ctx.bezierCurveTo(134, 12, 152, 18, 174, 4);
      ctx.stroke();

      ctx.strokeStyle = ridgeStyle;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(22, -4);
      ctx.bezierCurveTo(48, -28, 94, -30, 120, -6);
      ctx.bezierCurveTo(136, 8, 154, 14, 176, 0);
      ctx.stroke();

      // Secondary inner volute curl
      ctx.strokeStyle = grooveStyle;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(42, 10);
      ctx.quadraticCurveTo(68, 24, 92, 12);
      ctx.stroke();

      ctx.strokeStyle = ridgeStyle;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(42, 6);
      ctx.quadraticCurveTo(68, 20, 92, 8);
      ctx.stroke();

      ctx.restore();
    }

    // Central chased diamond crest medallion behind center rivet
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(28, 0);
    ctx.lineTo(0, 24);
    ctx.lineTo(-28, 0);
    ctx.closePath();
    ctx.strokeStyle = grooveStyle;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = ridgeStyle;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  };

  // 1. Albedo: rich authentic antique forged brass with dark patinated recesses & warm burnished ridges
  const albedoMap = makeTex((ctx) => {
    const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
    baseGrad.addColorStop(0.0, '#d8b66c'); // burnished inner lip
    baseGrad.addColorStop(0.18, '#b68f44'); // brushed upper deck
    baseGrad.addColorStop(0.46, '#846328'); // slightly recessed groove patina
    baseGrad.addColorStop(0.60, '#dcba6e'); // hand-rubbed outer astragal ridge highlight
    baseGrad.addColorStop(0.78, '#b08940'); // curved bullnose brass body
    baseGrad.addColorStop(1.0, '#6c4f1f'); // lower shaded cheek hem
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle forged peen & directional satin wire-brush grain
    for (const p of peenMarks) {
      ctx.fillStyle = p.bright
        ? `rgba(255, 236, 178, ${p.alpha.toFixed(3)})`
        : `rgba(38, 24, 8, ${p.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const s of brushStrokes) {
      ctx.strokeStyle = s.bright
        ? `rgba(255, 242, 198, ${(s.alpha * 1.15).toFixed(3)})`
        : `rgba(48, 32, 12, ${(s.alpha * 0.9).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + s.len, s.y + (s.bright ? 0.8 : -0.8));
      ctx.stroke();
    }

    drawChasedMotifs(ctx, 'rgba(34, 21, 7, 0.78)', 'rgba(252, 232, 168, 0.72)');
  }, true);

  // 2. Roughness: razor-crisp metallic specular on raised ridges (0.14-0.22) vs matte patina in chased grooves (0.68)
  const roughnessMap = makeTex((ctx) => {
    const rGrad = ctx.createLinearGradient(0, 0, 0, h);
    rGrad.addColorStop(0.0, '#262626'); // 0.15 polished inner chamfer
    rGrad.addColorStop(0.22, '#3c3c3c'); // 0.24 brushed satin brass deck
    rGrad.addColorStop(0.46, '#5c5c5c'); // 0.36 recessed channel
    rGrad.addColorStop(0.60, '#242424'); // 0.14 gleaming burnished astragal ridge
    rGrad.addColorStop(0.78, '#383838'); // 0.22 bullnose sheen
    rGrad.addColorStop(1.0, '#545454'); // 0.33 lower cheek
    ctx.fillStyle = rGrad;
    ctx.fillRect(0, 0, w, h);

    for (const s of brushStrokes) {
      ctx.strokeStyle = s.bright
        ? `rgba(28, 28, 28, ${(s.alpha * 1.4).toFixed(3)})`
        : `rgba(96, 96, 96, ${(s.alpha * 1.2).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + s.len, s.y);
      ctx.stroke();
    }

    drawChasedMotifs(ctx, '#b6b6b6', '#222222');
  }, false);

  // 3. Metalness: pure solid metal (0.96-1.0) across forged body, dipping only inside dark patina grooves (0.58)
  const metalnessMap = makeTex((ctx) => {
    ctx.fillStyle = '#f5f5f5';
    ctx.fillRect(0, 0, w, h);
    drawChasedMotifs(ctx, '#929292', '#ffffff');
  }, false);

  // 4. Bump: embossed border ribs, chased Renaissance scrolls & subtle satin wire brushing
  const bumpMap = makeTex((ctx) => {
    ctx.fillStyle = '#828282';
    ctx.fillRect(0, 0, w, h);

    for (const p of peenMarks) {
      ctx.fillStyle = p.bright ? 'rgba(154,154,154,0.18)' : 'rgba(104,104,104,0.18)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const s of brushStrokes) {
      ctx.strokeStyle = s.bright ? 'rgba(162,162,162,0.14)' : 'rgba(98,98,98,0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + s.len, s.y);
      ctx.stroke();
    }

    drawChasedMotifs(ctx, '#222222', '#f2f2f2');
  }, false);

  cachedForgedBrassMaps = { albedoMap, roughnessMap, metalnessMap, bumpMap };
  return cachedForgedBrassMaps;
}

// ============================================================================
// 2. Sculpted 17th-Century Classical Stepped Ogee & Cove Molding Hardwood Frame
// ============================================================================

interface MoldingProfilePoint {
  s: number; // outward distance from inner brass bezel aperture (0 -> 0.665)
  y: number; // height relative to carpet surface (FRAME_BASE_Y = 0.011)
  patina: number; // baked antique patina intensity (0.28 deep grime -> 1.08 worn ridge)
}

/**
 * Authentic 16th/17th-century European parlor gaming table carved armrest profile.
 * Anchor stations preserve the exact classical double-cove, raised hand-worn armrest deck,
 * outer astragal bead, bullnose descent, and recessed ogee underside apron join, with
 * refined curvature subdivisions so carved coves & beads catch crisp candlelight highlights.
 */
const CLASSICAL_MOLDING_PROFILE: readonly MoldingProfilePoint[] = [
  { s: -0.02, y: -0.018, patina: 0.38 }, // 0: tucked deeply beneath brass bezel (zero gap)
  { s: 0.0, y: 0.026, patina: 0.58 }, // 1: raised inner retaining lip cradling wool carpet
  { s: 0.022, y: 0.04, patina: 0.82 }, // 2: inner bead shoulder
  { s: 0.045, y: 0.046, patina: 0.94 }, // 3: carved inner bead crown (hand-worn warm highlight)
  { s: 0.068, y: 0.038, patina: 0.62 }, // 4: inner cove descent
  { s: 0.084, y: 0.03, patina: 0.44 }, // 5: inner shadow cove left floor
  { s: 0.095, y: 0.027, patina: 0.38 }, // 6: recessed classical inner shadow cove (deep oxidized patina)
  { s: 0.108, y: 0.031, patina: 0.46 }, // 7: inner shadow cove right floor
  { s: 0.145, y: 0.055, patina: 0.98 }, // 8: rising inner step onto sleek molded rail
  { s: 0.19, y: 0.066, patina: 1.04 }, // 9: rail inner shoulder
  { s: 0.24, y: 0.071, patina: 1.08 }, // 10: softly domed hand-worn rail ridge
  { s: 0.33, y: 0.072, patina: 1.08 }, // 11: hand-rubbed rail crown midpoint
  { s: 0.42, y: 0.068, patina: 1.04 }, // 12: outer rail deck
  { s: 0.456, y: 0.058, patina: 0.72 }, // 13: outer channel entry lip
  { s: 0.476, y: 0.046, patina: 0.48 }, // 14: outer ogee shadow channel inner floor
  { s: 0.49, y: 0.044, patina: 0.42 }, // 15: recessed outer carved decorative ogee shadow channel
  { s: 0.506, y: 0.046, patina: 0.48 }, // 16: outer ogee shadow channel outer floor
  { s: 0.545, y: 0.054, patina: 0.92 }, // 17: raised classical outer astragal bead lip
  { s: 0.568, y: 0.05, patina: 0.88 }, // 18: outer astragal bead roll
  { s: 0.61, y: 0.031, patina: 0.74 }, // 19: curved bullnose outer descent
  { s: 0.64, y: 0.01, patina: 0.62 }, // 20: upper ogee curve
  { s: 0.655, y: -0.014, patina: 0.52 }, // 21: outer classical ogee belly
  { s: 0.665, y: -0.05, patina: 0.44 }, // 22: outer cheek midpoint
  { s: 0.665, y: -0.088, patina: 0.4 }, // 23: outer lower cheek
  { s: 0.6, y: -0.145, patina: 0.34 }, // 24: stepped underside cove recess
  { s: 0.48, y: -0.205, patina: 0.28 }, // 25: lower carved table apron join
  { s: 0.32, y: -0.208, patina: 0.26 }, // 26: underside seal into recessed walnut apron
];

const INNER_CX = MOLDING_INNER_HW - MOLDING_INNER_R; // 4.94
const INNER_CZ = MOLDING_INNER_HH - MOLDING_INNER_R; // 3.51
const OUTER_CX = WALNUT_CORNER_OFFSET_X; // 5.265
const OUTER_CZ = WALNUT_CORNER_OFFSET_Z; // 3.835
const CORNER_CENTER_SHIFT_X = OUTER_CX - INNER_CX; // 0.325
const CORNER_CENTER_SHIFT_Z = OUTER_CZ - INNER_CZ; // 0.325

type RailSide = 'N' | 'E' | 'S' | 'W';
type CornerId = 'NE' | 'SE' | 'SW' | 'NW';

type PerimeterStation =
  | { kind: 'straight'; side: RailSide; t: number }
  | { kind: 'corner'; corner: CornerId; angle: number };

/**
 * Evaluates exact (x, z) on the C1-smooth interpolated rounded-rectangle contour
 * at molding profile fraction `f = s / MOLDING_S_REF`.
 * For every fixed `f`, this traces an exact rounded rectangle with C1 tangent continuity
 * across all 8 straight-to-corner transitions and bit-for-bit identical positions across
 * all 4 diagonal 45-degree carpentry miter seams.
 */
function evalContourXZ(station: PerimeterStation, f: number): [number, number] {
  const hw = MOLDING_INNER_HW + f * MOLDING_RAIL_WIDTH;
  const hh = MOLDING_INNER_HH + f * MOLDING_RAIL_WIDTH;
  const r = MOLDING_INNER_R + f * (WALNUT_FRAME_CORNER_RADIUS - MOLDING_INNER_R);
  const cx = hw - r;
  const cz = hh - r;

  if (station.kind === 'straight') {
    const t = station.t;
    switch (station.side) {
      case 'N':
        return [-cx + 2 * cx * t, -hh];
      case 'E':
        return [hw, -cz + 2 * cz * t];
      case 'S':
        return [cx - 2 * cx * t, hh];
      case 'W':
        return [-hw, cz - 2 * cz * t];
    }
  }

  const cosA = Math.cos(station.angle);
  const sinA = Math.sin(station.angle);
  switch (station.corner) {
    case 'NE':
      return [cx + r * cosA, -cz + r * sinA];
    case 'SE':
      return [cx + r * cosA, cz + r * sinA];
    case 'SW':
      return [-cx + r * cosA, cz + r * sinA];
    case 'NW':
      return [-cx + r * cosA, -cz + r * sinA];
  }
}

/**
 * Evaluates a point in NE corner local space (origin at [OUTER_CX, 0, -OUTER_CZ])
 * directly on the sculpted wood molding surface for corner angle `alpha` in [0, PI/2]
 * (0 = +X East, PI/2 = -Z North) and molding profile coordinate `s`.
 */
function evalNECornerSurface(
  s: number,
  yOffset: number,
  alpha: number,
): [number, number, number] {
  const f = s / MOLDING_S_REF;
  const r = MOLDING_INNER_R + f * (WALNUT_FRAME_CORNER_RADIUS - MOLDING_INNER_R);
  const xLoc = -(1 - f) * CORNER_CENTER_SHIFT_X + r * Math.cos(alpha);
  const zLoc = (1 - f) * CORNER_CENTER_SHIFT_Z - r * Math.sin(alpha);
  return [xLoc, FRAME_BASE_Y + yOffset, zLoc];
}

/**
 * Builds perimeter stations for one of the 4 mitered solid-hardwood rails,
 * running clockwise (viewed from +Y) from its entry 45-degree miter to its exit
 * 45-degree miter, with concentrated fine stations right next to each miter seam
 * so the joinery patina hairline stays razor crisp.
 */
function buildRailStations(
  entryCorner: CornerId,
  entryStartAngle: number,
  entryEndAngle: number,
  side: RailSide,
  straightSteps: number,
  exitCorner: CornerId,
  exitStartAngle: number,
  exitEndAngle: number,
): PerimeterStation[] {
  const stations: PerimeterStation[] = [];
  const halfArcSteps = 7;
  const miterPinRad = 0.022;

  // Entry half-corner arc (starts at exact 45-deg miter)
  stations.push({ kind: 'corner', corner: entryCorner, angle: entryStartAngle });
  const entryDir = Math.sign(entryEndAngle - entryStartAngle);
  stations.push({
    kind: 'corner',
    corner: entryCorner,
    angle: entryStartAngle + entryDir * miterPinRad,
  });
  for (let k = 1; k < halfArcSteps; k++) {
    const t = k / halfArcSteps;
    const ang = THREE.MathUtils.lerp(
      entryStartAngle + entryDir * miterPinRad,
      entryEndAngle,
      t,
    );
    stations.push({ kind: 'corner', corner: entryCorner, angle: ang });
  }

  // Straight rail (inclusive of start & end tangent junctions)
  for (let k = 0; k <= straightSteps; k++) {
    stations.push({ kind: 'straight', side, t: k / straightSteps });
  }

  // Exit half-corner arc (ends at exact 45-deg miter)
  const exitDir = Math.sign(exitEndAngle - exitStartAngle);
  for (let k = 1; k < halfArcSteps; k++) {
    const t = k / halfArcSteps;
    const ang = THREE.MathUtils.lerp(
      exitStartAngle,
      exitEndAngle - exitDir * miterPinRad,
      t,
    );
    stations.push({ kind: 'corner', corner: exitCorner, angle: ang });
  }
  stations.push({
    kind: 'corner',
    corner: exitCorner,
    angle: exitEndAngle - exitDir * miterPinRad,
  });
  stations.push({ kind: 'corner', corner: exitCorner, angle: exitEndAngle });

  return stations;
}

/**
 * Sweeps the 17th-century multi-step classical ogee & double-cove hardwood molding
 * as 4 miter-joined solid-wood rails meeting at exact 45-degree corner diagonals:
 * - Strictly lengthwise wood grain UVs along all 4 rails (`u` along perimeter arc length,
 *   aligned with the horizontal grain of `antique_wood_diff.jpg`, `v` across molding profile)
 * - Independent board offsets per rail so each 45-deg corner displays authentic mitered joinery
 * - Per-vertex antique crevice grime darkening, raised hand-worn ridge warmth, subtle ±6%
 *   organic spatial wear modulation, corner oxidation, and razor-clean 45-deg miter hairlines
 * - Welded smooth outward normals across the 4 miter seams and dual `uv` + `uv1` attributes
 */
export function createClassicalWoodFrameGeometry(): THREE.BufferGeometry {
  const P = CLASSICAL_MOLDING_PROFILE.length;

  // Precompute cross-section arc distances along profile for distortion-free V mapping
  const profileArcDist = new Float32Array(P);
  const sScale = MOLDING_RAIL_WIDTH / MOLDING_S_REF;
  for (let j = 1; j < P; j++) {
    const ds = (CLASSICAL_MOLDING_PROFILE[j].s - CLASSICAL_MOLDING_PROFILE[j - 1].s) * sScale;
    const dy = CLASSICAL_MOLDING_PROFILE[j].y - CLASSICAL_MOLDING_PROFILE[j - 1].y;
    profileArcDist[j] = profileArcDist[j - 1] + Math.hypot(ds, dy);
  }

  interface RailConfig {
    side: RailSide;
    stations: PerimeterStation[];
    uOffset: number;
    vOffset: number;
    wristWearStrength: number; // warmer hand/cuff burnishing on player-facing South/East/West rails
  }

  const PI = Math.PI;
  const rails: RailConfig[] = [
    {
      side: 'N',
      stations: buildRailStations('NW', -0.75 * PI, -0.5 * PI, 'N', 6, 'NE', -0.5 * PI, -0.25 * PI),
      uOffset: 0.0,
      vOffset: 0.04,
      wristWearStrength: 0.02,
    },
    {
      side: 'E',
      stations: buildRailStations('NE', -0.25 * PI, 0, 'E', 4, 'SE', 0, 0.25 * PI),
      uOffset: 0.37,
      vOffset: 0.31,
      wristWearStrength: 0.045,
    },
    {
      side: 'S',
      stations: buildRailStations('SE', 0.25 * PI, 0.5 * PI, 'S', 6, 'SW', 0.5 * PI, 0.75 * PI),
      uOffset: 0.68,
      vOffset: 0.59,
      wristWearStrength: 0.065,
    },
    {
      side: 'W',
      stations: buildRailStations('SW', 0.75 * PI, PI, 'W', 4, 'NW', -PI, -0.75 * PI),
      uOffset: 0.21,
      vOffset: 0.83,
      wristWearStrength: 0.045,
    },
  ];

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const UV_ALONG_SCALE = 0.34;
  const UV_PROFILE_SCALE = 0.85;

  for (const rail of rails) {
    const N = rail.stations.length;
    const baseVertexIndex = positions.length / 3;

    // Accumulate lengthwise arc distance along the mid-armrest contour (f = 0.5)
    const arcLen = new Float32Array(N);
    let prevMid = evalContourXZ(rail.stations[0], 0.5);
    for (let i = 1; i < N; i++) {
      const curMid = evalContourXZ(rail.stations[i], 0.5);
      arcLen[i] = arcLen[i - 1] + Math.hypot(curMid[0] - prevMid[0], curMid[1] - prevMid[1]);
      prevMid = curMid;
    }
    const totalRailLen = Math.max(1e-5, arcLen[N - 1]);

    for (let i = 0; i < N; i++) {
      const station = rail.stations[i];
      const uRail = arcLen[i] / totalRailLen;
      const uTex = rail.uOffset + arcLen[i] * UV_ALONG_SCALE;

      // Subtle corner oxidation darkening near the 45-degree corner joins
      const distToEnd = Math.min(uRail, 1 - uRail);
      const cornerDarken = 1 - 0.095 * Math.exp(-Math.pow(distToEnd / 0.11, 2));

      // Crisp 45-deg carpentry miter joinery seam hairline right at rail start/end stations
      const isMiterSeam = i === 0 || i === N - 1;
      const miterSeamMult = isMiterSeam ? 0.66 : 1.0;

      // Central wrist-rest wear bell curve along the rail length
      const wristBell = Math.pow(Math.sin(Math.PI * uRail), 1.6);

      for (let j = 0; j < P; j++) {
        const pt = CLASSICAL_MOLDING_PROFILE[j];
        const f = pt.s / MOLDING_S_REF;
        const [wx, wz] = evalContourXZ(station, f);
        const wy = pt.y;

        positions.push(wx, wy, wz);

        const vTex = rail.vOffset + profileArcDist[j] * UV_PROFILE_SCALE;
        uvs.push(uTex, vTex);

        // Organic ±6% deterministic low-frequency wear modulation
        const spatialWear =
          1.0 +
          0.036 * Math.sin(wx * 0.72 + wz * 0.43) +
          0.024 * Math.cos(wx * 1.38 - wz * 1.15);

        // Hand/cuff burnishing concentrated on the broad raised armrest deck (s ∈ [0.14, 0.45])
        const armrestMask =
          pt.s >= 0.14 && pt.s <= 0.45
            ? Math.sin(Math.PI * ((pt.s - 0.14) / 0.31))
            : 0;
        const wristLift = rail.wristWearStrength * wristBell * armrestMask;

        // Convert profile patina cleanly into Three.js linear color space with warm-ridge / cool-crevice shift
        const baseLin =
          Math.pow(Math.max(0.1, pt.patina), 1.55) *
          spatialWear *
          cornerDarken *
          miterSeamMult;
        const warmth = THREE.MathUtils.clamp((pt.patina - 0.56) / 0.52, -1, 1);

        const cr = baseLin * (1.0 + warmth * 0.048) + wristLift * 1.15;
        const cg = baseLin * (1.0 + warmth * 0.01) + wristLift * 0.85;
        const cb = baseLin * (1.0 - warmth * 0.055) + wristLift * 0.42;

        colors.push(
          Math.max(0.06, cr),
          Math.max(0.05, cg),
          Math.max(0.04, cb),
        );
      }
    }

    // Clockwise perimeter tangent T × outward profile tangent P = strictly outward normal!
    for (let i = 0; i < N - 1; i++) {
      for (let j = 0; j < P - 1; j++) {
        const v00 = baseVertexIndex + i * P + j;
        const v10 = baseVertexIndex + (i + 1) * P + j;
        const v11 = baseVertexIndex + (i + 1) * P + (j + 1);
        const v01 = baseVertexIndex + i * P + (j + 1);

        indices.push(v00, v10, v11);
        indices.push(v00, v11, v01);
      }
    }
  }

  // Compute smooth interior-angle-weighted vertex normals welded by 3D position across miter seams
  const vertCount = positions.length / 3;
  const normals = new Float32Array(vertCount * 3);
  const normalAccum = new Map<string, [number, number, number]>();
  const quantKey = (x: number, y: number, z: number): string =>
    `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const bc = new THREE.Vector3();
  const fn = new THREE.Vector3();

  for (let t = 0; t < indices.length; t += 3) {
    const ia = indices[t];
    const ib = indices[t + 1];
    const ic = indices[t + 2];

    va.set(positions[ia * 3], positions[ia * 3 + 1], positions[ia * 3 + 2]);
    vb.set(positions[ib * 3], positions[ib * 3 + 1], positions[ib * 3 + 2]);
    vc.set(positions[ic * 3], positions[ic * 3 + 1], positions[ic * 3 + 2]);

    ab.subVectors(vb, va);
    ac.subVectors(vc, va);
    bc.subVectors(vc, vb);
    fn.crossVectors(ab, ac);
    const fnLen = fn.length();
    if (fnLen < 1e-11) continue;
    fn.divideScalar(fnLen);

    const lenAB = ab.length() || 1e-6;
    const lenAC = ac.length() || 1e-6;
    const lenBC = bc.length() || 1e-6;

    const angA = Math.acos(THREE.MathUtils.clamp(ab.dot(ac) / (lenAB * lenAC), -1, 1));
    const angB = Math.acos(THREE.MathUtils.clamp(-ab.dot(bc) / (lenAB * lenBC), -1, 1));
    const angC = Math.max(1e-5, Math.PI - angA - angB);

    const verts: [THREE.Vector3, number][] = [
      [va, angA],
      [vb, angB],
      [vc, angC],
    ];
    for (const [v, w] of verts) {
      const key = quantKey(v.x, v.y, v.z);
      const acc = normalAccum.get(key);
      if (acc) {
        acc[0] += fn.x * w;
        acc[1] += fn.y * w;
        acc[2] += fn.z * w;
      } else {
        normalAccum.set(key, [fn.x * w, fn.y * w, fn.z * w]);
      }
    }
  }

  for (let i = 0; i < vertCount; i++) {
    const key = quantKey(
      positions[i * 3],
      positions[i * 3 + 1],
      positions[i * 3 + 2],
    );
    const acc = normalAccum.get(key);
    if (acc) {
      const len = Math.hypot(acc[0], acc[1], acc[2]);
      if (len > 1e-6) {
        normals[i * 3] = acc[0] / len;
        normals[i * 3 + 1] = acc[1] / len;
        normals[i * 3 + 2] = acc[2] / len;
        continue;
      }
    }
    normals[i * 3] = 0;
    normals[i * 3 + 1] = 1;
    normals[i * 3 + 2] = 0;
  }

  const uvArray = new Float32Array(uvs);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(uvArray.slice(), 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  return geo;
}

// ============================================================================
// 3. Conformal Forged Antique-Bronze Corner Brackets, Rivets & Mid-Rail Bosses
// ============================================================================

/**
 * Samples the exact classical molding surface height & profile outward normal along
 * the outer corner clasp zone (`s ∈ [0.27, 0.665]`) with sculpted proud beading lips
 * (`ridge`) that catch crisp metallic specular glints along the solid forged brass clasp.
 */
const BRACKET_PROFILE_CURVE: readonly { s: number; y: number; ridge: number }[] = [
  { s: 0.27, y: 0.0715, ridge: 0.42 }, // chamfered inner lip hugging rail crown
  { s: 0.295, y: 0.0718, ridge: 1.38 }, // proud raised inner forged brass beading rim
  { s: 0.33, y: 0.072, ridge: 1.0 }, // flat chased upper deck
  { s: 0.375, y: 0.0702, ridge: 1.02 }, // rivet seat crest
  { s: 0.42, y: 0.068, ridge: 0.98 }, // outer deck shoulder
  { s: 0.456, y: 0.058, ridge: 0.9 }, // outer channel entry
  { s: 0.476, y: 0.046, ridge: 0.86 },
  { s: 0.49, y: 0.044, ridge: 0.85 }, // hugs down into outer carved shadow channel
  { s: 0.506, y: 0.046, ridge: 0.88 },
  { s: 0.545, y: 0.054, ridge: 1.34 }, // proud burnished outer astragal crest ridge
  { s: 0.568, y: 0.05, ridge: 1.12 }, // outer astragal bead roll
  { s: 0.61, y: 0.031, ridge: 1.0 }, // curved bullnose wrap
  { s: 0.64, y: 0.01, ridge: 0.96 },
  { s: 0.655, y: -0.014, ridge: 0.96 }, // outer ogee belly wrap
  { s: 0.665, y: -0.05, ridge: 0.95 }, // outer vertical cheek clasp
  { s: 0.665, y: -0.09, ridge: 0.45 }, // beveled lower forged cheek hem
];

/**
 * Builds a single seamless, hand-forged conformal solid-brass corner escutcheon
 * clasp with crisp stepped beading ridges, tapered scalloped lug ends, and exact (u, v)
 * UV mapping aligned to `getForgedAntiqueBrassMaps()`.
 * Oriented in canonical NE (+X, -Z) corner local space around `(OUTER_CX, 0, -OUTER_CZ)`.
 */
export function createAntiqueCornerBracketGeo(): THREE.BufferGeometry {
  const alphaMax = THREE.MathUtils.degToRad(74);
  const alphaMin = THREE.MathUtils.degToRad(16);
  const alphaSteps = 32;
  const M = BRACKET_PROFILE_CURVE.length;

  const thicknessOut = 0.0086; // proud solid forged-brass relief above carved wood
  const embedIn = -0.0085; // embedded solidly inside wood surface so zero air gap from any angle

  // Compute 2D profile outward unit normals in (s_world, y) space
  const sWorldScale = MOLDING_RAIL_WIDTH / MOLDING_S_REF;
  const profNormS = new Float32Array(M);
  const profNormY = new Float32Array(M);
  for (let j = 0; j < M; j++) {
    const jPrev = Math.max(0, j - 1);
    const jNext = Math.min(M - 1, j + 1);
    const ds = (BRACKET_PROFILE_CURVE[jNext].s - BRACKET_PROFILE_CURVE[jPrev].s) * sWorldScale;
    const dy = BRACKET_PROFILE_CURVE[jNext].y - BRACKET_PROFILE_CURVE[jPrev].y;
    const nx = -dy;
    const ny = ds;
    const len = Math.hypot(nx, ny) || 1;
    profNormS[j] = nx / len;
    profNormY[j] = ny / len;
  }

  // Generate outer shell, embedded inner shell, and exact (u, v) grids (iterating alphaMax -> alphaMin = CW)
  const outerPts: [number, number, number][][] = [];
  const innerPts: [number, number, number][][] = [];
  const gridUvs: [number, number][][] = [];

  for (let i = 0; i <= alphaSteps; i++) {
    const u = i / alphaSteps;
    const alpha = THREE.MathUtils.lerp(alphaMax, alphaMin, u);
    const cosA = Math.cos(alpha);
    const sinA = Math.sin(alpha);

    // Crisp chamfered lug ends + subtle ornamental crown flare at the 45-degree corner apex
    const endDist = Math.min(u, 1 - u);
    const endBevel = THREE.MathUtils.smoothstep(endDist, 0.0, 0.055);
    const apexFlare = Math.sin(u * Math.PI); // 0 at ends, 1 at 45-degree corner center
    const localOut = thicknessOut * (0.28 + 0.72 * endBevel);

    const rowOut: [number, number, number][] = [];
    const rowIn: [number, number, number][] = [];
    const rowUv: [number, number][] = [];

    for (let j = 0; j < M; j++) {
      const pt = BRACKET_PROFILE_CURVE[j];
      const v = j / (M - 1);
      // Gracefully pull the inner rim slightly inward at the 45-degree apex for an heirloom scalloped L-silhouette
      const innerTaperWeight = Math.max(0, 1 - v * 3.2);
      const effectiveS = pt.s - innerTaperWeight * apexFlare * 0.042;
      const [bx, by, bz] = evalNECornerSurface(effectiveS, pt.y, alpha);

      const offOut = localOut * pt.ridge;

      const ns = profNormS[j];
      const ny = profNormY[j];
      const nxWorld = ns * cosA;
      const nzWorld = -ns * sinA;

      rowOut.push([
        bx + nxWorld * offOut,
        by + ny * offOut,
        bz + nzWorld * offOut,
      ]);
      rowIn.push([
        bx + nxWorld * embedIn,
        by + ny * embedIn,
        bz + nzWorld * embedIn,
      ]);
      rowUv.push([u, v]);
    }
    outerPts.push(rowOut);
    innerPts.push(rowIn);
    gridUvs.push(rowUv);
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  // Smooth vertex normals for the curved forged outer shell (separate from crisp rim bevel walls)
  const smoothOuterNormals: [number, number, number][][] = Array.from(
    { length: alphaSteps + 1 },
    () => Array.from({ length: M }, () => [0, 0, 0] as [number, number, number]),
  );

  const addAccumNormal = (
    i0: number,
    j0: number,
    i1: number,
    j1: number,
    i2: number,
    j2: number,
  ) => {
    const a = outerPts[i0][j0];
    const b = outerPts[i1][j1];
    const c = outerPts[i2][j2];
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acy = c[1] - a[1];
    const acz = c[2] - a[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    for (const [ii, jj] of [
      [i0, j0],
      [i1, j1],
      [i2, j2],
    ]) {
      smoothOuterNormals[ii][jj][0] += nx;
      smoothOuterNormals[ii][jj][1] += ny;
      smoothOuterNormals[ii][jj][2] += nz;
    }
  };

  for (let i = 0; i < alphaSteps; i++) {
    for (let j = 0; j < M - 1; j++) {
      addAccumNormal(i, j, i + 1, j, i + 1, j + 1);
      addAccumNormal(i, j, i + 1, j + 1, i, j + 1);
    }
  }
  for (let i = 0; i <= alphaSteps; i++) {
    for (let j = 0; j < M; j++) {
      const n = smoothOuterNormals[i][j];
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      n[0] /= len;
      n[1] /= len;
      n[2] /= len;
    }
  }

  const pushSmoothTri = (
    a: [number, number, number],
    na: [number, number, number],
    ua: [number, number],
    b: [number, number, number],
    nb: [number, number, number],
    ub: [number, number],
    c: [number, number, number],
    nc: [number, number, number],
    uc: [number, number],
  ) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normals.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  };

  const pushFlatTri = (
    a: [number, number, number],
    ua: [number, number],
    b: [number, number, number],
    ub: [number, number],
    c: [number, number, number],
    uc: [number, number],
  ) => {
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acy = c[1] - a[1];
    const acz = c[2] - a[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const ux = nx / len;
    const uy = ny / len;
    const uz = nz / len;
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normals.push(ux, uy, uz, ux, uy, uz, ux, uy, uz);
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  };

  // Push crisp beveled side/end wall quad with winding verified against desired outward direction
  const pushDirectedQuad = (
    a: [number, number, number],
    ua: [number, number],
    b: [number, number, number],
    ub: [number, number],
    c: [number, number, number],
    uc: [number, number],
    d: [number, number, number],
    ud: [number, number],
    refDir: [number, number, number],
  ) => {
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acy = c[1] - a[1];
    const acz = c[2] - a[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const dot = nx * refDir[0] + ny * refDir[1] + nz * refDir[2];
    if (dot >= 0) {
      pushFlatTri(a, ua, b, ub, c, uc);
      pushFlatTri(a, ua, c, uc, d, ud);
    } else {
      pushFlatTri(a, ua, c, uc, b, ub);
      pushFlatTri(a, ua, d, ud, c, uc);
    }
  };

  // 1. Main sculpted outer surface with silky welded curved normals & aligned forged-brass UVs
  for (let i = 0; i < alphaSteps; i++) {
    for (let j = 0; j < M - 1; j++) {
      pushSmoothTri(
        outerPts[i][j],
        smoothOuterNormals[i][j],
        gridUvs[i][j],
        outerPts[i + 1][j],
        smoothOuterNormals[i + 1][j],
        gridUvs[i + 1][j],
        outerPts[i + 1][j + 1],
        smoothOuterNormals[i + 1][j + 1],
        gridUvs[i + 1][j + 1],
      );
      pushSmoothTri(
        outerPts[i][j],
        smoothOuterNormals[i][j],
        gridUvs[i][j],
        outerPts[i + 1][j + 1],
        smoothOuterNormals[i + 1][j + 1],
        gridUvs[i + 1][j + 1],
        outerPts[i][j + 1],
        smoothOuterNormals[i][j + 1],
        gridUvs[i][j + 1],
      );
    }
  }

  // 2. Inner deck rim bevel wall (j = 0, facing inward toward table center)
  for (let i = 0; i < alphaSteps; i++) {
    const alpha = THREE.MathUtils.lerp(alphaMax, alphaMin, (i + 0.5) / alphaSteps);
    pushDirectedQuad(
      outerPts[i][0],
      gridUvs[i][0],
      outerPts[i + 1][0],
      gridUvs[i + 1][0],
      innerPts[i + 1][0],
      gridUvs[i + 1][0],
      innerPts[i][0],
      gridUvs[i][0],
      [-Math.cos(alpha), 0.15, Math.sin(alpha)],
    );
  }

  // 3. Lower cheek hem wall (j = M - 1, facing downward -Y)
  for (let i = 0; i < alphaSteps; i++) {
    pushDirectedQuad(
      outerPts[i][M - 1],
      gridUvs[i][M - 1],
      outerPts[i + 1][M - 1],
      gridUvs[i + 1][M - 1],
      innerPts[i + 1][M - 1],
      gridUvs[i + 1][M - 1],
      innerPts[i][M - 1],
      gridUvs[i][M - 1],
      [0, -1, 0],
    );
  }

  // 4. Start lug cap (i = 0, at alphaMax, facing toward North/West tangent)
  {
    const tx = -Math.sin(alphaMax);
    const tz = -Math.cos(alphaMax);
    for (let j = 0; j < M - 1; j++) {
      pushDirectedQuad(
        outerPts[0][j],
        gridUvs[0][j],
        outerPts[0][j + 1],
        gridUvs[0][j + 1],
        innerPts[0][j + 1],
        gridUvs[0][j + 1],
        innerPts[0][j],
        gridUvs[0][j],
        [tx, 0, tz],
      );
    }
  }

  // 5. End lug cap (i = alphaSteps, at alphaMin, facing toward East/South tangent)
  {
    const tx = Math.sin(alphaMin);
    const tz = Math.cos(alphaMin);
    for (let j = 0; j < M - 1; j++) {
      pushDirectedQuad(
        outerPts[alphaSteps][j],
        gridUvs[alphaSteps][j],
        outerPts[alphaSteps][j + 1],
        gridUvs[alphaSteps][j + 1],
        innerPts[alphaSteps][j + 1],
        gridUvs[alphaSteps][j + 1],
        innerPts[alphaSteps][j],
        gridUvs[alphaSteps][j],
        [tx, 0, tz],
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Merges 3 precision turned-brass collar-washers + high-polish domed studs seated cleanly
 * atop the upper deck of each conformal solid-brass corner clasp (22 deg, 45 deg, 68 deg).
 */
export function createAntiqueCornerRivetsGeo(): THREE.BufferGeometry {
  const washerProto = new THREE.CylinderGeometry(0.021, 0.025, 0.0045, 18);
  const domeProto = new THREE.SphereGeometry(0.0155, 18, 12);

  const rivetAngles = [22, 45, 68].map((deg) => THREE.MathUtils.degToRad(deg));
  const rivetS = 0.375;
  const rivetWoodY = 0.0702; // exact scaled rail height at s = 0.375
  const bracketLift = 0.0086; // seated tightly onto the forged brass strap deck

  const positions: number[] = [];
  const normals: number[] = [];

  const appendGeo = (
    proto: THREE.BufferGeometry,
    ox: number,
    oy: number,
    oz: number,
    yScale: number,
  ) => {
    const sp = proto.attributes.position;
    const sn = proto.attributes.normal;
    const si = proto.index;
    const pushV = (vi: number) => {
      positions.push(sp.getX(vi) + ox, sp.getY(vi) * yScale + oy, sp.getZ(vi) + oz);
      const nx = sn.getX(vi);
      const ny = sn.getY(vi) / yScale;
      const nz = sn.getZ(vi);
      const len = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / len, ny / len, nz / len);
    };
    if (si) {
      for (let k = 0; k < si.count; k++) pushV(si.getX(k));
    } else {
      for (let k = 0; k < sp.count; k++) pushV(k);
    }
  };

  for (const ang of rivetAngles) {
    const [ox, oy, oz] = evalNECornerSurface(rivetS, rivetWoodY + bracketLift, ang);
    appendGeo(washerProto, ox, oy + 0.0018, oz, 1.0);
    appendGeo(domeProto, ox, oy + 0.0042, oz, 0.58);
  }

  washerProto.dispose();
  domeProto.dispose();
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Sculpted 17th-century cast-brass Renaissance cartouche / lozenge escutcheon boss plate
 * with raised central oval cabochon and 2 flanking dome pins, sized sleekly for the
 * slimmed outer carved decorative ogee shadow channel at the midpoint of each of the 4 rails.
 */
export function createMidRailBossGeo(): THREE.BufferGeometry {
  const halfLen = 0.165;
  const maxHalfW = 0.0175;
  const samples = 36;

  // Pointed classical Renaissance diamond-oval cartouche outline in 2D XY (maps to XZ)
  const shape = new THREE.Shape();
  for (let i = 0; i <= samples; i++) {
    const theta = (i / samples) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const px = Math.sign(cosT) * Math.pow(Math.abs(cosT), 0.86) * halfLen;
    const py =
      Math.sign(sinT) *
      Math.pow(Math.abs(sinT), 1.16) *
      maxHalfW *
      (0.76 + 0.24 * Math.cos(cosT * Math.PI));
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();

  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth: 0.013,
    bevelEnabled: true,
    bevelSize: 0.0036,
    bevelThickness: 0.0036,
    bevelSegments: 3,
    curveSegments: 16,
  });
  extruded.translate(0, 0, -0.0065);
  extruded.rotateX(-Math.PI / 2);
  extruded.translate(0, 0.0032, 0);

  const plateGeo = finalizeFlatExtrudedGeometry(extruded, halfLen * 2, maxHalfW * 2, 1.0, true, false);

  // Merge central raised oval cabochon boss + 2 flanking tiny dome pin studs (with clean UVs)
  const platePos = plateGeo.getAttribute('position');
  const plateNorm = plateGeo.getAttribute('normal');
  const plateUv = plateGeo.getAttribute('uv');
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  for (let i = 0; i < platePos.count; i++) {
    positions.push(platePos.getX(i), platePos.getY(i), platePos.getZ(i));
    normals.push(plateNorm.getX(i), plateNorm.getY(i), plateNorm.getZ(i));
    uvs.push(plateUv.getX(i), plateUv.getY(i));
  }
  plateGeo.dispose();

  const appendDome = (
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
  ) => {
    const sGeo = new THREE.SphereGeometry(1, 14, 9);
    const sp = sGeo.attributes.position;
    const si = sGeo.index;
    const pushV = (vi: number) => {
      const px = sp.getX(vi);
      const py = sp.getY(vi);
      const pz = sp.getZ(vi);
      const wx = px * rx + cx;
      const wz = pz * rz + cz;
      positions.push(wx, py * ry + cy, wz);
      const nx = px / rx;
      const ny = py / ry;
      const nz = pz / rz;
      const len = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / len, ny / len, nz / len);
      uvs.push(
        THREE.MathUtils.clamp(wx / (halfLen * 2) + 0.5, 0.05, 0.95),
        THREE.MathUtils.clamp(0.5 - wz / (maxHalfW * 2), 0.12, 0.88),
      );
    };
    if (si) {
      for (let k = 0; k < si.count; k++) pushV(si.getX(k));
    } else {
      for (let k = 0; k < sp.count; k++) pushV(k);
    }
    sGeo.dispose();
  };

  appendDome(0, 0.0125, 0, 0.034, 0.007, 0.012);
  appendDome(-0.102, 0.0125, 0, 0.0085, 0.0048, 0.0085);
  appendDome(0.102, 0.0125, 0, 0.0085, 0.0048, 0.0085);

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// 4. Rounded Bezel, Apron, Carpet & Partition Rail Extrusion Helpers
// ============================================================================

function createRoundedRectShape(
  width: number,
  height: number,
  cornerRadius: number,
): THREE.Shape {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(cornerRadius, hw * 0.999, hh * 0.999);
  const shape = new THREE.Shape();

  shape.moveTo(-hw + r, -hh);
  if (hw - r > 1e-5) shape.lineTo(hw - r, -hh);
  shape.absarc(hw - r, -hh + r, r, -Math.PI * 0.5, 0, false);
  if (hh - r > 1e-5) shape.lineTo(hw, hh - r);
  shape.absarc(hw - r, hh - r, r, 0, Math.PI * 0.5, false);
  if (hw - r > 1e-5) shape.lineTo(-hw + r, hh);
  shape.absarc(-hw + r, hh - r, r, Math.PI * 0.5, Math.PI, false);
  if (hh - r > 1e-5) shape.lineTo(-hw, -hh + r);
  shape.absarc(-hw + r, -hh + r, r, Math.PI, Math.PI * 1.5, false);
  shape.closePath();

  return shape;
}

function createRoundedRectHolePath(
  width: number,
  height: number,
  cornerRadius: number,
): THREE.Path {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(cornerRadius, hw * 0.999, hh * 0.999);
  const path = new THREE.Path();

  // Strictly clockwise hole path for clean ExtrudeGeometry ring triangulation
  path.moveTo(-hw + r, -hh);
  path.absarc(-hw + r, -hh + r, r, Math.PI * 1.5, Math.PI, true);
  if (hh - r > 1e-5) path.lineTo(-hw, hh - r);
  path.absarc(-hw + r, hh - r, r, Math.PI, Math.PI * 0.5, true);
  if (hw - r > 1e-5) path.lineTo(hw - r, hh);
  path.absarc(hw - r, hh - r, r, Math.PI * 0.5, 0, true);
  if (hh - r > 1e-5) path.lineTo(hw, -hh + r);
  path.absarc(hw - r, -hh + r, r, 0, -Math.PI * 0.5, true);
  path.closePath();

  return path;
}

/**
 * Computes interior-angle-weighted smooth vertex normals and stretch-free box/planar
 * `uv` + `uv1` attributes on an already-oriented ExtrudeGeometry (lying flat on XZ).
 * Disposes the source extrusion.
 */
function finalizeFlatExtrudedGeometry(
  extruded: THREE.ExtrudeGeometry,
  width: number,
  height: number,
  uvScale: number | [number, number],
  normalizedUv: boolean,
  rotateUv90: boolean,
): THREE.BufferGeometry {
  const src = extruded.index ? extruded.toNonIndexed() : extruded;
  const posAttr = src.getAttribute('position');
  const vertCount = posAttr.count;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  const [su, sv] = Array.isArray(uvScale) ? uvScale : [uvScale, uvScale];

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const bc = new THREE.Vector3();
  const fn = new THREE.Vector3();

  const normalAccum = new Map<string, [number, number, number]>();
  const quantKey = (x: number, y: number, z: number): string =>
    `${Math.round(x * 16000)},${Math.round(y * 16000)},${Math.round(z * 16000)}`;

  const faceNormals = new Float32Array(vertCount * 3);

  for (let i = 0; i < vertCount; i += 3) {
    va.fromBufferAttribute(posAttr, i);
    vb.fromBufferAttribute(posAttr, i + 1);
    vc.fromBufferAttribute(posAttr, i + 2);

    positions[i * 3] = va.x;
    positions[i * 3 + 1] = va.y;
    positions[i * 3 + 2] = va.z;
    positions[(i + 1) * 3] = vb.x;
    positions[(i + 1) * 3 + 1] = vb.y;
    positions[(i + 1) * 3 + 2] = vb.z;
    positions[(i + 2) * 3] = vc.x;
    positions[(i + 2) * 3 + 1] = vc.y;
    positions[(i + 2) * 3 + 2] = vc.z;

    ab.subVectors(vb, va);
    ac.subVectors(vc, va);
    bc.subVectors(vc, vb);
    fn.crossVectors(ab, ac);
    const fnLen = fn.length();
    if (fnLen > 1e-10) {
      fn.divideScalar(fnLen);
    } else {
      fn.set(0, 1, 0);
    }

    const lenAB = ab.length() || 1e-6;
    const lenAC = ac.length() || 1e-6;
    const lenBC = bc.length() || 1e-6;

    const angA = Math.acos(THREE.MathUtils.clamp(ab.dot(ac) / (lenAB * lenAC), -1, 1));
    const angB = Math.acos(THREE.MathUtils.clamp(-ab.dot(bc) / (lenAB * lenBC), -1, 1));
    const angC = Math.max(1e-5, Math.PI - angA - angB);
    const triVerts = [
      { v: va, w: angA },
      { v: vb, w: angB },
      { v: vc, w: angC },
    ];

    const absX = Math.abs(fn.x);
    const absY = Math.abs(fn.y);
    const absZ = Math.abs(fn.z);

    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      const { v, w } = triVerts[k];

      faceNormals[vi * 3] = fn.x;
      faceNormals[vi * 3 + 1] = fn.y;
      faceNormals[vi * 3 + 2] = fn.z;

      const key = quantKey(v.x, v.y, v.z);
      const acc = normalAccum.get(key);
      if (acc) {
        acc[0] += fn.x * w;
        acc[1] += fn.y * w;
        acc[2] += fn.z * w;
      } else {
        normalAccum.set(key, [fn.x * w, fn.y * w, fn.z * w]);
      }

      if (normalizedUv) {
        uvs[vi * 2] = THREE.MathUtils.clamp(v.x / width + 0.5, 0, 1);
        uvs[vi * 2 + 1] = THREE.MathUtils.clamp(0.5 - v.z / height, 0, 1);
      } else {
        let rawU: number;
        let rawV: number;
        if (absY >= 0.35) {
          rawU = rotateUv90 ? v.z * su + 0.5 : v.x * su + 0.5;
          rawV = rotateUv90 ? v.x * sv + 0.5 : v.z * sv + 0.5;
        } else if (absZ >= absX) {
          rawU = v.x * su + 0.5;
          rawV = v.y * sv + 0.5;
        } else {
          rawU = v.z * su + 0.5;
          rawV = v.y * sv + 0.5;
        }
        uvs[vi * 2] = rawU;
        uvs[vi * 2 + 1] = rawV;
      }
    }
  }

  for (let i = 0; i < vertCount; i++) {
    const key = quantKey(
      positions[i * 3],
      positions[i * 3 + 1],
      positions[i * 3 + 2],
    );
    const acc = normalAccum.get(key);
    if (acc) {
      const len = Math.hypot(acc[0], acc[1], acc[2]);
      if (len > 1e-6) {
        normals[i * 3] = acc[0] / len;
        normals[i * 3 + 1] = acc[1] / len;
        normals[i * 3 + 2] = acc[2] / len;
        continue;
      }
    }
    normals[i * 3] = faceNormals[i * 3];
    normals[i * 3 + 1] = faceNormals[i * 3 + 1];
    normals[i * 3 + 2] = faceNormals[i * 3 + 2];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(uvs.slice(), 2));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  if (src !== extruded) src.dispose();
  extruded.dispose();

  return geo;
}

/**
 * Hollow rounded-rectangle perimeter molding ring (used for the hand-aged antique
 * brass inner bezel framing the recessed emerald wool playfield).
 */
export function createRoundedPerimeterRingGeometry(
  centerWidth: number,
  centerHeight: number,
  centerRadius: number,
  stripWidth: number,
  thickness: number,
  bevelSize: number,
  bevelThickness: number,
  bevelSegments = 3,
  curveSegments = 22,
): THREE.BufferGeometry {
  const safeBevelSize = Math.min(bevelSize, stripWidth * 0.34);
  const safeBevelThick = Math.min(bevelThickness, thickness * 0.42);
  const halfStrip = Math.max(0.002, stripWidth * 0.5 - safeBevelSize);
  const coreDepth = Math.max(0.001, thickness - safeBevelThick * 2);

  const outerShape = createRoundedRectShape(
    centerWidth + halfStrip * 2,
    centerHeight + halfStrip * 2,
    centerRadius + halfStrip,
  );
  const innerHole = createRoundedRectHolePath(
    centerWidth - halfStrip * 2,
    centerHeight - halfStrip * 2,
    Math.max(0.01, centerRadius - halfStrip),
  );
  outerShape.holes.push(innerHole);

  const extruded = new THREE.ExtrudeGeometry(outerShape, {
    depth: coreDepth,
    bevelEnabled: safeBevelSize > 0 && safeBevelThick > 0,
    bevelSize: safeBevelSize,
    bevelThickness: safeBevelThick,
    bevelSegments,
    curveSegments,
  });

  extruded.translate(0, 0, -coreDepth * 0.5);
  extruded.rotateX(-Math.PI / 2);

  return finalizeFlatExtrudedGeometry(
    extruded,
    centerWidth + stripWidth,
    centerHeight + stripWidth,
    0.45,
    false,
    false,
  );
}

export interface RoundedTableSlabOptions {
  curveSegments?: number;
  normalizedUv?: boolean;
  rotateUv90?: boolean;
}

/**
 * Extrudes a smooth rounded-rectangle THREE.Shape with true circular corners and silky
 * multi-segment bullnose chamfers, oriented flat on XZ (thickness along Y), with
 * interior-angle-weighted smooth vertex normals and stretch-free planar/box UV mapping.
 */
export function createRoundedTableSlabGeometry(
  width: number,
  height: number,
  thickness: number,
  cornerRadius: number,
  bevelSize: number,
  bevelThickness: number,
  bevelSegments: number,
  uvScale: number | [number, number] = 0.26,
  options?: RoundedTableSlabOptions,
): THREE.BufferGeometry {
  const curveSegments = options?.curveSegments ?? 18;
  const normalizedUv = options?.normalizedUv ?? false;
  const rotateUv90 = options?.rotateUv90 ?? false;

  const safeBevelSize = Math.min(
    bevelSize,
    cornerRadius * 0.92,
    width * 0.42,
    height * 0.42,
  );
  const safeBevelThick = Math.min(bevelThickness, thickness * 0.46);
  const innerW = Math.max(0.004, width - safeBevelSize * 2);
  const innerH = Math.max(0.004, height - safeBevelSize * 2);
  const innerR = Math.max(0.002, cornerRadius - safeBevelSize);
  const coreDepth = Math.max(0.002, thickness - safeBevelThick * 2);

  const shape = createRoundedRectShape(innerW, innerH, innerR);
  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth: coreDepth,
    bevelEnabled: safeBevelSize > 0 && safeBevelThick > 0,
    bevelSize: safeBevelSize,
    bevelThickness: safeBevelThick,
    bevelSegments,
    curveSegments,
  });

  extruded.translate(0, 0, -coreDepth * 0.5);
  extruded.rotateX(-Math.PI / 2);

  return finalizeFlatExtrudedGeometry(
    extruded,
    width,
    height,
    uvScale,
    normalizedUv,
    rotateUv90,
  );
}

/** Flat rounded-rectangle geometry on XZ with exact [0, 1] planar UVs for the carpet trim overlay */
function createRoundedFlatOverlayGeometry(
  width: number,
  height: number,
  cornerRadius: number,
  curveSegments = 18,
): THREE.BufferGeometry {
  const shape = createRoundedRectShape(width, height, cornerRadius);
  const geo = new THREE.ShapeGeometry(shape, curveSegments);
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
  return geo;
}

/**
 * Sleek flush inlaid antique hardwood partition rail separating the Card Gallery from
 * the Token Bank alcove (width = 0.072, length = 6.72, height = 0.020, gently domed top).
 * `rotateUv90: true` aligns U along Z so the scanned wood grain flows lengthwise along the rail.
 */
export function createPartitionRailGeometry(): THREE.BufferGeometry {
  return createRoundedTableSlabGeometry(
    0.072,
    6.72,
    0.02,
    0.036,
    0.015,
    0.008,
    4,
    0.4,
    { curveSegments: 14, rotateUv90: true },
  );
}

/** Fine brushed antique-brass center spline inlaid along the crest of the partition rail */
export function createPartitionBrassInlayGeometry(): THREE.BufferGeometry {
  return createRoundedTableSlabGeometry(
    0.016,
    6.56,
    0.0045,
    0.008,
    0.002,
    0.0018,
    2,
    0.5,
    { curveSegments: 10, rotateUv90: true },
  );
}

/** Sculpted turned antique-brass finial end-cap seated at both ends of the partition rail */
export function createPartitionFinialGeometry(): THREE.LatheGeometry {
  // Strictly CCW in (r, y) so all bevel & cabochon normals point outward/upward
  const pts = [
    new THREE.Vector2(0.001, -0.002),
    new THREE.Vector2(0.056, -0.002),
    new THREE.Vector2(0.056, 0.006),
    new THREE.Vector2(0.051, 0.012),
    new THREE.Vector2(0.044, 0.014),
    new THREE.Vector2(0.042, 0.019),
    new THREE.Vector2(0.036, 0.024),
    new THREE.Vector2(0.024, 0.0285),
    new THREE.Vector2(0.011, 0.031),
    new THREE.Vector2(0.0005, 0.0318),
  ];
  const geo = new THREE.LatheGeometry(pts, 32);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// Shared Static Heirloom Table Geometries (constructed once at module load)
// ============================================================================

/** Swept 17th-Century Classical Stepped Ogee & Double-Cove Antique Hardwood Frame */
export const sharedClassicalWoodFrameGeo = createClassicalWoodFrameGeometry();

/** Conformal Hand-Forged Antique-Bronze Corner Escutcheon Clasp & 3 Burnished Dome Rivets */
export const sharedCornerBracketGeo = createAntiqueCornerBracketGeo();
export const sharedCornerRivetsGeo = createAntiqueCornerRivetsGeo();

/** Sculpted Cast-Bronze Renaissance Mid-Rail Escutcheon Boss Plate (seated in outer groove) */
export const sharedMidRailBossGeo = createMidRailBossGeo();

/**
 * Merges multiple transformed BufferGeometries into a single draw-call geometry
 * (supports position + normal + optional uv, indexed or non-indexed).
 */
function mergeTransformedGeometries(
  parts: readonly {
    geo: THREE.BufferGeometry;
    pos: [number, number, number];
    rotY?: number;
  }[],
  includeUv: boolean,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  const nMat = new THREE.Matrix3();

  for (const part of parts) {
    mat.makeRotationY(part.rotY ?? 0);
    mat.setPosition(part.pos[0], part.pos[1], part.pos[2]);
    nMat.getNormalMatrix(mat);

    const pAttr = part.geo.getAttribute('position');
    const nAttr = part.geo.getAttribute('normal');
    const uvAttr = includeUv ? part.geo.getAttribute('uv') : null;
    const idx = part.geo.index;

    const pushVert = (vi: number) => {
      v.fromBufferAttribute(pAttr, vi).applyMatrix4(mat);
      positions.push(v.x, v.y, v.z);
      if (nAttr) {
        n.fromBufferAttribute(nAttr, vi).applyMatrix3(nMat).normalize();
        normals.push(n.x, n.y, n.z);
      } else {
        normals.push(0, 1, 0);
      }
      if (includeUv) {
        if (uvAttr) uvs.push(uvAttr.getX(vi), uvAttr.getY(vi));
        else uvs.push(0.5, 0.5);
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
  if (includeUv) {
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

const CORNER_WORLD_TRANSFORMS: readonly { pos: [number, number, number]; rotY: number }[] = [
  { pos: [TABLE_CENTER_X + WALNUT_CORNER_OFFSET_X, 0, TABLE_CENTER_Z - WALNUT_CORNER_OFFSET_Z], rotY: 0 },
  { pos: [TABLE_CENTER_X - WALNUT_CORNER_OFFSET_X, 0, TABLE_CENTER_Z - WALNUT_CORNER_OFFSET_Z], rotY: Math.PI / 2 },
  { pos: [TABLE_CENTER_X - WALNUT_CORNER_OFFSET_X, 0, TABLE_CENTER_Z + WALNUT_CORNER_OFFSET_Z], rotY: Math.PI },
  { pos: [TABLE_CENTER_X + WALNUT_CORNER_OFFSET_X, 0, TABLE_CENTER_Z + WALNUT_CORNER_OFFSET_Z], rotY: -Math.PI / 2 },
];

const MID_RAIL_WORLD_TRANSFORMS: readonly { pos: [number, number, number]; rotY: number }[] = [
  { pos: [TABLE_CENTER_X, MID_RAIL_BOSS_Y, TABLE_CENTER_Z - MID_RAIL_BOSS_OFFSET_Z], rotY: 0 },
  { pos: [TABLE_CENTER_X, MID_RAIL_BOSS_Y, TABLE_CENTER_Z + MID_RAIL_BOSS_OFFSET_Z], rotY: Math.PI },
  { pos: [TABLE_CENTER_X + MID_RAIL_BOSS_OFFSET_X, MID_RAIL_BOSS_Y, TABLE_CENTER_Z], rotY: -Math.PI / 2 },
  { pos: [TABLE_CENTER_X - MID_RAIL_BOSS_OFFSET_X, MID_RAIL_BOSS_Y, TABLE_CENTER_Z], rotY: Math.PI / 2 },
];

/** Single draw-call merged geometry combining all 4 forged-brass corner clasps + all 4 mid-rail bosses */
export const sharedMergedForgedBrassGeo = mergeTransformedGeometries(
  [
    ...CORNER_WORLD_TRANSFORMS.map((t) => ({ geo: sharedCornerBracketGeo, pos: t.pos, rotY: t.rotY })),
    ...MID_RAIL_WORLD_TRANSFORMS.map((t) => ({ geo: sharedMidRailBossGeo, pos: t.pos, rotY: t.rotY })),
  ],
  true,
);

/** Single draw-call merged geometry combining all 4 turned-brass corner rivet assemblies */
export const sharedMergedCornerRivetsGeo = mergeTransformedGeometries(
  CORNER_WORLD_TRANSFORMS.map((t) => ({ geo: sharedCornerRivetsGeo, pos: t.pos, rotY: t.rotY })),
  false,
);

/** Lower Recessed Antique Wood Apron / Table Skirt seated snugly beneath cornice overhang */
export const sharedWalnutApronGeo = createRoundedTableSlabGeometry(
  WALNUT_APRON_WIDTH,
  WALNUT_APRON_HEIGHT,
  0.26,
  WALNUT_APRON_CORNER_RADIUS,
  0.032,
  0.022,
  2,
  0.34,
  { curveSegments: 12 },
);

/**
 * Hollow Hand-Aged Patinated Antique-Brass Inner Bezel Ring framing the emerald wool carpet:
 * inner edge tucked 0.016 cleanly over carpet margin (5.164 x 3.734), outer edge tucked 0.016
 * inside the raised hardwood retaining lip (5.232 x 3.802) for zero air gap from any angle.
 */
export const sharedBrassBezelGeo = createRoundedPerimeterRingGeometry(
  CARPET_WIDTH + 0.036,
  CARPET_HEIGHT + 0.036,
  CARPET_CORNER_RADIUS + 0.018,
  0.068,
  0.034,
  0.008,
  0.006,
  2,
  14,
);

/** Rounded Emerald Wool Carpet Playfield with exact [0, 1] UVs matching getCarpetMaterialMaps(10, 7) */
export const sharedRoundedCarpetGeo = createRoundedTableSlabGeometry(
  CARPET_WIDTH,
  CARPET_HEIGHT,
  0.022,
  CARPET_CORNER_RADIUS,
  0.004,
  0.004,
  1,
  1.0,
  { curveSegments: 12, normalizedUv: true },
);

/** Flat rounded-corner overlay quad for stitched gold embroidery & Token Bank alcove tone */
const CARPET_TRIM_WIDTH = CARPET_WIDTH - 0.02; // 10.34
const CARPET_TRIM_HEIGHT = CARPET_HEIGHT - 0.02; // 7.48
export const sharedCarpetTrimGeo = createRoundedFlatOverlayGeometry(
  CARPET_TRIM_WIDTH,
  CARPET_TRIM_HEIGHT,
  0.236,
  12,
);

export const sharedPartitionRailGeo = createPartitionRailGeometry();
export const sharedPartitionBrassInlayGeo = createPartitionBrassInlayGeometry();
export const sharedPartitionFinialGeo = createPartitionFinialGeometry();

/** Single draw-call merged geometry combining partition brass crest spline + both turned finials */
export const sharedMergedPartitionBrassGeo = mergeTransformedGeometries(
  [
    { geo: sharedPartitionBrassInlayGeo, pos: [PARTITION_RAIL_X, 0.0292, TABLE_CENTER_Z] },
    { geo: sharedPartitionFinialGeo, pos: [PARTITION_RAIL_X, 0.011, -3.46] },
    { geo: sharedPartitionFinialGeo, pos: [PARTITION_RAIL_X, 0.011, 3.26] },
  ],
  false,
);

// ============================================================================
// 5. Rounded Carpet Stitched Gold Trim & Architectural Bank Alcove Overlay
// ============================================================================

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function traceCustomCornerRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rTL: number,
  rTR: number,
  rBR: number,
  rBL: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + rTL, y);
  ctx.lineTo(x + w - rTR, y);
  if (rTR > 0) ctx.arcTo(x + w, y, x + w, y + rTR, rTR);
  ctx.lineTo(x + w, y + h - rBR);
  if (rBR > 0) ctx.arcTo(x + w, y + h, x + w - rBR, y + h, rBR);
  ctx.lineTo(x + rBL, y + h);
  if (rBL > 0) ctx.arcTo(x, y + h, x, y + h - rBL, rBL);
  ctx.lineTo(x, y + rTL);
  if (rTL > 0) ctx.arcTo(x, y, x + rTL, y, rTL);
  ctx.closePath();
}

function drawMicroDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfSize: number,
  fill: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = fill;
  ctx.fillRect(-halfSize, -halfSize, halfSize * 2, halfSize * 2);
  ctx.restore();
}

/**
 * Transparent 1024x716 rounded-corner edge vignette, stitched antique-gold embroidery
 * border, and whisper-subtle recessed emerald-velvet Token Bank alcove tone to the
 * right of the inlaid partition rail (x_world = 3.30 on tightened 10.36 carpet -> u ≈ 0.8037).
 */
export function getRoundedCarpetTrimOverlayTexture(): THREE.CanvasTexture {
  if (cachedRoundedTrimOverlay) return cachedRoundedTrimOverlay;

  // Logical coordinates stay 1210x740 matching the widened 12.22 x 7.48 carpet ratio
  const gpu = getGpuProfile();
  const w = 1210;
  const h = 740;
  const scale = gpu.carpetTrimScale;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(canvas.width / w, canvas.height / h);

  ctx.clearRect(0, 0, w, h);

  // Exact pixel projection matching sharedCarpetTrimGeo (10.34 x 7.48, r = 0.236) around x = 0.16
  const outerCornerPx = (0.236 / CARPET_TRIM_WIDTH) * w; // ~23.37px
  const railU = (PARTITION_RAIL_X - TABLE_CENTER_X) / CARPET_TRIM_WIDTH + 0.5; // ~0.80368
  const railX = railU * w; // ~822.96px

  const pad1 = 19;
  const r1 = 18;
  const pad2 = 29;
  const r2 = 13;

  // Clip everything cleanly to the rounded wool playfield silhouette
  ctx.save();
  traceRoundedRect(ctx, 0, 0, w, h, outerCornerPx);
  ctx.clip();

  // 1. Subtle plush perimeter vignette where wool tucks into the antique-brass bezel
  const vig = ctx.createRadialGradient(
    w * 0.48,
    h * 0.5,
    Math.min(w, h) * 0.26,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.62,
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(0.68, 'rgba(3, 12, 13, 0.13)');
  vig.addColorStop(1, 'rgba(2, 9, 10, 0.34)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // 2. Whisper-subtle recessed emerald-velvet tone deepen inside right Token Bank alcove
  ctx.save();
  traceCustomCornerRect(
    ctx,
    railX,
    pad1,
    w - pad1 - railX,
    h - pad1 * 2,
    0,
    r1,
    r1,
    0,
  );
  ctx.clip();

  ctx.fillStyle = 'rgba(3, 14, 15, 0.24)';
  ctx.fillRect(railX, pad1, w - pad1 - railX, h - pad1 * 2);

  const alcoveLeftFeather = ctx.createLinearGradient(railX, 0, railX + 26, 0);
  alcoveLeftFeather.addColorStop(0, 'rgba(2, 10, 11, 0.28)');
  alcoveLeftFeather.addColorStop(0.45, 'rgba(2, 10, 11, 0.08)');
  alcoveLeftFeather.addColorStop(1, 'rgba(2, 10, 11, 0)');
  ctx.fillStyle = alcoveLeftFeather;
  ctx.fillRect(railX, pad1, 26, h - pad1 * 2);

  const alcoveTopFeather = ctx.createLinearGradient(0, pad1, 0, pad1 + 24);
  alcoveTopFeather.addColorStop(0, 'rgba(2, 10, 11, 0.22)');
  alcoveTopFeather.addColorStop(1, 'rgba(2, 10, 11, 0)');
  ctx.fillStyle = alcoveTopFeather;
  ctx.fillRect(railX, pad1, w - pad1 - railX, 24);

  const alcoveBotFeather = ctx.createLinearGradient(0, h - pad1, 0, h - pad1 - 24);
  alcoveBotFeather.addColorStop(0, 'rgba(2, 10, 11, 0.22)');
  alcoveBotFeather.addColorStop(1, 'rgba(2, 10, 11, 0)');
  ctx.fillStyle = alcoveBotFeather;
  ctx.fillRect(railX, h - pad1 - 24, w - pad1 - railX, 24);
  ctx.restore();

  // Whisper-soft seating shadow right along the left side of the inlaid partition rail
  const railNorthY = (0.5 - 3.36 / 7.48) * h;
  const railSouthY = (0.5 + 3.36 / 7.48) * h;
  const railLeftShadow = ctx.createLinearGradient(railX - 14, 0, railX + 4, 0);
  railLeftShadow.addColorStop(0, 'rgba(2, 9, 10, 0)');
  railLeftShadow.addColorStop(0.75, 'rgba(2, 9, 10, 0.26)');
  railLeftShadow.addColorStop(1, 'rgba(2, 9, 10, 0.34)');
  ctx.fillStyle = railLeftShadow;
  ctx.fillRect(railX - 14, railNorthY, 18, railSouthY - railNorthY);

  // 3. Recessed perimeter seam shadow right along rounded brass inlay edge
  traceRoundedRect(ctx, 4, 4, w - 8, h - 8, outerCornerPx - 3);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.44)';
  ctx.lineWidth = 14;
  ctx.stroke();

  // 4. Outer continuous rounded stitched antique-gold embroidery border
  ctx.save();
  traceRoundedRect(ctx, pad1, pad1, w - pad1 * 2, h - pad1 * 2, r1);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.lineWidth = 5.5;
  ctx.stroke();

  traceRoundedRect(ctx, pad1, pad1, w - pad1 * 2, h - pad1 * 2, r1);
  ctx.strokeStyle = 'rgba(204, 168, 84, 0.42)';
  ctx.lineWidth = 2.4;
  ctx.setLineDash([10, 5]);
  ctx.stroke();

  // 5. Inner delicate stitched gold hairline framing the Main Card Gallery (left zone)
  const railInset = 13;
  const leftInnerW = railX - railInset - pad2;
  traceCustomCornerRect(
    ctx,
    pad2,
    pad2,
    leftInnerW,
    h - pad2 * 2,
    r2,
    5,
    5,
    r2,
  );
  ctx.strokeStyle = 'rgba(204, 168, 84, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 6]);
  ctx.stroke();

  // 6. Matching delicate double-hairline antique-gold trim framing the tightened Token Bank Alcove
  const bankX = railX + railInset;
  const bankW = w - pad2 - bankX;
  traceCustomCornerRect(ctx, bankX, pad2, bankW, h - pad2 * 2, 5, r2, r2, 5);
  ctx.strokeStyle = 'rgba(208, 172, 88, 0.30)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([6, 5]);
  ctx.stroke();

  const bankPadInner = 6;
  traceCustomCornerRect(
    ctx,
    bankX + bankPadInner,
    pad2 + bankPadInner,
    bankW - bankPadInner * 2,
    h - (pad2 + bankPadInner) * 2,
    3,
    Math.max(4, r2 - 4),
    Math.max(4, r2 - 4),
    3,
  );
  ctx.strokeStyle = 'rgba(204, 168, 84, 0.14)';
  ctx.lineWidth = 1.0;
  ctx.setLineDash([]);
  ctx.stroke();

  // 7. Delicate woven antique-gold corner diamond accents
  const mainCorners: [number, number][] = [
    [pad2 + 6, pad2 + 6],
    [pad2 + 6, h - pad2 - 6],
    [w - pad2 - 6, pad2 + 6],
    [w - pad2 - 6, h - pad2 - 6],
  ];
  for (const [cx, cy] of mainCorners) {
    drawMicroDiamond(ctx, cx, cy, 4.0, 'rgba(206, 170, 86, 0.36)');
  }

  const railAccentPts: [number, number][] = [
    [bankX + 2, pad2 + 2],
    [bankX + 2, h - pad2 - 2],
  ];
  for (const [cx, cy] of railAccentPts) {
    drawMicroDiamond(ctx, cx, cy, 2.5, 'rgba(206, 170, 86, 0.28)');
  }

  ctx.restore();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = getGpuProfile().defaultAnisotropy;
  tex.needsUpdate = true;
  cachedRoundedTrimOverlay = tex;
  return tex;
}
