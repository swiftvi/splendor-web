import { CardTier, GEM_META, GemColor, TokenColor } from '../game-core';

interface GemCutIconProps {
  color: TokenColor;
  size?: number;
  className?: string;
}

/**
 * Crisp 1:1 lapidary vector gemstones matching the EXACT iconic silhouettes and vibrant
 * flat-shaded crystal colors of the 3D gems in TokenBank.tsx:
 *   - white: 5-point brilliant diamond
 *   - blue:  6-point upright royal sapphire hexagon
 *   - green: 8-point rectangular emerald step-cut
 *   - red:   6-point royal shield ruby
 *   - black: 4-point upright marquise onyx lozenge
 *   - gold:  circular milled Venetian 24k gold crown medallion
 *
 * Uses crisp flat-shaded facet planes with zero muddy outer borders, zero blurred radial
 * gradients, and zero cartoon sparkles so every facet stays razor-sharp from 10px to 40px.
 */
export function GemCutIcon({
  color,
  size = 16,
  className = '',
}: GemCutIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      shapeRendering="geometricPrecision"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {color === 'white' && (
        <>
          {/* Exact 5-point brilliant diamond matching TokenBank DIAMOND_OUTLINE (#f2f7fc icy white) */}
          <polygon points="9,5 23,5 29.2,12 16,28.5 2.8,12" fill="#d8e6f5" />
          {/* Crown facets */}
          <polygon points="9,5 11.4,12 2.8,12" fill="#ffffff" />
          <polygon points="9,5 23,5 20.6,12 11.4,12" fill="#f7fbff" />
          <polygon points="23,5 29.2,12 20.6,12" fill="#c7d8ec" />
          {/* Raised gleaming crown table */}
          <polygon points="11.4,7.4 20.6,7.4 19.2,10.8 12.8,10.8" fill="#ffffff" />
          {/* Converging 3-plane pavilion facets (bright luminous silver-white, never muddy grey) */}
          <polygon points="2.8,12 11.4,12 16,28.5" fill="#d6e5f5" />
          <polygon points="11.4,12 20.6,12 16,28.5" fill="#edf5fd" />
          <polygon points="20.6,12 29.2,12 16,28.5" fill="#9fb6d0" />
          {/* Clean horizontal girdle catchlight */}
          <line
            x1="3.4"
            y1="12"
            x2="28.6"
            y2="12"
            stroke="#ffffff"
            strokeOpacity="0.88"
            strokeWidth="0.7"
          />
          <polygon
            points="9,5 23,5 29.2,12 16,28.5 2.8,12"
            stroke="#8299b4"
            strokeOpacity="0.65"
            strokeWidth="0.75"
            strokeLinejoin="round"
          />
        </>
      )}

      {color === 'blue' && (
        <>
          {/* Exact 6-point upright hexagon matching TokenBank SAPPHIRE_OUTLINE (#2158e2 royal sapphire) */}
          <polygon
            points="16,2.6 26.4,8.6 26.4,23.4 16,29.4 5.6,23.4 5.6,8.6"
            fill="#1945bd"
          />
          {/* 6 crisp flat-shaded bevel facets */}
          <polygon points="16,2.6 16,8.2 10.6,11.3 5.6,8.6" fill="#7cb5ff" />
          <polygon points="16,2.6 26.4,8.6 21.4,11.3 16,8.2" fill="#3c77f2" />
          <polygon points="5.6,8.6 10.6,11.3 10.6,20.7 5.6,23.4" fill="#326ce8" />
          <polygon points="26.4,8.6 26.4,23.4 21.4,20.7 21.4,11.3" fill="#153aa6" />
          <polygon points="5.6,23.4 10.6,20.7 16,23.8 16,29.4" fill="#1b46bf" />
          <polygon points="26.4,23.4 16,29.4 16,23.8 21.4,20.7" fill="#0d2573" />
          {/* Raised hexagonal crown table */}
          <polygon
            points="16,8.2 21.4,11.3 21.4,20.7 16,23.8 10.6,20.7 10.6,11.3"
            fill="#245ce6"
          />
          <polygon
            points="16,8.2 21.4,11.3 16,15.8 10.6,11.3"
            fill="#5d96ff"
            fillOpacity="0.62"
          />
          <polygon
            points="16,2.6 26.4,8.6 26.4,23.4 16,29.4 5.6,23.4 5.6,8.6"
            stroke="#98c4ff"
            strokeOpacity="0.48"
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
        </>
      )}

      {color === 'green' && (
        <>
          {/* Exact 8-point rectangular emerald step-cut matching TokenBank EMERALD_OUTLINE (#10a669) */}
          <polygon
            points="9.6,3 22.4,3 27.6,8.2 27.6,23.8 22.4,29 9.6,29 4.4,23.8 4.4,8.2"
            fill="#0b7a4c"
          />
          {/* Concentric stair-step bevel facets */}
          <polygon points="9.6,3 22.4,3 20.1,7.7 11.9,7.7" fill="#6ae8b7" />
          <polygon points="4.4,8.2 9.6,3 11.9,7.7 9,10.6" fill="#a8f5d6" />
          <polygon points="4.4,8.2 9,10.6 9,21.4 4.4,23.8" fill="#25be81" />
          <polygon points="22.4,3 27.6,8.2 23,10.6 20.1,7.7" fill="#179c67" />
          <polygon points="27.6,8.2 27.6,23.8 23,21.4 23,10.6" fill="#096641" />
          <polygon points="4.4,23.8 9,21.4 11.9,24.3 9.6,29" fill="#0d8254" />
          <polygon points="11.9,24.3 20.1,24.3 22.4,29 9.6,29" fill="#075234" />
          <polygon points="23,21.4 27.6,23.8 22.4,29 20.1,24.3" fill="#043823" />
          {/* Raised emerald table */}
          <polygon
            points="11.9,7.7 20.1,7.7 23,10.6 23,21.4 20.1,24.3 11.9,24.3 9,21.4 9,10.6"
            fill="#12a86b"
          />
          <polygon
            points="11.9,7.7 20.1,7.7 23,10.6 11.9,17.8 9,15.2 9,10.6"
            fill="#47d99e"
            fillOpacity="0.52"
          />
          <polygon
            points="9.6,3 22.4,3 27.6,8.2 27.6,23.8 22.4,29 9.6,29 4.4,23.8 4.4,8.2"
            stroke="#8ef2c9"
            strokeOpacity="0.46"
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
        </>
      )}

      {color === 'red' && (
        <>
          {/* Exact 6-point royal shield ruby matching TokenBank RUBY_OUTLINE (#d91f44) */}
          <polygon
            points="16,2.6 26.8,11.6 22.6,24.8 16,29.4 9.4,24.8 5.2,11.6"
            fill="#a31331"
          />
          {/* 6 crisp stepped shield facets */}
          <polygon points="16,2.6 16,8.4 10.8,13 5.2,11.6" fill="#ff7d97" />
          <polygon points="16,2.6 26.8,11.6 21.2,13 16,8.4" fill="#eb3458" />
          <polygon points="5.2,11.6 10.8,13 13,20.8 9.4,24.8" fill="#d92145" />
          <polygon points="26.8,11.6 22.6,24.8 19,20.8 21.2,13" fill="#8c0d28" />
          <polygon points="9.4,24.8 13,20.8 16,23.4 16,29.4" fill="#a81433" />
          <polygon points="22.6,24.8 16,29.4 16,23.4 19,20.8" fill="#61071b" />
          {/* Raised shield crown table */}
          <polygon
            points="16,8.4 21.2,13 19,20.8 16,23.4 13,20.8 10.8,13"
            fill="#db1f45"
          />
          <polygon
            points="16,8.4 21.2,13 16,16.4 10.8,13"
            fill="#ff5c7c"
            fillOpacity="0.58"
          />
          <polygon
            points="16,2.6 26.8,11.6 22.6,24.8 16,29.4 9.4,24.8 5.2,11.6"
            stroke="#ffa8ba"
            strokeOpacity="0.46"
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
        </>
      )}

      {color === 'black' && (
        <>
          {/* Exact 4-point upright marquise lozenge matching TokenBank ONYX_OUTLINE (#342c47) */}
          <polygon points="16,2 27.4,16 16,30 4.6,16" fill="#231d30" />
          {/* 4 sharp polished volcanic obsidian bevels */}
          <polygon points="16,2 16,8.6 10.8,16 4.6,16" fill="#9c93b5" />
          <polygon points="16,2 27.4,16 21.2,16 16,8.6" fill="#5b5273" />
          <polygon points="4.6,16 10.8,16 16,23.4 16,30" fill="#443c59" />
          <polygon points="27.4,16 16,30 16,23.4 21.2,16" fill="#181324" />
          {/* Sleek obsidian inner lozenge table */}
          <polygon points="16,8.6 21.2,16 16,23.4 10.8,16" fill="#2e2740" />
          <polygon points="16,8.6 19.6,16 16,16 10.8,16" fill="#6f658a" fillOpacity="0.58" />
          {/* Crisp brushed-pewter perimeter bevel so Onyx reads sharply on dark tabletop UI */}
          <polygon
            points="16,2 27.4,16 16,30 4.6,16"
            stroke="#c4bcd9"
            strokeOpacity="0.72"
            strokeWidth="0.8"
            strokeLinejoin="round"
          />
        </>
      )}

      {color === 'gold' && (
        <>
          {/* Exact sculpted 24k Venetian gold bullion medallion & 3-peak Royal Crown matching TokenBank */}
          <circle cx="16" cy="16" r="13.2" fill="#e2b546" />
          <circle
            cx="16"
            cy="16"
            r="12.6"
            stroke="#fff0b8"
            strokeOpacity="0.62"
            strokeWidth="0.75"
          />
          <circle
            cx="16"
            cy="16"
            r="10.4"
            fill="#9e6d19"
            stroke="#f5db8c"
            strokeOpacity="0.48"
            strokeWidth="0.75"
          />
          <circle cx="16" cy="16" r="9.4" fill="#bc8826" />
          {/* Sculpted 3-peak royal crown */}
          <polygon points="9.6,20 8.8,12.6 12.8,15.3 16,9.5 16,20" fill="#fff0b5" />
          <polygon points="16,9.5 19.2,15.3 23.2,12.6 22.4,20 16,20" fill="#dead3a" />
          <rect x="9.6" y="18.7" width="12.8" height="2.2" rx="0.6" fill="#f7da84" />
          <circle cx="16" cy="9.2" r="1.15" fill="#fff7d6" />
          <circle cx="8.8" cy="12.2" r="0.9" fill="#fff0b5" />
          <circle cx="23.2" cy="12.2" r="0.9" fill="#e5b848" />
        </>
      )}
    </svg>
  );
}

/**
 * Recessed circular jeweler's bezel medallion cradling a chip-matched GemCutIcon —
 * mirrors the exact circular gold-bezel jewel setting on the 3D development cards & chips.
 */
export function GemBezelSetting({
  color,
  size = 24,
  gemSize,
  muted = false,
  className = '',
}: {
  color: TokenColor;
  size?: number;
  gemSize?: number;
  muted?: boolean;
  className?: string;
}) {
  const innerGem = gemSize ?? Math.round(size * 0.66);
  return (
    <span
      style={{
        width: size,
        height: size,
        background:
          'radial-gradient(circle at 34% 28%, #242936 0%, #11141c 68%, #07090e 100%)',
        boxShadow:
          'inset 0 1.5px 4px rgba(0, 0, 0, 0.88), 0 1px 0 rgba(255, 244, 212, 0.16)',
      }}
      className={`rounded-full border border-[#d9b96e]/58 inline-flex items-center justify-center shrink-0 select-none ${
        muted ? 'opacity-45 saturate-75' : ''
      } ${className}`}
    >
      <GemCutIcon color={color} size={innerGem} />
    </span>
  );
}

const TABLETOP_CHIP_PALETTE: Record<
  TokenColor,
  { rim: string; body: string; innerRing: string; wellBg: string; wellBorder: string }
> = {
  white: {
    rim: 'repeating-conic-gradient(from 15deg, #f3ede0 0deg 22deg, #64748b 22deg 60deg)',
    body: 'radial-gradient(circle at 32% 26%, #f4f7fb 0%, #dce4ee 56%, #99a8ba 100%)',
    innerRing: 'rgba(71, 85, 105, 0.5)',
    wellBg: 'radial-gradient(circle at 36% 30%, #242b38 0%, #10141c 100%)',
    wellBorder: 'rgba(148, 163, 184, 0.65)',
  },
  blue: {
    rim: 'repeating-conic-gradient(from 15deg, #eee5d2 0deg 22deg, #163675 22deg 60deg)',
    body: 'radial-gradient(circle at 32% 26%, #3f72cc 0%, #214ea0 56%, #122d64 100%)',
    innerRing: 'rgba(147, 197, 253, 0.45)',
    wellBg: 'radial-gradient(circle at 36% 30%, #17274a 0%, #091124 100%)',
    wellBorder: 'rgba(218, 186, 114, 0.62)',
  },
  green: {
    rim: 'repeating-conic-gradient(from 15deg, #eee5d2 0deg 22deg, #0b4a32 22deg 60deg)',
    body: 'radial-gradient(circle at 32% 26%, #248f66 0%, #126e4b 56%, #083d28 100%)',
    innerRing: 'rgba(110, 231, 183, 0.44)',
    wellBg: 'radial-gradient(circle at 36% 30%, #0d2b20 0%, #05140e 100%)',
    wellBorder: 'rgba(218, 186, 114, 0.62)',
  },
  red: {
    rim: 'repeating-conic-gradient(from 15deg, #eee5d2 0deg 22deg, #611021 22deg 60deg)',
    body: 'radial-gradient(circle at 32% 26%, #be2d47 0%, #921b31 56%, #520c19 100%)',
    innerRing: 'rgba(253, 164, 175, 0.45)',
    wellBg: 'radial-gradient(circle at 36% 30%, #340f17 0%, #180509 100%)',
    wellBorder: 'rgba(218, 186, 114, 0.62)',
  },
  black: {
    rim: 'repeating-conic-gradient(from 15deg, #e5dccb 0deg 22deg, #1d1827 22deg 60deg)',
    body: 'radial-gradient(circle at 32% 26%, #504763 0%, #332c42 56%, #181421 100%)',
    innerRing: 'rgba(196, 186, 218, 0.4)',
    wellBg: 'radial-gradient(circle at 36% 30%, #1e1929 0%, #0b0910 100%)',
    wellBorder: 'rgba(214, 184, 118, 0.56)',
  },
  gold: {
    rim: 'repeating-conic-gradient(from 0deg, #f5dc99 0deg 16deg, #87601a 16deg 36deg)',
    body: 'radial-gradient(circle at 32% 26%, #f0cd75 0%, #c89738 56%, #7d5612 100%)',
    innerRing: 'rgba(255, 244, 206, 0.65)',
    wellBg: 'radial-gradient(circle at 36% 30%, #8a5e14 0%, #4d3107 100%)',
    wellBorder: 'rgba(255, 238, 186, 0.68)',
  },
};

/**
 * Miniature 1:1 physical Splendor Venetian ceramic poker chip matching the 3D stacks in TokenBank:
 * striped porcelain edge inlays, colored ceramic dish, and recessed circular jewel well cradling
 * the exact matching GemCutIcon (or sculpted 24k gold ducat crown for gold).
 */
export function TabletopGemChip({
  color,
  size = 28,
  className = '',
}: {
  color: TokenColor;
  size?: number;
  className?: string;
}) {
  const pal = TABLETOP_CHIP_PALETTE[color];
  const rimPad = Math.max(2, Math.round(size * 0.1));
  const wellSize = Math.round(size * 0.64);
  const gemSize = color === 'gold' ? Math.round(size * 0.62) : Math.round(size * 0.48);

  return (
    <span
      style={{
        width: size,
        height: size,
        padding: rimPad,
        background: pal.rim,
        boxShadow:
          '0 2px 0 rgba(0, 0, 0, 0.82), 0 3px 7px rgba(0, 0, 0, 0.52), inset 0 0.5px 0.5px rgba(255, 250, 236, 0.42)',
      }}
      className={`rounded-full inline-flex items-center justify-center shrink-0 select-none ${className}`}
    >
      <span
        style={{
          background: pal.body,
          borderColor: pal.innerRing,
        }}
        className="w-full h-full rounded-full border inline-flex items-center justify-center"
      >
        {color === 'gold' ? (
          <GemCutIcon color="gold" size={gemSize} />
        ) : (
          <span
            style={{
              width: wellSize,
              height: wellSize,
              background: pal.wellBg,
              borderColor: pal.wellBorder,
              boxShadow: 'inset 0 1px 2.5px rgba(0, 0, 0, 0.85)',
            }}
            className="rounded-full border inline-flex items-center justify-center"
          >
            <GemCutIcon color={color} size={gemSize} />
          </span>
        )}
      </span>
    </span>
  );
}

/**
 * Exact 1:1 miniature of the glossy spherical gem-enamel cost medallions painted onto the
 * bottom-left of 3D development cards (`getCardFrontTextureV2`): cabochon enamel radial gloss,
 * smooth thin antique-gold (or steel for white) bezel ring, and crisp bold cost numeral.
 */
export function CardEnamelCostOrb({
  color,
  amount,
  size = 22,
}: {
  color: GemColor;
  amount: number;
  size?: number;
}) {
  const meta = GEM_META[color];
  const rimColor =
    color === 'white'
      ? 'rgba(71, 85, 105, 0.88)'
      : 'rgba(232, 194, 102, 0.9)';

  return (
    <span
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 30% 26%, ${meta.lightHex} 0%, ${meta.hex} 58%, ${meta.darkHex} 100%)`,
        borderColor: rimColor,
        color: meta.textHex,
        boxShadow:
          '0 2px 5px rgba(0, 0, 0, 0.72), inset 0 1px 1.5px rgba(255, 248, 228, 0.42)',
        textShadow:
          color === 'white' ? 'none' : '0 1px 2px rgba(0, 0, 0, 0.72)',
      }}
      className="relative rounded-full border-[1.5px] inline-flex items-center justify-center shrink-0 text-[11.5px] font-extrabold leading-none tabular-nums select-none overflow-hidden"
    >
      <span
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(circle at 28% 22%, rgba(255, 248, 232, 0.36) 0%, rgba(255, 248, 232, 0) 62%)',
        }}
        className="pointer-events-none absolute inset-0"
      />
      <span className="relative z-10">{amount}</span>
    </span>
  );
}

/** Authentic physical tabletop Splendor enamel card palettes matching 3D Noble & card suits */
export const TABLETOP_CARD_ENAMEL: Record<
  GemColor,
  {
    body: string;
    header: string;
    rim: string;
    stackA: string;
    stackB: string;
    pipFill: string;
    pipBorder: string;
  }
> = {
  white: {
    body: 'linear-gradient(160deg, #525f72 0%, #343e4e 52%, #1d2430 100%)',
    header: 'rgba(13, 17, 24, 0.56)',
    rim: '#dfc582',
    stackA: '#3b4759',
    stackB: '#252d3b',
    pipFill: 'linear-gradient(160deg, #f2f7fc 0%, #b7cadf 100%)',
    pipBorder: '#d9e7f5',
  },
  blue: {
    body: 'linear-gradient(160deg, #1f4ea8 0%, #133170 52%, #0a1b42 100%)',
    header: 'rgba(6, 15, 38, 0.54)',
    rim: '#dfc582',
    stackA: '#17387d',
    stackB: '#0d224f',
    pipFill: 'linear-gradient(160deg, #5c98ff 0%, #1d4fd4 100%)',
    pipBorder: '#9ec4ff',
  },
  green: {
    body: 'linear-gradient(160deg, #12784f 0%, #0b4e33 52%, #05291a 100%)',
    header: 'rgba(4, 22, 14, 0.54)',
    rim: '#dfc582',
    stackA: '#0f5c3d',
    stackB: '#083624',
    pipFill: 'linear-gradient(160deg, #4be0a2 0%, #0f8f5b 100%)',
    pipBorder: '#8ef0c7',
  },
  red: {
    body: 'linear-gradient(160deg, #9e1b36 0%, #691023 52%, #360711 100%)',
    header: 'rgba(28, 5, 10, 0.54)',
    rim: '#dfc582',
    stackA: '#781429',
    stackB: '#470b18',
    pipFill: 'linear-gradient(160deg, #ff6b88 0%, #c9183c 100%)',
    pipBorder: '#ffa6b7',
  },
  black: {
    body: 'linear-gradient(160deg, #433b54 0%, #2a2438 52%, #15111f 100%)',
    header: 'rgba(11, 9, 16, 0.60)',
    rim: '#d6bc7c',
    stackA: '#332c42',
    stackB: '#1f1a2b',
    pipFill: 'linear-gradient(160deg, #9c92b5 0%, #3d3552 100%)',
    pipBorder: '#c9c0de',
  },
};

export interface TabletopCardPlaqueProps {
  color: GemColor;
  tier?: CardTier;
  points?: number;
  count?: number;
  variant?: 'noble-req' | 'reserved-crest' | 'side-slot';
  className?: string;
}

/**
 * Physical enameled tabletop Splendor development card token crafted with real board-game
 * cardstock geometry: chamfered antique-gold foil frame, fine recessed filigree inner border,
 * top header divider rule, and circular gold-bezel gem setting matching the 3D cards & chips 1:1.
 */
export function TabletopCardPlaque({
  color,
  tier,
  points,
  count,
  variant = 'noble-req',
  className = '',
}: TabletopCardPlaqueProps) {
  const pal = TABLETOP_CARD_ENAMEL[color];

  if (variant === 'side-slot') {
    return (
      <div
        style={{
          background: pal.body,
          borderColor: 'rgba(218, 189, 120, 0.64)',
          boxShadow:
            '0 2px 0 rgba(0, 0, 0, 0.72), 0 3px 6px rgba(0, 0, 0, 0.56), inset 0 1px 0 rgba(255, 248, 224, 0.22)',
        }}
        className={`relative w-[28px] h-[34px] rounded-[4.5px] border overflow-hidden flex flex-col shrink-0 select-none ${className}`}
      >
        <div
          style={{ backgroundColor: pal.header }}
          className="w-full h-[13px] px-[2.5px] border-b border-[#e2c278]/45 flex items-center justify-end"
        >
          <GemCutIcon color={color} size={9.5} />
        </div>
        <div className="flex-1 flex items-center justify-center">
          <span className="font-display text-[12px] font-bold leading-none tabular-nums text-[#faf4e6] [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]">
            {count}
          </span>
        </div>
      </div>
    );
  }

  if (variant === 'reserved-crest') {
    const roman = tier ? 'I'.repeat(tier) : '';
    return (
      <div
        style={{
          background: pal.body,
          borderColor: 'rgba(222, 194, 126, 0.68)',
          boxShadow:
            '0 2px 0 rgba(0, 0, 0, 0.75), 0 4px 8px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 248, 224, 0.22)',
        }}
        className={`relative w-[34px] h-[44px] rounded-[5px] border overflow-hidden flex flex-col justify-between shrink-0 select-none ${className}`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-[2px] rounded-[3px] border border-[#f2dc9e]/22"
        />
        <div
          style={{ backgroundColor: pal.header }}
          className="relative z-10 w-full h-[17px] px-[3.5px] border-b border-[#e2c278]/48 flex items-center justify-between leading-none"
        >
          <span className="font-display text-[10.5px] font-bold text-[#fff5d8] tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.92)]">
            {points && points > 0 ? points : ''}
          </span>
          <GemCutIcon color={color} size={11.5} />
        </div>
        {roman && (
          <div className="relative z-10 flex-1 flex items-center justify-center">
            <span className="font-display text-[9px] font-bold tracking-[0.14em] text-[#edd38e] leading-none [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]">
              {roman}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Default: 'noble-req' — Sculpted Physical Tabletop Requirement Card Plaque (38x48)
  return (
    <div
      style={{
        background: pal.body,
        borderColor: 'rgba(226, 198, 130, 0.72)',
        boxShadow:
          '0 2.5px 0 rgba(0, 0, 0, 0.8), 0 5px 12px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 248, 224, 0.25)',
      }}
      className={`relative w-[38px] h-[48px] rounded-[5.5px] border overflow-hidden flex flex-col shrink-0 select-none ${className}`}
    >
      {/* Fine engraved inner filigree border matching 3D tabletop cards */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[2.5px] rounded-[3px] border border-[#f5e1a8]/28"
      />

      {/* Top enameled header band with antique-gold divider rule & center diamond */}
      <div
        style={{ backgroundColor: pal.header }}
        className="relative z-10 w-full h-[13px] border-b border-[#e4c376]/55 flex items-center justify-center"
      >
        <span
          aria-hidden="true"
          className="absolute -bottom-[2.5px] left-1/2 -translate-x-1/2 w-[4px] h-[4px] rotate-45 bg-[#efd48c] border border-[#241908]"
        />
      </div>

      {/* Center circular dark-velvet gold bezel cradling the exact chip-center faceted gem */}
      <div className="relative z-10 flex-1 flex items-center justify-center">
        <GemBezelSetting color={color} size={24} gemSize={16} />
      </div>
    </div>
  );
}

interface GemBadgeProps {
  color: TokenColor;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  value?: number | string;
  shape?: 'chip' | 'card';
  muted?: boolean;
}

const SIZE_CLASSES = {
  xs: 'w-4 h-4 text-[10px]',
  sm: 'w-5 h-5 text-[11px]',
  md: 'w-6 h-6 text-xs',
  lg: 'w-7 h-7 text-[13px]',
};

export function GemBadge({
  color,
  size = 'md',
  value,
  shape = 'chip',
  muted = false,
}: GemBadgeProps) {
  const meta = GEM_META[color];
  const radius = shape === 'chip' ? 'rounded-full' : 'rounded-[3px]';

  if (value === undefined || value === '') {
    const px = size === 'xs' ? 14 : size === 'sm' ? 16 : size === 'md' ? 18 : 22;
    return (
      <span
        title={meta.label}
        className={`inline-flex items-center justify-center transition-opacity ${muted ? 'opacity-25' : 'opacity-100'}`}
      >
        <GemCutIcon color={color} size={px} />
      </span>
    );
  }

  return (
    <span
      title={meta.label}
      className={`inline-flex items-center justify-center font-bold tabular-nums border transition-opacity ${SIZE_CLASSES[size]} ${radius} ${
        muted ? 'opacity-28' : 'opacity-100'
      }`}
      style={{
        background:
          shape === 'chip'
            ? `radial-gradient(circle at 30% 24%, ${meta.lightHex} 0%, ${meta.hex} 58%, ${meta.darkHex} 100%)`
            : `linear-gradient(150deg, ${meta.lightHex} 0%, ${meta.hex} 38%, ${meta.darkHex} 100%)`,
        borderColor: color === 'white' ? '#6c7e93' : meta.rimHex,
        color: meta.textHex,
        boxShadow:
          'inset 0 1px 1px rgba(255,255,255,0.42), inset 0 -1px 2px rgba(0,0,0,0.42), 0 1px 3px rgba(0,0,0,0.52)',
      }}
    >
      {value}
    </span>
  );
}
