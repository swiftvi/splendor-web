import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookmarkPlus,
  Crown,
  Hourglass,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import {
  CardTier,
  DevelopmentCard,
  GEM_COLORS,
  GEM_META,
  GemColor,
  MAX_RESERVED_CARDS,
  MAX_TOKENS,
  NobleTile,
  PlayerState,
  TOKEN_COLORS,
  TokenColor,
  TurnPhase,
  calculateCardPayment,
  canPlayerReserve,
  getAvailableGemColorsCount,
  getPlayerBonuses,
  getTotalTokens,
  hasAnyLegalMainAction,
  isReservedCardBlind,
  validateTakeTokens,
} from '../game-core';
import { getCardArtUrl, getNobleArtUrl } from '../scene/textures/artCatalog';
import { useDeviceLayout } from '../utils/device';
import {
  selectCanLocalHumanAct,
  selectPrimaryPlayerIndex,
  useGameStore,
} from '../store/useGameStore';
import {
  CardEnamelCostOrb,
  GemBezelSetting,
  GemCutIcon,
  TABLETOP_CARD_ENAMEL,
  TabletopCardPlaque,
  TabletopGemChip,
} from './GemBadge';

const INTERACTIVE_MOTION =
  'transition-[transform,opacity,background-color,border-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

const DECK_BACK_BG: Record<CardTier, string> = {
  1: 'linear-gradient(155deg, #16543c 0%, #0a261b 100%)',
  2: 'linear-gradient(155deg, #7c5321 0%, #36210a 100%)',
  3: 'linear-gradient(155deg, #223c73 0%, #0e1a36 100%)',
};

const STAGED_WELL_TINT: Record<GemColor, string> = {
  white: 'rgba(221, 228, 236, 0.16)',
  blue: 'rgba(35, 76, 150, 0.28)',
  green: 'rgba(20, 107, 73, 0.28)',
  red: 'rgba(143, 29, 50, 0.28)',
  black: 'rgba(75, 66, 91, 0.32)',
};

const DISCARD_CHIP_STYLES: Record<
  TokenColor,
  {
    rimPattern: string;
    coreBg: string;
    innerBorder: string;
    text: string;
    textShadow: string;
  }
> = {
  white: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #ece6d9 0deg 22deg, #67768a 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #f1f3f6 0%, #dde4ec 56%, #9aa7b8 100%)',
    innerBorder: 'rgba(85, 100, 120, 0.52)',
    text: '#18202c',
    textShadow: '0 1px 0 rgba(255, 255, 255, 0.55)',
  },
  blue: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #e6decb 0deg 22deg, #16346d 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #3c69b8 0%, #234c96 54%, #142f63 100%)',
    innerBorder: 'rgba(140, 180, 235, 0.42)',
    text: '#f6f2e8',
    textShadow: '0 1px 2px rgba(4, 12, 32, 0.9)',
  },
  green: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #e6decb 0deg 22deg, #0c4730 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #22825c 0%, #146b49 54%, #0a3f2b 100%)',
    innerBorder: 'rgba(126, 201, 166, 0.42)',
    text: '#f6f2e8',
    textShadow: '0 1px 2px rgba(3, 20, 12, 0.9)',
  },
  red: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #e6decb 0deg 22deg, #5c111f 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #ab2c42 0%, #8f1d32 54%, #520e1b 100%)',
    innerBorder: 'rgba(224, 154, 166, 0.42)',
    text: '#f6f2e8',
    textShadow: '0 1px 2px rgba(34, 4, 10, 0.9)',
  },
  black: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #ded6c8 0deg 22deg, #1d1825 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #4d455c 0%, #362f42 54%, #1a1622 100%)',
    innerBorder: 'rgba(180, 170, 196, 0.36)',
    text: '#f4eee2',
    textShadow: '0 1px 2px rgba(0, 0, 0, 0.95)',
  },
  gold: {
    rimPattern:
      'repeating-conic-gradient(from 0deg, #ebd192 0deg 16deg, #7d5a1a 16deg 36deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #e2be6c 0%, #c99c42 54%, #7d5a1a 100%)',
    innerBorder: 'rgba(235, 209, 146, 0.58)',
    text: '#1c1406',
    textShadow: '0 1px 0 rgba(255, 240, 200, 0.42)',
  },
};

function DiscardVenetianChip({
  color,
  value,
}: {
  color: TokenColor;
  value: number;
}) {
  const chip = DISCARD_CHIP_STYLES[color];
  return (
    <span
      style={{
        background: chip.rimPattern,
        boxShadow:
          '0 1.5px 0 rgba(0, 0, 0, 0.78), 0 2px 5px rgba(0, 0, 0, 0.56), inset 0 0.5px 0.5px rgba(255, 250, 238, 0.32)',
      }}
      className="w-[22px] h-[22px] rounded-full p-[2px] inline-flex items-center justify-center shrink-0"
    >
      <span
        style={{
          background: chip.coreBg,
          borderColor: chip.innerBorder,
          color: chip.text,
          textShadow: chip.textShadow,
        }}
        className="w-full h-full rounded-full border inline-flex items-center justify-center text-[11px] font-bold leading-none tabular-nums"
      >
        {value}
      </span>
    </span>
  );
}

function getStagedWellStyle(color: GemColor): CSSProperties {
  return {
    background: `radial-gradient(circle at 50% 42%, ${STAGED_WELL_TINT[color]} 0%, rgba(255, 250, 240, 0.04) 68%, rgba(255, 250, 240, 0.025) 100%)`,
    boxShadow: 'inset 0 1px 0 rgba(255, 248, 234, 0.09)',
  };
}

/** Interruptible GPU-composited floating stage above the bottom plinth (no keyframes, no scale(0)). */
function FloatingStage({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let f2 = 0;
    const f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => setMounted(true));
    });
    return () => {
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
    };
  }, []);

  const { isMobilePortrait, isMobileLandscape } = useDeviceLayout();
  const bottomClass = isMobilePortrait
    ? 'bottom-[178px]'
    : isMobileLandscape
      ? 'bottom-[56px]'
      : 'bottom-[96px]';

  return (
    <div
      className={`fixed ${bottomClass} inset-x-0 z-30 pointer-events-none flex justify-center px-3`}
    >
      <div
        className={`origin-bottom transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          mounted
            ? 'opacity-100 motion-safe:translate-y-0 motion-safe:scale-100'
            : 'opacity-0 motion-safe:translate-y-2 motion-safe:scale-[0.97]'
        } ${className}`}
      >
        {children}
      </div>
    </div>
  );
}

/** Smoothly enters a newly placed staged gem well without scaling from zero. */
function FloatingOrbEntrance({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let f2 = 0;
    const f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => setMounted(true));
    });
    return () => {
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
    };
  }, []);

  return (
    <div
      className={`origin-bottom transition-[transform,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] ${
        mounted
          ? 'opacity-100 motion-safe:translate-y-0 motion-safe:scale-100'
          : 'opacity-0 motion-safe:translate-y-1 motion-safe:scale-[0.96]'
      } ${className}`}
    >
      {children}
    </div>
  );
}

/** Sculpted antique-brass diamond vertical hairline matching PlayerDock's BrassPillarDivider */
function HairlineDivider() {
  return (
    <div
      aria-hidden="true"
      className="relative hidden sm:flex flex-col items-center justify-center h-6 w-[5px] shrink-0"
    >
      <span className="w-px h-full bg-gradient-to-b from-transparent via-[#c8a45d]/45 to-transparent" />
      <span className="absolute w-[3.5px] h-[3.5px] rotate-45 bg-[#d6b365]/75 border border-[#14100a]" />
    </div>
  );
}

/**
 * Chamfered 45-degree ebony-velvet & hammered antique-brass architectural tray
 * unifying ActionDock seamlessly with PlayerDock and Left/Right Side Consoles.
 */
function ActionPlinth({
  active = false,
  children,
  className = '',
}: {
  active?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const railColor = active
    ? 'rgba(228, 198, 126, 0.72)'
    : 'rgba(196, 164, 102, 0.42)';
  const innerLine = active
    ? 'rgba(235, 206, 134, 0.24)'
    : 'rgba(196, 164, 102, 0.12)';

  return (
    <div
      className={`pointer-events-auto relative max-w-[94vw] ${
        active ? 'hud-action-shadow-active' : 'hud-action-shadow'
      }`}
    >
      {/* Chamfered ebony-velvet body */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 pointer-events-none ${
          active ? 'hud-action-plinth-active' : 'hud-action-plinth'
        }`}
      />

      {/* Top & bottom hammered antique-brass rails */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-[11px] right-[11px] h-[1.25px]"
        style={{
          background: active
            ? 'linear-gradient(90deg, rgba(184,152,92,0.5) 0%, #e6ca80 50%, rgba(184,152,92,0.5) 100%)'
            : 'linear-gradient(90deg, rgba(184,152,92,0.28) 0%, rgba(214,184,115,0.52) 50%, rgba(184,152,92,0.28) 100%)',
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-[11px] right-[11px] h-[1.25px]"
        style={{
          background: active
            ? 'linear-gradient(90deg, rgba(184,152,92,0.42) 0%, rgba(226,197,122,0.72) 50%, rgba(184,152,92,0.42) 100%)'
            : 'linear-gradient(90deg, rgba(184,152,92,0.22) 0%, rgba(200,164,93,0.42) 50%, rgba(184,152,92,0.22) 100%)',
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-[3.5px] left-[14px] right-[14px] h-px"
        style={{ background: innerLine }}
      />

      {/* Left & right vertical hammered brass edges */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-[11px] bottom-[11px] w-[1.25px]"
        style={{ background: railColor }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-[11px] bottom-[11px] w-[1.25px]"
        style={{ background: railColor }}
      />

      {/* Four 45-degree chamfered corner brass moldings */}
      {(
        [
          'top-0 left-0',
          'top-0 right-0 -scale-x-100',
          'bottom-0 left-0 -scale-y-100',
          'bottom-0 right-0 -scale-x-100 -scale-y-100',
        ] as const
      ).map((pos) => (
        <svg
          key={pos}
          width="13"
          height="13"
          viewBox="0 0 13 13"
          fill="none"
          aria-hidden="true"
          className={`pointer-events-none absolute ${pos}`}
        >
          <path
            d="M 0.65 11.2 L 11.2 0.65"
            stroke={railColor}
            strokeWidth="1.35"
            strokeLinecap="square"
          />
          <circle
            cx="7.2"
            cy="7.2"
            r="1"
            fill={active ? '#e5c983' : '#997c46'}
          />
        </svg>
      ))}

      {/* Content layer */}
      <div
        className={`relative z-10 flex flex-wrap items-center gap-2.5 px-3.5 py-2 ${className}`}
      >
        {children}
      </div>
    </div>
  );
}

/** Bespoke tapered architectural checkmark (uses currentColor). */
function EngravedCheckIcon({
  size = 17,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M4.8 12.7 L6.2 11.3 L9.9 15.0 L18.2 6.4 L19.4 7.5 L10.0 18.0 Z"
        fill="currentColor"
      />
    </svg>
  );
}

/**
 * Architectural flat-satin warm champagne-ivory checkmark seal.
 * Pure engraved checkmark icon — zero radial plastic gloss, zero green, zero text.
 */
function GuildCheckSealButton({
  disabled = false,
  onClick,
  ariaLabel,
  title,
  className = '',
}: {
  disabled?: boolean;
  onClick: () => void;
  ariaLabel: string;
  title: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      onClick={onClick}
      style={
        disabled
          ? undefined
          : {
              boxShadow:
                'inset 0 1px 0 rgba(255, 255, 255, 0.55), 0 4px 14px rgba(0, 0, 0, 0.42)',
            }
      }
      className={`pointer-events-auto w-9 h-9 rounded-full border inline-flex items-center justify-center shrink-0 select-none ${INTERACTIVE_MOTION} ${
        disabled
          ? 'bg-[#1b1510]/72 border-[#e6d5b2]/20 text-[#e6d5b2]/35 cursor-not-allowed'
          : 'bg-[#e7d3a0] border-[#f7ebd0]/65 text-[#14120d] cursor-pointer enabled:hover:bg-[#f2e2b8]'
      } ${className}`}
    >
      <EngravedCheckIcon size={17} />
    </button>
  );
}

/** Minimalist smoked-glass ghost close circle. */
function QuietCloseOrb({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`pointer-events-auto w-8 h-8 rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer border border-transparent text-white/45 hover:text-white/90 hover:bg-white/[0.08] ${INTERACTIVE_MOTION}`}
    >
      <X size={14} strokeWidth={1.75} absoluteStrokeWidth />
    </button>
  );
}

/** Compact sculpted jewel crest showing only the card's bonus gem (+ optional prestige & reserve mark) */
function CardJewelMedallion({
  card,
  isReserved,
}: {
  card: DevelopmentCard;
  isReserved: boolean;
}) {
  return (
    <div
      title={
        card.points > 0
          ? `${GEM_META[card.bonus].label}产出 +1，声望 +${card.points}`
          : `${GEM_META[card.bonus].label}永久宝石产出 +1`
      }
      className="inline-flex items-center gap-2 shrink-0 select-none"
    >
      <span className="w-8 h-8 rounded-full bg-[#130f0b] border border-[#d6b873]/42 shadow-[inset_0_2px_5px_rgba(0,0,0,0.85),0_1px_0_rgba(255,244,214,0.12)] inline-flex items-center justify-center relative">
        <GemCutIcon color={card.bonus} size={17} />
        {isReserved && (
          <Bookmark
            size={9.5}
            strokeWidth={2}
            absoluteStrokeWidth
            aria-hidden="true"
            className="absolute -bottom-1 -right-1 text-[#ecd188] fill-[#241b11]"
          />
        )}
      </span>

      {card.points > 0 && (
        <span className="font-display text-[15px] font-bold text-[#f4dfa4] tabular-nums leading-none [text-shadow:0_1px_4px_rgba(0,0,0,0.8)]">
          +{card.points}
        </span>
      )}
    </div>
  );
}

/**
 * Ceremonial centered Renaissance Royal Portrait Charter modal when clicking any Noble tile.
 * Opens with full gallery portrait artwork, museum gold double-bevel frame, +3 prestige seal,
 * live permanent-card requirement progress bars, and optional noble-visit confirmation CTA.
 */
function NobleInspectModal({
  noble,
  bonuses,
  isEligibleChoice,
  onChooseNoble,
  onClose,
}: {
  noble: NobleTile;
  bonuses: Record<GemColor, number>;
  isEligibleChoice: boolean;
  onChooseNoble: () => void;
  onClose: () => void;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let f2 = 0;
    const f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => setMounted(true));
    });
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const requirements = GEM_COLORS.map(
    (c) => [c, noble.requirements[c]] as const,
  ).filter(([, req]) => req > 0);
  const allMet = requirements.every(([c, req]) => bonuses[c] >= req);
  const artUrl = getNobleArtUrl(noble.id);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`贵族详情 ${noble.name}`}
      onClick={onClose}
      className={`fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/58 backdrop-blur-[5px] transition-opacity duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
        mounted ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-[688px] max-h-[88dvh] overflow-y-auto guild-charter rounded-[18px] px-4 py-4 sm:px-6 sm:py-5 text-[#f5ede0] overscroll-contain transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          mounted
            ? 'opacity-100 motion-safe:translate-y-0 motion-safe:scale-100'
            : 'opacity-0 motion-safe:translate-y-3 motion-safe:scale-[0.96]'
        }`}
      >
        {/* Engraved antique-brass corner filigree brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[9px] left-[9px] w-3.5 h-3.5 border-t-[1.5px] border-l-[1.5px] border-[#e2c27a]/65 rounded-tl-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[9px] right-[9px] w-3.5 h-3.5 border-t-[1.5px] border-r-[1.5px] border-[#e2c27a]/65 rounded-tr-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[9px] left-[9px] w-3.5 h-3.5 border-b-[1.5px] border-l-[1.5px] border-[#e2c27a]/65 rounded-bl-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[9px] right-[9px] w-3.5 h-3.5 border-b-[1.5px] border-r-[1.5px] border-[#e2c27a]/65 rounded-br-[2px]"
        />

        {/* Quiet top-right dismiss button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭贵族详情"
          title="关闭贵族详情"
          className={`absolute top-3 right-3 w-8 h-8 rounded-full inline-flex items-center justify-center text-[#d8ccb6]/65 hover:text-[#fff8ea] hover:bg-white/[0.09] cursor-pointer ${INTERACTIVE_MOTION}`}
        >
          <X size={15} strokeWidth={1.75} absoluteStrokeWidth />
        </button>

        <div className="flex flex-col sm:flex-row items-center gap-5">
          {/* Left: Compact Double-Beveled Oil Portrait Showcase */}
          <div className="relative shrink-0 w-[144px] sm:w-[156px]">
            <div
              style={{
                boxShadow:
                  'inset 0 1px 0 rgba(255, 248, 224, 0.55), 0 14px 32px rgba(0, 0, 0, 0.65)',
              }}
              className="rounded-[12px] p-[4px] bg-gradient-to-br from-[#f2d997] via-[#b88f42] to-[#5e4318]"
            >
              <div className="rounded-[9px] p-[3px] bg-[#17120d]">
                <div className="relative aspect-[4/5] w-full rounded-[6px] overflow-hidden border border-[#e5c982]/42 bg-[#1a140f]">
                  <img
                    src={artUrl}
                    alt={noble.name}
                    draggable={false}
                    className="w-full h-full object-cover object-top"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 shadow-[inset_0_0_20px_rgba(0,0,0,0.48)]"
                  />
                </div>
              </div>
            </div>

            {/* Sculpted Royal Prestige Medallion Seal */}
            <div
              title={`贵族声望奖励 +${noble.points}`}
              style={{
                boxShadow:
                  'inset 0 1px 0 rgba(255, 250, 232, 0.65), 0 6px 16px rgba(0, 0, 0, 0.6)',
              }}
              className="absolute -top-2.5 -left-2.5 px-2.5 py-1 rounded-full bg-gradient-to-b from-[#eed492] to-[#b88d3e] border border-[#fff2cc]/70 text-[#1a1306] inline-flex items-center gap-1 select-none"
            >
              <Crown size={12.5} strokeWidth={2} absoluteStrokeWidth />
              <span className="font-display text-[13px] font-bold leading-none tabular-nums">
                +{noble.points}
              </span>
            </div>
          </div>

          {/* Right: Horizontal Royal Charter Header + Side-by-Side Gem Card Requirements */}
          <div className="flex-1 min-w-0 w-full flex flex-col justify-between">
            <div>
              <div className="pr-8">
                <div className="text-[10px] font-medium tracking-[0.18em] uppercase text-[#e2c278]/85">
                  皇家赞助贵族
                </div>
                <div className="mt-1 flex items-baseline gap-2.5 flex-wrap">
                  <h2 className="font-display text-[21px] font-bold tracking-wide text-[#fff7e8] leading-tight">
                    {noble.name}
                  </h2>
                  <p className="text-[12.5px] text-[#cbbba0] leading-tight">
                    {noble.title}
                  </p>
                </div>
              </div>

              {/* Hairline antique-gold rule */}
              <div
                aria-hidden="true"
                className="my-2.5 h-px bg-gradient-to-r from-[#e2c278]/52 via-[#e2c278]/20 to-transparent"
              />

              {/* Requirement Section Header */}
              <div className="mb-2">
                <span className="text-[11.5px] font-medium tracking-wide text-[#e6dac4]">
                  拜访条件
                </span>
              </div>

              {/* Wide Horizontal Recessed Charter Tray: 2 or 3 Sculpted Card Plaques Side-by-Side */}
              <div
                className={`hud-tray-recess p-2.5 grid gap-2.5 ${
                  requirements.length <= 2
                    ? 'grid-cols-2'
                    : 'grid-cols-1 sm:grid-cols-3'
                }`}
              >
                {requirements.map(([color, req]) => {
                  const owned = bonuses[color];
                  const met = owned >= req;
                  const enamel = TABLETOP_CARD_ENAMEL[color];

                  return (
                    <div
                      key={color}
                      className={`rounded-[9px] px-2.5 py-2 border flex flex-col gap-2 transition-[background-color,border-color] duration-150 ${
                        met
                          ? 'bg-[#e3c888]/12 border-[#e3c888]/46'
                          : 'bg-[#110d09]/72 border-[#d6b873]/16'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        {/* Sculpted physical enameled Splendor card plaque with chip-matched gem in gold bezel */}
                        <TabletopCardPlaque color={color} variant="noble-req" />

                        <div className="min-w-0 flex-1">
                          <div className="font-display text-[12.5px] font-semibold tracking-wide text-[#f4ecdc] truncate leading-tight">
                            {GEM_META[color].label}卡
                          </div>
                          <div className="mt-1 inline-flex items-center gap-0.5 tabular-nums font-display text-[13.5px] font-bold leading-none">
                            <span
                              className={
                                met ? 'text-[#f2da95]' : 'text-[#efe7d8]'
                              }
                            >
                              {owned}
                            </span>
                            <span className="text-[11px] font-medium text-[#b5a992]/52">
                              /{req}
                            </span>
                            {met && (
                              <EngravedCheckIcon
                                size={12.5}
                                className="text-[#eed288] ml-0.5"
                              />
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Discrete physical miniature card-slot pips */}
                      <div
                        aria-label={`已收集 ${Math.min(owned, req)} / ${req} 张${GEM_META[color].label}卡`}
                        className="flex items-center gap-1.5"
                      >
                        {Array.from({ length: req }, (_, slotIdx) => {
                          const filled = slotIdx < owned;
                          return filled ? (
                            <span
                              key={slotIdx}
                              style={{
                                background: enamel.pipFill,
                                borderColor: enamel.pipBorder,
                                boxShadow:
                                  '0 1.5px 0 rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.35)',
                              }}
                              className="w-[14px] h-[18px] rounded-[3px] border inline-flex items-center justify-center"
                            >
                              <span className="w-[3px] h-[3px] rotate-45 bg-[#fff9e6]/85" />
                            </span>
                          ) : (
                            <span
                              key={slotIdx}
                              className="w-[14px] h-[18px] rounded-[3px] hud-card-slot-empty inline-flex items-center justify-center"
                            >
                              <span className="w-[3px] h-[3px] rotate-45 border border-[#c8a45d]/28" />
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Royal Patronage Status / Action Footer (only shown when actionable or already qualified) */}
            {(isEligibleChoice || allMet) && (
              <div className="mt-3 pt-2.5 border-t border-[#e6d5b2]/[0.12]">
                {isEligibleChoice ? (
                  <button
                    type="button"
                    onClick={onChooseNoble}
                    style={{
                      boxShadow:
                        'inset 0 1px 0 rgba(255, 250, 232, 0.55), 0 6px 18px rgba(0, 0, 0, 0.45)',
                    }}
                    className={`w-full py-2 rounded-[11px] bg-[#e6ca80] hover:bg-[#f0d898] border border-[#f8e9c2]/70 text-[#181207] text-[13px] font-bold tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer ${INTERACTIVE_MOTION}`}
                  >
                    <Crown size={14} strokeWidth={2} absoluteStrokeWidth />
                    <span>恭迎贵族拜访（+{noble.points} 声望）</span>
                  </button>
                ) : (
                  <div className="rounded-[10px] px-3 py-1.5 bg-[#e3c888]/16 border border-[#e3c888]/42 text-[11.5px] font-medium text-[#f4dfa4] text-center">
                    已满足全部拜访条件，本回合结束将自动亲临拜访
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const TIER_CHINESE_LABEL: Record<CardTier, string> = {
  1: '一级发展卡',
  2: '二级发展卡',
  3: '三级发展卡',
};

/**
 * Ceremonial centered Renaissance Reserved Card Inspection Modal (sibling of NobleInspectModal).
 * Displays the complete physical Splendor card face (oil painting artwork, prestige points,
 * chip-matched gold-bezel gem, original cost chips, tier pips), live discount/payment ledger,
 * quick switcher across all owned reserved cards, and direct purchase CTA.
 */
function ReservedCardInspectModal({
  card,
  owner,
  isOwnedByViewer,
  appraisalPlayer,
  canBuy,
  isHumanTurn,
  phase,
  onBuy,
  onSelectReservedCard,
  onClose,
}: {
  card: DevelopmentCard;
  owner: PlayerState;
  isOwnedByViewer: boolean;
  appraisalPlayer: PlayerState;
  canBuy: boolean;
  isHumanTurn: boolean;
  phase: TurnPhase;
  onBuy: () => void;
  onSelectReservedCard: (nextCard: DevelopmentCard) => void;
  onClose: () => void;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let f2 = 0;
    const f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => setMounted(true));
    });
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const artUrl = getCardArtUrl(card.id);
  const enamel = TABLETOP_CARD_ENAMEL[card.bonus];
  const bonuses = getPlayerBonuses(appraisalPlayer);
  const breakdown = calculateCardPayment(appraisalPlayer, card);
  const costs = GEM_COLORS.map((c) => [c, card.cost[c]] as const).filter(
    ([, amt]) => amt > 0,
  );
  const allFree = costs.every(([c]) => breakdown.effectiveCost[c] === 0);
  const isBlindReserve = isReservedCardBlind(owner, card.id);
  const switchableCards = isOwnedByViewer
    ? owner.reserved
    : owner.reserved.filter((resCard) => !isReservedCardBlind(owner, resCard.id));
  const showFooter =
    canBuy ||
    !isOwnedByViewer ||
    phase === 'DISCARD_TOKENS' ||
    phase === 'CHOOSE_NOBLE' ||
    (breakdown.canAfford && !isHumanTurn);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`预留卡牌详情 ${GEM_META[card.bonus].label}`}
      onClick={onClose}
      className={`fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/62 backdrop-blur-[5px] transition-opacity duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
        mounted ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-[564px] max-h-[88dvh] overflow-y-auto guild-charter rounded-[18px] p-4 sm:p-6 text-[#f5ede0] overscroll-contain transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          mounted
            ? 'opacity-100 motion-safe:translate-y-0 motion-safe:scale-100'
            : 'opacity-0 motion-safe:translate-y-3 motion-safe:scale-[0.96]'
        }`}
      >
        {/* Engraved antique-brass corner filigree brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[9px] left-[9px] w-3.5 h-3.5 border-t-[1.5px] border-l-[1.5px] border-[#e2c27a]/65 rounded-tl-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[9px] right-[9px] w-3.5 h-3.5 border-t-[1.5px] border-r-[1.5px] border-[#e2c27a]/65 rounded-tr-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[9px] left-[9px] w-3.5 h-3.5 border-b-[1.5px] border-l-[1.5px] border-[#e2c27a]/65 rounded-bl-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[9px] right-[9px] w-3.5 h-3.5 border-b-[1.5px] border-r-[1.5px] border-[#e2c27a]/65 rounded-br-[2px]"
        />

        {/* Quiet top-right dismiss button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭预留卡牌详情"
          title="关闭预留卡牌详情"
          className={`absolute top-3.5 right-3.5 w-8 h-8 rounded-full inline-flex items-center justify-center text-[#d8ccb6]/65 hover:text-[#fff8ea] hover:bg-white/[0.09] cursor-pointer ${INTERACTIVE_MOTION}`}
        >
          <X size={15} strokeWidth={1.75} absoluteStrokeWidth />
        </button>

        <div className="flex flex-col sm:flex-row items-center sm:items-stretch gap-5 sm:gap-6">
          {/* Left: Full 1:1 Physical Splendor Development Card Showcase */}
          <div className="relative shrink-0 w-[184px] sm:w-[196px] flex flex-col justify-center">
            <div
              style={{
                boxShadow:
                  'inset 0 1px 0 rgba(255, 248, 224, 0.55), 0 16px 36px rgba(0, 0, 0, 0.72)',
              }}
              className="rounded-[12px] p-[4px] bg-gradient-to-br from-[#f2d997] via-[#b88f42] to-[#5e4318]"
            >
              <div className="rounded-[9px] p-[3px] bg-[#17120d]">
                <div
                  style={{ background: enamel.body }}
                  className="relative aspect-[5/7] w-full rounded-[6px] overflow-hidden border border-[#e5c982]/55 flex flex-col justify-between select-none"
                >
                  {/* Full Renaissance Oil Painting Artwork (or enameled crest fallback) */}
                  {artUrl ? (
                    <>
                      <img
                        src={artUrl}
                        alt={`${GEM_META[card.bonus].label}发展卡`}
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0"
                        style={{
                          background:
                            'linear-gradient(180deg, rgba(10,8,6,0.22) 0%, rgba(10,8,6,0.04) 48%, rgba(8,6,5,0.68) 100%)',
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-[6px] rounded-[4px] border border-[#f5e1a8]/24"
                      />
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-25">
                        <GemBezelSetting
                          color={card.bonus}
                          size={72}
                          gemSize={46}
                        />
                      </div>
                    </>
                  )}

                  {/* Top Translucent Ebony Header Bar: Bold Prestige + Gold-Bezel Gem */}
                  <div className="relative z-10 h-[46px] px-3 bg-gradient-to-b from-black/74 to-black/52 border-b border-[#e5c982]/62 flex items-center justify-between">
                    <span className="font-display text-[28px] font-bold leading-none text-[#fff5dc] tabular-nums [text-shadow:0_2px_4px_rgba(0,0,0,0.92)]">
                      {card.points > 0 ? card.points : ''}
                    </span>
                    <GemBezelSetting
                      color={card.bonus}
                      size={32}
                      gemSize={21}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-[3px] left-1/2 -translate-x-1/2 w-[5px] h-[5px] rotate-45 bg-[#f0d58c] border border-[#1a1308]"
                    />
                  </div>

                  {/* Bottom Row: Authentic Card Enamel Cost Orbs (Left, stacked bottom-up 1:1) + Tier Diamonds (Right) */}
                  <div className="relative z-10 mt-auto px-2.5 pb-2.5 flex items-end justify-between gap-2">
                    <div className="flex flex-col-reverse gap-1.5">
                      {costs.map(([c, amt]) => (
                        <CardEnamelCostOrb key={c} color={c} amount={amt} />
                      ))}
                    </div>

                    <div
                      aria-label={TIER_CHINESE_LABEL[card.tier]}
                      className="flex flex-col items-center gap-1.5 pb-0.5 pr-0.5"
                    >
                      {Array.from({ length: card.tier }, (_, idx) => (
                        <span
                          key={idx}
                          className="w-[6.5px] h-[6.5px] rotate-45 bg-[#f0d58c] border border-[#241908] shadow-[0_1px_3px_rgba(0,0,0,0.88)]"
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Card Metadata, Quick Switcher, Chip Cost Ledger & Purchase Action */}
          <div className="flex-1 min-w-0 w-full flex flex-col justify-between">
            <div>
              <div className="pr-8">
                <div className="inline-flex items-center gap-2 text-[10.5px] font-medium tracking-[0.14em] text-[#e2c278]/85">
                  <span>{isOwnedByViewer ? '我的预留卡牌' : `${owner.name} 的预留卡牌`}</span>
                  {isOwnedByViewer && isBlindReserve && (
                    <span className="px-1.5 py-0.5 rounded-[4px] bg-[#e6d5b2]/[0.09] border border-[#e6d5b2]/[0.18] text-[10px] tracking-normal text-[#d9c28a]">
                      暗抽保密
                    </span>
                  )}
                </div>

                <div className="mt-2 flex items-center gap-2.5 flex-wrap">
                  <GemBezelSetting color={card.bonus} size={28} gemSize={18} />
                  <h2 className="font-display text-[20px] font-bold tracking-wide text-[#fff7e8] leading-none">
                    {GEM_META[card.bonus].label}
                  </h2>
                  {card.points > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#e3c888]/16 border border-[#e3c888]/42 font-display text-[12px] font-bold text-[#f2db99] tabular-nums leading-none">
                      +{card.points} 声望
                    </span>
                  )}
                </div>
              </div>

              {/* Multi-Reserved Card Quick Switcher when player holds 2 or 3 visible reserved cards */}
              {switchableCards.length > 1 && (
                <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                  {switchableCards.map((resCard, idx) => {
                    const active = resCard.id === card.id;
                    return (
                      <button
                        key={resCard.id}
                        type="button"
                        onClick={() => onSelectReservedCard(resCard)}
                        aria-pressed={active}
                        className={`h-[26px] px-2 rounded-[7px] border inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer ${INTERACTIVE_MOTION} ${
                          active
                            ? 'bg-[#e3c888]/20 border-[#ecd088]/75 text-[#fff4d6]'
                            : 'bg-black/32 border-[#d6b873]/22 text-[#bfb29b] hover:border-[#d6b873]/50 hover:text-[#f5ebd8]'
                        }`}
                      >
                        <GemCutIcon color={resCard.bonus} size={12.5} />
                        <span className="font-display tabular-nums">
                          {'I'.repeat(resCard.tier)}
                        </span>
                        {resCard.points > 0 && (
                          <span className="text-[#f0d894] tabular-nums">
                            +{resCard.points}
                          </span>
                        )}
                        <span className="sr-only">预留位 {idx + 1}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Hairline antique-gold rule */}
              <div
                aria-hidden="true"
                className="my-3.5 h-px bg-gradient-to-r from-[#e2c278]/52 via-[#e2c278]/20 to-transparent"
              />

              {/* Cost Ledger Header */}
              <div className="mb-2">
                <span className="text-[11.5px] font-medium tracking-wide text-[#e6dac4]">
                  购买所需费用
                </span>
              </div>

              {/* Sunken Velvet Chip Appraisal Tray */}
              <div className="hud-tray-recess p-2.5 flex flex-col gap-1.5">
                {allFree && isOwnedByViewer ? (
                  <div className="py-2 flex items-center justify-center gap-1.5 text-[12.5px] font-display font-semibold text-[#f2db99]">
                    <EngravedCheckIcon size={14} className="text-[#eed288]" />
                    <span>永久宝石卡已全额抵扣，免筹码购买</span>
                  </div>
                ) : (
                  <>
                    {costs.map(([color, origAmt]) => {
                      const bonusDiscount = Math.min(origAmt, bonuses[color]);
                      const eff = breakdown.effectiveCost[color];
                      const owned = appraisalPlayer.tokens[color];
                      const met = owned >= eff;

                      return (
                        <div
                          key={color}
                          className={`rounded-[8px] px-2.5 py-1.5 border flex items-center justify-between gap-2 ${
                            isOwnedByViewer && met
                              ? 'bg-[#e3c888]/10 border-[#e3c888]/36'
                              : 'bg-[#110d09]/72 border-[#d6b873]/16'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <TabletopGemChip color={color} size={28} />
                            <span className="text-[12.5px] font-medium text-[#f2ead9] truncate">
                              {GEM_META[color].label}筹码
                            </span>
                            {isOwnedByViewer && bonusDiscount > 0 && (
                              <span className="px-1.5 py-0.5 rounded-[4px] bg-[#e3c888]/14 border border-[#e3c888]/32 text-[10px] font-semibold text-[#efd690] tabular-nums shrink-0">
                                减免 -{bonusDiscount}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-0.5 tabular-nums font-display text-[13.5px] font-bold shrink-0">
                            {!isOwnedByViewer ? (
                              <span className="text-[#efe7d8]">×{origAmt}</span>
                            ) : eff === 0 ? (
                              <span className="inline-flex items-center gap-1 text-[11.5px] text-[#f2da95]">
                                <EngravedCheckIcon size={12.5} />
                                <span>已减免</span>
                              </span>
                            ) : (
                              <>
                                <span
                                  className={
                                    met ? 'text-[#f2da95]' : 'text-[#efe7d8]'
                                  }
                                >
                                  {owned}
                                </span>
                                <span className="text-[11px] font-medium text-[#b5a992]/52">
                                  /{eff}
                                </span>
                                {met && (
                                  <EngravedCheckIcon
                                    size={12.5}
                                    className="text-[#eed288] ml-0.5"
                                  />
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {isOwnedByViewer && breakdown.goldNeeded > 0 && (
                      <div
                        className={`mt-0.5 rounded-[8px] px-2.5 py-1.5 border flex items-center justify-between gap-2 ${
                          appraisalPlayer.tokens.gold >= breakdown.goldNeeded
                            ? 'bg-[#e3c888]/12 border-[#e3c888]/42'
                            : 'bg-[#1a130b]/82 border-[#d6b873]/24'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <TabletopGemChip color="gold" size={28} />
                          <span className="text-[12.5px] font-medium text-[#f2db99] truncate">
                            万能黄金筹码
                          </span>
                        </div>
                        <div className="flex items-center gap-0.5 tabular-nums font-display text-[13.5px] font-bold shrink-0">
                          <span
                            className={
                              appraisalPlayer.tokens.gold >= breakdown.goldNeeded
                                ? 'text-[#f2da95]'
                                : 'text-[#eba0aa]'
                            }
                          >
                            {appraisalPlayer.tokens.gold}
                          </span>
                          <span className="text-[11px] font-medium text-[#b5a992]/52">
                            /{breakdown.goldNeeded}
                          </span>
                          {appraisalPlayer.tokens.gold >= breakdown.goldNeeded && (
                            <EngravedCheckIcon
                              size={12.5}
                              className="text-[#eed288] ml-0.5"
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Footer Action CTA / Status (rendered only when actionable or opponent-owned) */}
            {showFooter && (
              <div className="mt-4 pt-3 border-t border-[#e6d5b2]/[0.12]">
                {canBuy ? (
                  <button
                    type="button"
                    onClick={onBuy}
                    style={{
                      boxShadow:
                        'inset 0 1px 0 rgba(255, 250, 232, 0.62), 0 6px 18px rgba(0, 0, 0, 0.45)',
                    }}
                    className={`w-full py-2.5 rounded-[11px] bg-gradient-to-b from-[#efd99a] via-[#dec072] to-[#c49c46] hover:from-[#f6e4b0] hover:via-[#e8cc82] hover:to-[#d1ab55] border border-[#f8e9c2]/75 text-[#181207] text-[13px] font-bold tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer ${INTERACTIVE_MOTION}`}
                  >
                    <EngravedCheckIcon size={14} />
                    <span>
                      {breakdown.goldNeeded > 0
                        ? `立即购买此卡（使用 ${breakdown.goldNeeded} 枚黄金）`
                        : '立即购买此卡'}
                    </span>
                  </button>
                ) : isOwnedByViewer ? (
                  <div className="rounded-[10px] px-3 py-2 bg-black/32 border border-[#d6b873]/22 text-[11.5px] font-medium text-[#d8ccb5] text-center">
                    {phase === 'DISCARD_TOKENS' || phase === 'CHOOSE_NOBLE'
                      ? '完成当前阶段操作后即可随时购买'
                      : '当前筹码已足够，轮到你的回合即可购买'}
                  </div>
                ) : (
                  <div className="rounded-[10px] px-3 py-2 bg-black/32 border border-[#d6b873]/22 text-[11.5px] font-medium text-[#b8ac96] text-center">
                    由 {owner.name} 预留锁定，仅该玩家本人可购买
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Compact tier deck crest for blind-reserve inspection. */
function CompactDeckCrest({
  tier,
  remaining,
}: {
  tier: CardTier;
  remaining: number;
}) {
  return (
    <div className="hud-tray-recess h-[34px] pl-2 pr-3 inline-flex items-center gap-2.5 shrink-0 select-none">
      <div
        style={{ background: DECK_BACK_BG[tier] }}
        className="relative w-[19px] h-[25px] rounded-[3px] border border-[#e3c888]/60 flex items-center justify-center shrink-0 shadow-[0_1px_4px_rgba(0,0,0,0.5)]"
      >
        <span className="font-display text-[9px] font-bold text-[#f5e6c0] tracking-wider leading-none">
          {'I'.repeat(tier)}
        </span>
      </div>

      <span
        className={`font-display text-[13px] font-bold tabular-nums leading-none ${
          remaining > 0 ? 'text-[#f2ead9]' : 'text-[#e48c98]'
        }`}
      >
        ×{remaining}
      </span>
    </div>
  );
}

/** Brushed antique-gold beveled primary purchase seal matching ReserveMedallionButton geometry */
function BuySealButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="确认购买此卡"
      title="确认购买此卡"
      onClick={onClick}
      style={{
        boxShadow:
          'inset 0 1px 0 rgba(255, 252, 236, 0.68), inset 0 -1px 0 rgba(112, 82, 24, 0.55), 0 3px 12px rgba(0, 0, 0, 0.45)',
      }}
      className={`inline-flex items-center justify-center h-[34px] rounded-[7px] border border-[#f8e7b8]/75 bg-gradient-to-b from-[#efd99a] via-[#dec072] to-[#c49c46] hover:from-[#f6e4b0] hover:via-[#e8cc82] hover:to-[#d1ab55] text-[#1a1308] shrink-0 select-none gap-1.5 px-3.5 cursor-pointer ${INTERACTIVE_MOTION}`}
    >
      <EngravedCheckIcon size={13.5} className="shrink-0 text-[#1a1308]" />
      <span className="font-display text-[12px] font-bold tracking-wider leading-none whitespace-nowrap">
        购买
      </span>
    </button>
  );
}

/** Refined Renaissance Reserve seal pill showing engraved bookmark, label & gold ducat bonus */
function ReserveMedallionButton({
  disabled,
  hasGold,
  reservedFull,
  prominent = false,
  onClick,
}: {
  disabled: boolean;
  hasGold: boolean;
  reservedFull: boolean;
  prominent?: boolean;
  onClick: () => void;
}) {
  const label = reservedFull
    ? `预留已满（最多 ${MAX_RESERVED_CARDS} 张）`
    : hasGold
      ? '预留此卡并获得 1 枚万能黄金'
      : '预留此卡';

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={label}
      title={label}
      onClick={onClick}
      style={
        !disabled && prominent
          ? {
              boxShadow:
                'inset 0 1px 0 rgba(255, 246, 218, 0.24), 0 3px 10px rgba(0, 0, 0, 0.45)',
            }
          : undefined
      }
      className={`inline-flex items-center justify-center h-[34px] rounded-[7px] border shrink-0 select-none gap-1.5 px-3 ${INTERACTIVE_MOTION} ${
        disabled
          ? 'bg-[#17120e]/70 border-[#c8a45d]/14 text-[#9e927c]/42 cursor-not-allowed'
          : prominent
            ? 'bg-gradient-to-b from-[#332719] to-[#211910] border-[#d9ba74]/58 text-[#f7edd6] cursor-pointer enabled:hover:from-[#3f301e] enabled:hover:to-[#291f14] enabled:hover:border-[#ecd088]/80'
            : 'bg-[#211912]/90 border-[#c8a45d]/36 text-[#ece2ce] cursor-pointer enabled:hover:bg-[#2d2218] enabled:hover:border-[#e2c57a]/60 enabled:hover:text-[#fff8ea]'
      }`}
    >
      <BookmarkPlus
        size={13}
        strokeWidth={1.75}
        absoluteStrokeWidth
        className={disabled ? 'shrink-0 opacity-50' : 'shrink-0 text-[#e4c67a]'}
      />
      <span className="font-display text-[12px] font-semibold tracking-wider leading-none whitespace-nowrap">
        预留
      </span>
      {hasGold && (
        <span
          className={`inline-flex items-center gap-0.5 pl-1.5 border-l border-[#d6b873]/28 text-[11px] font-semibold tabular-nums leading-none ${
            disabled ? 'opacity-40' : 'text-[#efd690]'
          }`}
        >
          <GemCutIcon color="gold" size={12} />
          <span>+1</span>
        </span>
      )}
    </button>
  );
}

export function ActionDock() {
  const game = useGameStore((s) => s.game);
  const stagedTokens = useGameStore((s) => s.stagedTokens);
  const toggleStageToken = useGameStore((s) => s.toggleStageToken);
  const removeStagedToken = useGameStore((s) => s.removeStagedToken);
  const clearStagedTokens = useGameStore((s) => s.clearStagedTokens);
  const confirmStagedTokens = useGameStore((s) => s.confirmStagedTokens);
  const discardDraft = useGameStore((s) => s.discardDraft);
  const toggleDiscardToken = useGameStore((s) => s.toggleDiscardToken);
  const confirmDiscardTokens = useGameStore((s) => s.confirmDiscardTokens);
  const inspected = useGameStore((s) => s.inspected);
  const inspectTarget = useGameStore((s) => s.inspectTarget);
  const buyBoardCard = useGameStore((s) => s.buyBoardCard);
  const buyReservedCard = useGameStore((s) => s.buyReservedCard);
  const reserveBoardCard = useGameStore((s) => s.reserveBoardCard);
  const reserveDeckCard = useGameStore((s) => s.reserveDeckCard);
  const chooseNoble = useGameStore((s) => s.chooseNoble);
  const passTurn = useGameStore((s) => s.passTurn);

  const currentPlayer = game.players[game.currentPlayerIndex];
  const primaryPlayerIndex = useGameStore(selectPrimaryPlayerIndex);
  const viewPlayer = game.players[primaryPlayerIndex] ?? currentPlayer;
  const isHumanTurn = useGameStore(selectCanLocalHumanAct);

  // Centered ceremonial inspection overlays (always viewable across ALL phases, including DISCARD_TOKENS & opponent turns)
  let centeredModal: ReactNode = null;
  if (inspected?.kind === 'noble') {
    const { noble } = inspected;
    const bonuses = getPlayerBonuses(viewPlayer);
    const isEligibleChoice =
      isHumanTurn &&
      game.phase === 'CHOOSE_NOBLE' &&
      game.eligibleNobleIds.includes(noble.id);

    centeredModal = (
      <NobleInspectModal
        key="noble-inspect-modal"
        noble={noble}
        bonuses={bonuses}
        isEligibleChoice={isEligibleChoice}
        onChooseNoble={() => chooseNoble(noble.id)}
        onClose={() => inspectTarget(null)}
      />
    );
  } else if (inspected?.kind === 'reserved') {
    const owner = game.players[inspected.playerIndex] ?? viewPlayer;
    const liveCard =
      owner.reserved.find((c) => c.id === inspected.card.id) ?? inspected.card;
    const isOwnedByViewer = inspected.playerIndex === primaryPlayerIndex;
    const isHiddenBlindCard =
      !isOwnedByViewer && isReservedCardBlind(owner, liveCard.id);
    const isMyActiveReserved =
      inspected.playerIndex === game.currentPlayerIndex;
    const appraisalPlayer = isOwnedByViewer ? viewPlayer : owner;
    const breakdown = calculateCardPayment(appraisalPlayer, liveCard);
    const canBuy =
      isHumanTurn &&
      game.phase === 'MAIN_ACTION' &&
      isMyActiveReserved &&
      breakdown.canAfford;

    if (!isHiddenBlindCard) {
      centeredModal = (
        <ReservedCardInspectModal
          key="reserved-inspect-modal"
          card={liveCard}
          owner={owner}
          isOwnedByViewer={isOwnedByViewer}
          appraisalPlayer={appraisalPlayer}
          canBuy={canBuy}
          isHumanTurn={isHumanTurn}
          phase={game.phase}
          onBuy={() => buyReservedCard(liveCard.id)}
          onSelectReservedCard={(nextCard) =>
            inspectTarget({
              kind: 'reserved',
              playerIndex: inspected.playerIndex,
              card: nextCard,
            })
          }
          onClose={() => inspectTarget(null)}
        />
      );
    }
  }

  let bottomStage: ReactNode = null;

  // 1. Discard Tokens (> 10 tokens — player must pick which tokens to return)
  if (isHumanTurn && game.phase === 'DISCARD_TOKENS') {
    const totalHeld = getTotalTokens(currentPlayer.tokens);
    const excess = totalHeld - MAX_TOKENS;
    const selectedDiscard = getTotalTokens(discardDraft);
    const isReady = selectedDiscard === excess;

    bottomStage = (
      <FloatingStage key="discard">
        <div className="hud-glass-danger pointer-events-auto rounded-[16px] p-1.5 flex flex-wrap items-center gap-2 max-w-[94vw]">
          {/* Compact held -> 10 counter */}
          <div className="h-9 px-2.5 rounded-[10px] bg-[#8f1d32]/20 border border-[#d47482]/32 inline-flex items-center gap-1.5 text-[12px] font-semibold tabular-nums leading-none shrink-0 select-none">
            <span className="text-[#f0bcc4]">{totalHeld}</span>
            <ArrowRight
              size={12}
              strokeWidth={1.75}
              absoluteStrokeWidth
              className="text-[#cfc5b2]/45"
            />
            <span className="text-[#f0ebe0]">{MAX_TOKENS}</span>
            <span
              aria-hidden="true"
              className="w-px h-3 bg-white/[0.14] mx-0.5"
            />
            <span className={isReady ? 'text-[#e2c57a]' : 'text-[#cfc5b2]/65'}>
              {selectedDiscard}/{excess}
            </span>
          </div>

          <HairlineDivider />

          {/* Interactive owned token circles */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {TOKEN_COLORS.map((color) => {
              const owned = currentPlayer.tokens[color];
              if (owned === 0) return null;
              const picked = discardDraft[color] ?? 0;
              const canAdd = picked < owned && selectedDiscard < excess;

              return (
                <div
                  key={color}
                  className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-full border transition-[background-color,border-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                    picked > 0
                      ? 'bg-[#8f1d32]/22 border-[#d47482]/45'
                      : 'bg-white/[0.04] border-white/[0.08]'
                  }`}
                >
                  <button
                    type="button"
                    aria-label={`减少归还${GEM_META[color].label}`}
                    disabled={picked === 0}
                    onClick={() => toggleDiscardToken(color, -1)}
                    className={`w-5 h-5 rounded-full inline-flex items-center justify-center bg-white/[0.07] text-[#efe7d6] hover:bg-white/[0.15] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed ${INTERACTIVE_MOTION}`}
                  >
                    <Minus size={11} strokeWidth={2} absoluteStrokeWidth />
                  </button>

                  <button
                    type="button"
                    disabled={!canAdd}
                    onClick={() => toggleDiscardToken(color, 1)}
                    title={`${GEM_META[color].label}（点击归还 1 枚）`}
                    aria-label={`归还 1 枚${GEM_META[color].label}`}
                    className={`relative inline-flex items-center justify-center cursor-pointer disabled:cursor-default ${INTERACTIVE_MOTION}`}
                  >
                    <DiscardVenetianChip color={color} value={owned - picked} />
                    {picked > 0 && (
                      <span className="absolute -top-2 -right-2 px-1 rounded-full bg-[#8f1d32] border border-[#e09aa6]/45 text-[#faf3f4] text-[9px] font-bold leading-[13px] tabular-nums shadow-[0_2px_6px_rgba(0,0,0,0.55)] pointer-events-none">
                        -{picked}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label={`增加归还${GEM_META[color].label}`}
                    disabled={!canAdd}
                    onClick={() => toggleDiscardToken(color, 1)}
                    className={`w-5 h-5 rounded-full inline-flex items-center justify-center bg-white/[0.07] text-[#efe7d6] hover:bg-white/[0.15] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed ${INTERACTIVE_MOTION}`}
                  >
                    <Plus size={11} strokeWidth={2} absoluteStrokeWidth />
                  </button>
                </div>
              );
            })}
          </div>

          <GuildCheckSealButton
            disabled={!isReady}
            ariaLabel="确认归还多余筹码"
            title="确认归还"
            onClick={confirmDiscardTokens}
            className="ml-auto"
          />
        </div>
      </FloatingStage>
    );
  } else if (isHumanTurn && game.phase === 'CHOOSE_NOBLE') {
    // 2. Choose Noble (>= 2 eligible nobles)
    const eligible = game.nobles.filter((n) =>
      game.eligibleNobleIds.includes(n.id),
    );

    bottomStage = (
      <FloatingStage key="noble">
        <ActionPlinth active>
          <div
            title="选择拜访贵族"
            className="w-8 h-8 rounded-full bg-[#130f0b] border border-[#e3c888]/48 flex items-center justify-center shrink-0 text-[#edd086]"
          >
            <Crown size={15} strokeWidth={1.7} absoluteStrokeWidth />
          </div>

          <HairlineDivider />

          <div className="flex items-center gap-1.5 flex-wrap">
            {eligible.map((noble) => (
              <button
                key={noble.id}
                type="button"
                onClick={() => chooseNoble(noble.id)}
                className={`h-[34px] pl-3 pr-2.5 rounded-[7px] bg-[#211912]/90 border border-[#d6b873]/40 hover:border-[#ecd088]/75 hover:bg-[#2f2318] inline-flex items-center gap-2.5 text-left cursor-pointer ${INTERACTIVE_MOTION}`}
              >
                <span className="font-display text-[13px] font-semibold text-[#f3eee3] whitespace-nowrap">
                  {noble.name}
                </span>
                <span className="px-1.5 py-0.5 rounded-full bg-[#e3c888]/16 border border-[#e3c888]/38 font-display text-[11px] font-bold text-[#f0d896] tabular-nums leading-none">
                  +{noble.points}
                </span>
              </button>
            ))}
          </div>
        </ActionPlinth>
      </FloatingStage>
    );
  } else {
    // 3. Staged Tokens — Unified Smoked-Glass Floating Pill + Matte-Satin Confirm Checkmark
    const stagedEntries = GEM_COLORS.map(
      (c) => [c, stagedTokens[c] ?? 0] as const,
    ).filter(([, n]) => n > 0);

    if (isHumanTurn && game.phase === 'MAIN_ACTION' && stagedEntries.length > 0) {
      const validation = validateTakeTokens(game, stagedTokens);
      const isDouble = stagedEntries.length === 1 && stagedEntries[0][1] === 2;
      const doubleColor = isDouble ? stagedEntries[0][0] : null;

      const availableDistinct = getAvailableGemColorsCount(game.bank);
      const requiredDistinct = Math.max(1, Math.min(3, availableDistinct));
      const slotCount = Math.max(requiredDistinct, stagedEntries.length);

      const singleColor =
        !isDouble && stagedEntries.length === 1 ? stagedEntries[0][0] : null;
      const canDoubleSingle =
        singleColor !== null && game.bank[singleColor] >= 4;

      bottomStage = (
        <FloatingStage key="staged">
          <ActionPlinth active={validation.valid} className="gap-2 py-1.5 px-3">
            {isDouble && doubleColor ? (
              /* Paired 2-of-a-kind recessed gem wells (click either to decrement 2 -> 1) */
              <div className="flex items-center gap-1.5">
                {[0, 1].map((idx) => (
                  <FloatingOrbEntrance key={`${doubleColor}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => removeStagedToken(doubleColor)}
                      title={`减少 1 枚${GEM_META[doubleColor].label}`}
                      aria-label={`减少 1 枚${GEM_META[doubleColor].label}`}
                      style={getStagedWellStyle(doubleColor)}
                      className={`group relative w-9 h-9 rounded-full border border-[#d6b873]/24 hover:border-[#e5c983]/55 flex items-center justify-center cursor-pointer ${INTERACTIVE_MOTION}`}
                    >
                      <GemCutIcon color={doubleColor} size={20} />
                      <span
                        aria-hidden="true"
                        className="opacity-0 group-hover:opacity-100 absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#151817] border border-white/25 text-white/90 flex items-center justify-center transition-opacity duration-150"
                      >
                        <X size={8.5} strokeWidth={2.2} absoluteStrokeWidth />
                      </span>
                    </button>
                  </FloatingOrbEntrance>
                ))}
              </div>
            ) : (
              /* Minimal recessed dark circular wells + subtle dashed empty sockets */
              <div className="flex items-center gap-1.5">
                {Array.from({ length: slotCount }, (_, idx) => {
                  const entry = stagedEntries[idx];

                  if (entry) {
                    const [color] = entry;
                    const showDoubleOrb =
                      idx === 0 && singleColor !== null && canDoubleSingle;

                    return (
                      <div key={color} className="flex items-center gap-1.5">
                        <FloatingOrbEntrance>
                          <button
                            type="button"
                            onClick={() => removeStagedToken(color)}
                            title={`移除${GEM_META[color].label}`}
                            aria-label={`移除${GEM_META[color].label}`}
                            style={getStagedWellStyle(color)}
                            className={`group relative w-9 h-9 rounded-full border border-[#d6b873]/24 hover:border-[#e5c983]/55 flex items-center justify-center cursor-pointer ${INTERACTIVE_MOTION}`}
                          >
                            <GemCutIcon color={color} size={20} />
                            <span
                              aria-hidden="true"
                              className="opacity-0 group-hover:opacity-100 absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#151817] border border-white/25 text-white/90 flex items-center justify-center transition-opacity duration-150"
                            >
                              <X
                                size={8.5}
                                strokeWidth={2.2}
                                absoluteStrokeWidth
                              />
                            </span>
                          </button>
                        </FloatingOrbEntrance>

                        {showDoubleOrb && (
                          <FloatingOrbEntrance>
                            <button
                              type="button"
                              onClick={() => toggleStageToken(singleColor)}
                              title={`双拿 2 枚${GEM_META[singleColor].label}`}
                              aria-label={`双拿 2 枚${GEM_META[singleColor].label}`}
                              className={`w-8 h-8 rounded-full bg-[#241c14] border border-[#d6b873]/30 hover:bg-[#32261a] hover:border-[#e5c983]/58 inline-flex items-center justify-center text-[11px] font-semibold tracking-tight text-[#efe8d8] tabular-nums cursor-pointer ${INTERACTIVE_MOTION}`}
                            >
                              ×2
                            </button>
                          </FloatingOrbEntrance>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`empty-${idx}`}
                      aria-hidden="true"
                      className="w-9 h-9 rounded-full hud-poker-chip-empty"
                    />
                  );
                })}
              </div>
            )}

            <HairlineDivider />

            {/* Matte-satin champagne checkmark seal + minimalist close button */}
            <div className="flex items-center gap-1.5">
              <GuildCheckSealButton
                disabled={!validation.valid}
                onClick={confirmStagedTokens}
                ariaLabel="确认拿取筹码"
                title={
                  validation.valid
                    ? '拿取所选筹码'
                    : (validation.reason ?? '请继续选择筹码')
                }
              />
              <QuietCloseOrb label="清空已选筹码" onClick={clearStagedTokens} />
            </div>
          </ActionPlinth>
        </FloatingStage>
      );
    } else if (inspected?.kind === 'deck') {
      const remaining = game.decks[inspected.tier].length;
      const canRes = isHumanTurn && canPlayerReserve(game) && remaining > 0;

      bottomStage = (
        <FloatingStage key="deck">
          <ActionPlinth active={canRes}>
            <CompactDeckCrest tier={inspected.tier} remaining={remaining} />

            <HairlineDivider />

            <div className="flex items-center gap-1.5">
              <ReserveMedallionButton
                disabled={!canRes}
                hasGold={game.bank.gold > 0}
                reservedFull={
                  currentPlayer.reserved.length >= MAX_RESERVED_CARDS
                }
                prominent={canRes}
                onClick={() => reserveDeckCard(inspected.tier)}
              />

              <QuietCloseOrb
                label="关闭"
                onClick={() => inspectTarget(null)}
              />
            </div>
          </ActionPlinth>
        </FloatingStage>
      );
    } else if (inspected?.kind === 'board') {
      const card = inspected.card;
      const appraisalPlayer = isHumanTurn ? currentPlayer : viewPlayer;
      const breakdown = calculateCardPayment(appraisalPlayer, card);
      const canBuy =
        isHumanTurn && game.phase === 'MAIN_ACTION' && breakdown.canAfford;
      const canRes = isHumanTurn && canPlayerReserve(game);

      const costs = GEM_COLORS.map((c) => [c, card.cost[c]] as const).filter(
        ([, amt]) => amt > 0,
      );
      const allFree = costs.every(([c]) => breakdown.effectiveCost[c] === 0);

      bottomStage = (
        <FloatingStage key="board-card">
          <ActionPlinth active={canBuy}>
            {/* Left: Sculpted Jewel Bonus Crest (+ Prestige Points) — zero redundant tutorial copy */}
            <CardJewelMedallion card={card} isReserved={false} />

            <HairlineDivider />

            {/* Center: Sunken Velvet Cost Ledger (zero prose like "还差 X 枚", zero duplicate digits) */}
            <div className="hud-tray-recess px-2.5 py-1.5 flex items-center gap-2.5 flex-wrap select-none">
              {allFree ? (
                <span className="inline-flex items-center gap-1.5 px-1 text-[12px] font-display font-semibold tracking-wider text-[#f2db99]">
                  <EngravedCheckIcon size={13} className="text-[#eed288]" />
                  <span>免筹码</span>
                </span>
              ) : breakdown.canAfford ? (
                /* Buyable right now: show the exact Venetian ceramic chips (+ gold ducat) being spent */
                <>
                  {costs.map(([c, origAmt]) => {
                    const eff = breakdown.effectiveCost[c];
                    const spend = breakdown.payment[c];

                    if (eff === 0) {
                      return (
                        <span
                          key={c}
                          title={`${GEM_META[c].label}：原需 ${origAmt}，已由永久宝石卡全额减免`}
                          className="inline-flex items-center gap-1 opacity-75"
                        >
                          <GemCutIcon color={c} size={14} />
                          <EngravedCheckIcon
                            size={11.5}
                            className="text-[#e8ce86]"
                          />
                        </span>
                      );
                    }

                    if (spend === 0) return null;

                    return (
                      <span
                        key={c}
                        title={`支付 ${spend} 枚${GEM_META[c].label}筹码`}
                        className="inline-flex items-center"
                      >
                        <DiscardVenetianChip color={c} value={spend} />
                      </span>
                    );
                  })}

                  {breakdown.goldNeeded > 0 && (
                    <span
                      title={`支付 ${breakdown.goldNeeded} 枚万能黄金补足`}
                      className="inline-flex items-center gap-1 pl-1.5 border-l border-[#d6b873]/26"
                    >
                      <DiscardVenetianChip
                        color="gold"
                        value={breakdown.goldNeeded}
                      />
                    </span>
                  )}
                </>
              ) : (
                /* Not yet affordable: calm inlaid jewel icon + single clean owned/required fraction */
                <>
                  {costs.map(([c, origAmt]) => {
                    const eff = breakdown.effectiveCost[c];
                    const owned = appraisalPlayer.tokens[c];

                    if (eff === 0) {
                      return (
                        <span
                          key={c}
                          title={`${GEM_META[c].label}：原需 ${origAmt}，已由永久宝石卡全额减免`}
                          className="inline-flex items-center gap-1 opacity-80"
                        >
                          <GemCutIcon color={c} size={14} />
                          <EngravedCheckIcon
                            size={11.5}
                            className="text-[#e8ce86]"
                          />
                        </span>
                      );
                    }

                    const met = owned >= eff;
                    return (
                      <span
                        key={c}
                        title={`${GEM_META[c].label}筹码：持有 ${owned} / 需 ${eff}`}
                        className="inline-flex items-center gap-1.5 tabular-nums leading-none"
                      >
                        <span className="w-[22px] h-[22px] rounded-full bg-[#1a140e] border border-[#c8a45d]/28 shadow-[inset_0_1px_3px_rgba(0,0,0,0.85)] inline-flex items-center justify-center shrink-0">
                          <GemCutIcon color={c} size={13} />
                        </span>
                        <span className="font-display text-[12.5px] font-semibold tracking-tight">
                          <span
                            className={
                              met ? 'text-[#efd690]' : 'text-[#cbbba2]'
                            }
                          >
                            {owned}
                          </span>
                          <span className="text-[#7c705d] mx-[1px]">/</span>
                          <span
                            className={
                              met ? 'text-[#efd690]/85' : 'text-[#9e917c]'
                            }
                          >
                            {eff}
                          </span>
                        </span>
                        {met && (
                          <EngravedCheckIcon
                            size={11}
                            className="text-[#e8ce86] -ml-0.5"
                          />
                        )}
                      </span>
                    );
                  })}
                </>
              )}
            </div>

            <HairlineDivider />

            {/* Right: Purposeful Guild Seals (hide dead disabled buy button when unbuyable) */}
            <div className="flex items-center gap-2 ml-auto">
              {canBuy && (
                <BuySealButton
                  onClick={() =>
                    buyBoardCard(inspected.tier, inspected.slotIndex)
                  }
                />
              )}

              <ReserveMedallionButton
                disabled={!canRes}
                hasGold={game.bank.gold > 0}
                reservedFull={
                  currentPlayer.reserved.length >= MAX_RESERVED_CARDS
                }
                prominent={!canBuy && canRes}
                onClick={() =>
                  reserveBoardCard(inspected.tier, inspected.slotIndex)
                }
              />

              <QuietCloseOrb
                label="关闭"
                onClick={() => inspectTarget(null)}
              />
            </div>
          </ActionPlinth>
        </FloatingStage>
      );
    } else if (
      isHumanTurn &&
      game.phase === 'MAIN_ACTION' &&
      !hasAnyLegalMainAction(game)
    ) {
      // 5. Rare Deadlock Pass Action
      bottomStage = (
        <FloatingStage key="pass">
          <button
            type="button"
            onClick={passTurn}
            className={`hud-glass-elevated pointer-events-auto inline-flex items-center gap-2 h-10 pl-3.5 pr-4 rounded-full text-[12px] font-medium text-[#f0ebe0] hover:bg-white/[0.10] cursor-pointer ${INTERACTIVE_MOTION}`}
          >
            <Hourglass
              size={14}
              strokeWidth={1.7}
              absoluteStrokeWidth
              className="text-[#e2c57a]"
            />
            <span>跳过回合</span>
          </button>
        </FloatingStage>
      );
    }
  }

  if (!bottomStage && !centeredModal) return null;

  return (
    <>
      {bottomStage}
      {centeredModal}
    </>
  );
}
