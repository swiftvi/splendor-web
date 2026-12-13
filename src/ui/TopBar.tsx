import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Compass,
  Crown,
  Feather,
  Globe,
  Home,
  Lock,
  Mic,
  MicOff,
  RotateCcw,
  User,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  CardTier,
  GEM_COLORS,
  GEM_META,
  GemColor,
  MAX_RESERVED_CARDS,
  MAX_TOKENS,
  PlayerState,
  TokenColor,
  getPlayerBonuses,
  getPlayerPoints,
  getTotalTokens,
  isReservedCardBlind,
} from '../game-core';
import {
  DockImpactEvent,
  selectIsLocalPassAndPlay,
  useGameStore,
} from '../store/useGameStore';
import { useDeviceLayout } from '../utils/device';
import { MobileTopBar } from './MobileHud';
import { AudioControllerButton } from './AudioController';
import { QualityControllerButton } from './QualityController';
import {
  AcquiredNoblesMiniStrip,
  NobleSeatArrivalCallout,
  useActiveDockImpacts,
} from './CelebrationOverlay';
import { GemCutIcon, TabletopCardPlaque } from './GemBadge';
import {
  formatLatencyMs,
  getLatencyDotClass,
  getLatencyToneClass,
} from './latencyFormat';
import { OnlineUsersButton } from './OnlineUsersPopover';
import { PlayerAvatar } from './PlayerAvatar';
import { TurnTimerBadge, TurnTimerProgressBar } from './TurnTimer';
import { VoiceControllerButton } from './VoiceController';

const TOOLBAR_BUTTON_MOTION =
  'transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

/** Unified Antique Venetian Enamel & Porcelain Card Palette (matches PlayerDock) */
const VENETIAN_CARD_STYLES: Record<
  GemColor,
  { bg: string; border: string; headerBg: string }
> = {
  white: {
    bg: 'linear-gradient(158deg, #647387 0%, #374354 55%, #1a222e 100%)',
    border: 'rgba(214, 184, 115, 0.56)',
    headerBg: 'rgba(241, 244, 248, 0.14)',
  },
  blue: {
    bg: 'linear-gradient(158deg, #27519c 0%, #16336b 55%, #0a1938 100%)',
    border: 'rgba(214, 184, 115, 0.56)',
    headerBg: 'rgba(130, 175, 245, 0.18)',
  },
  green: {
    bg: 'linear-gradient(158deg, #186e4b 0%, #0d452f 55%, #062116 100%)',
    border: 'rgba(214, 184, 115, 0.56)',
    headerBg: 'rgba(116, 206, 165, 0.17)',
  },
  red: {
    bg: 'linear-gradient(158deg, #942136 0%, #5b1120 55%, #2b060e 100%)',
    border: 'rgba(214, 184, 115, 0.56)',
    headerBg: 'rgba(232, 134, 152, 0.18)',
  },
  black: {
    bg: 'linear-gradient(158deg, #4b425b 0%, #2a2436 55%, #130f1a 100%)',
    border: 'rgba(214, 184, 115, 0.52)',
    headerBg: 'rgba(196, 184, 218, 0.15)',
  },
};

/** Unified Antique Venetian Porcelain & Ducat Ceramic Chip Palette */
const VENETIAN_CHIP_STYLES: Record<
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

const RESERVE_TIER_BACK: Record<CardTier, { bg: string; dot: string }> = {
  1: {
    bg: 'linear-gradient(160deg, #16543c 0%, #0a261b 100%)',
    dot: '#93c8ad',
  },
  2: {
    bg: 'linear-gradient(160deg, #7c5321 0%, #36210a 100%)',
    dot: '#dfc280',
  },
  3: {
    bg: 'linear-gradient(160deg, #223c73 0%, #0e1a36 100%)',
    dot: '#96b4e2',
  },
};

/** Builds N discrete prestige ticks along a radius-26.2 circle inside 72x72 viewBox */
function buildSideCrestTicks(winningPoints: number): string[] {
  const count = Math.max(5, Math.min(30, winningPoints));
  const step = 360 / count;
  const gap = Math.min(3.4, step * 0.16);
  const r = 26.2;
  const cx = 36;
  const cy = 36;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  return Array.from({ length: count }, (_, i) => {
    const startDeg = -90 + i * step + gap;
    const endDeg = -90 + (i + 1) * step - gap;
    const x1 = cx + r * Math.cos(rad(startDeg));
    const y1 = cy + r * Math.sin(rad(startDeg));
    const x2 = cx + r * Math.cos(rad(endDeg));
    const y2 = cy + r * Math.sin(rad(endDeg));
    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  });
}

/** Identical miniature stacked-poker-chips SVG icon shared with PlayerDock */
function StackedChipsIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <ellipse
        cx="8"
        cy="11.6"
        rx="5.5"
        ry="2.2"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <ellipse
        cx="8"
        cy="8.3"
        rx="5.5"
        ry="2.2"
        fill="currentColor"
        fillOpacity="0.34"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <ellipse
        cx="8"
        cy="5"
        rx="5.5"
        ry="2.2"
        fill="currentColor"
        fillOpacity="0.48"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <line
        x1="6"
        y1="5"
        x2="10"
        y2="5"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
    </svg>
  );
}

/** Delicate bookmark-lock watermark matching PlayerDock's empty reserve card pockets */
function ReservePocketWatermark() {
  return (
    <svg
      width="11"
      height="13"
      viewBox="0 0 16 18"
      fill="none"
      aria-hidden="true"
      className="text-[#c8a45d]/32"
    >
      <path
        d="M3.2 2.2C3.2 1.65 3.65 1.2 4.2 1.2H11.8C12.35 1.2 12.8 1.65 12.8 2.2V15.6L8 12.7L3.2 15.6V2.2Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path
        d="M6.4 6.6V5.6C6.4 4.72 7.12 4 8 4C8.88 4 9.6 4.72 9.6 5.6V6.6"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinecap="round"
      />
      <rect
        x="5.6"
        y="6.6"
        width="4.8"
        height="3.4"
        rx="0.9"
        stroke="currentColor"
        strokeWidth="1.15"
      />
    </svg>
  );
}

/** Compact Octagonal Cast-Bronze Prestige Shield (exact sibling of PlayerDock's crest) */
function SidePrestigeCrest({
  points,
  winningPoints,
  active,
  impact,
}: {
  points: number;
  winningPoints: number;
  active: boolean;
  impact: DockImpactEvent | null;
}) {
  const uid = useId();
  const isWinning = points >= winningPoints;
  const isNobleImpact = impact?.kind === 'noble';
  const sideTicks = useMemo(
    () => buildSideCrestTicks(winningPoints),
    [winningPoints],
  );

  return (
    <div
      className="relative w-[48px] h-[48px] flex items-center justify-center shrink-0 select-none"
      title={`声望 ${points} / ${winningPoints}`}
    >
      {impact && (
        <div
          key={impact.id}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <span className="absolute inset-0 rounded-full border-2 border-[#f4dc98]/85 shadow-[0_0_18px_rgba(244,218,140,0.65)] hud-crest-ring-a" />
          {isNobleImpact && (
            <span className="absolute inset-[-3px] rounded-full border border-[#e3b954]/80 shadow-[0_0_24px_rgba(232,188,84,0.6)] hud-crest-ring-b" />
          )}
          {!isNobleImpact && (
            <span className="absolute -top-4 left-1/2 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#1a1309]/92 border border-[#f2d892]/75 font-display text-[11.5px] font-extrabold text-[#fae7ad] tabular-nums shadow-[0_3px_10px_rgba(0,0,0,0.75)] whitespace-nowrap hud-floating-gain">
              <span>+{impact.points}</span>
            </span>
          )}
        </div>
      )}

      <div
        key={impact ? `side-pulse-${impact.id}` : 'side-steady'}
        className={`relative w-full h-full flex items-center justify-center ${
          impact ? 'hud-crest-pulse' : ''
        }`}
      >
        <svg
        width="48"
        height="48"
        viewBox="0 0 72 72"
        fill="none"
        className="absolute inset-0 w-full h-full overflow-visible drop-shadow-[0_4px_10px_rgba(0,0,0,0.82)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`${uid}-bezel`} x1="12%" y1="4%" x2="88%" y2="96%">
            <stop offset="0%" stopColor={active ? '#e8d092' : '#c6a55f'} />
            <stop offset="35%" stopColor="#936f32" />
            <stop offset="70%" stopColor="#493516" />
            <stop offset="100%" stopColor={active ? '#d6b873' : '#7e612c'} />
          </linearGradient>
          <radialGradient id={`${uid}-core`} cx="38%" cy="26%" r="72%">
            <stop offset="0%" stopColor={active ? '#2d2316' : '#201a14'} />
            <stop offset="56%" stopColor="#14110e" />
            <stop offset="100%" stopColor="#0a0807" />
          </radialGradient>
          <linearGradient id={`${uid}-tick`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f2e2b4" />
            <stop offset="52%" stopColor="#d6b262" />
            <stop offset="100%" stopColor="#a97a29" />
          </linearGradient>
        </defs>

        <polygon
          points="22.8,2.2 49.2,2.2 69.8,22.8 69.8,49.2 49.2,69.8 22.8,69.8 2.2,49.2 2.2,22.8"
          fill="#15120d"
          stroke={`url(#${uid}-bezel)`}
          strokeWidth={active ? '2.2' : '1.6'}
          strokeLinejoin="round"
        />
        <polygon
          points="24.2,5 47.8,5 67,24.2 67,47.8 47.8,67 24.2,67 5,47.8 5,24.2"
          fill="none"
          stroke="rgba(228, 197, 126, 0.24)"
          strokeWidth="0.85"
          strokeLinejoin="round"
        />
        <circle
          cx="36"
          cy="36"
          r="29.6"
          fill={`url(#${uid}-core)`}
          stroke="rgba(200, 164, 93, 0.34)"
          strokeWidth="1"
        />
        {sideTicks.map((d, idx) => {
          const lit = idx < points;
          return (
            <path
              key={idx}
              d={d}
              stroke={lit ? `url(#${uid}-tick)` : 'rgba(200, 164, 93, 0.17)'}
              strokeWidth={lit ? '2.8' : '1.4'}
              strokeLinecap="round"
            />
          );
        })}
      </svg>

      <span
        className={`relative z-10 font-display text-[20px] font-bold leading-none tabular-nums [text-shadow:0_2px_6px_rgba(0,0,0,0.92)] ${
          isWinning
            ? 'text-[#f8e7b5]'
            : active
              ? 'text-[#f2dfb0]'
              : 'text-[#e8decb]'
        }`}
      >
        {points}
      </span>
      </div>
    </div>
  );
}

/**
 * Chamfered ebony-velvet & hammered antique-brass architectural console frame
 * docked flush to the Left or Right edge — exact 90-degree architectural sibling of PlayerDock.
 */
function SideStageArchitecturalFrame({
  side,
  active,
}: {
  side: 'left' | 'right';
  active: boolean;
}) {
  const isLeft = side === 'left';
  const railColor = active
    ? 'rgba(214, 184, 115, 0.72)'
    : 'rgba(184, 152, 92, 0.36)';
  const innerFiligree = active
    ? 'rgba(226, 197, 122, 0.28)'
    : 'rgba(184, 152, 92, 0.14)';

  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 pointer-events-none ${
        isLeft
          ? active
            ? 'hud-wing-shadow-left-active'
            : 'hud-wing-shadow-left'
          : active
            ? 'hud-wing-shadow-right-active'
            : 'hud-wing-shadow-right'
      }`}
    >
      {/* Chamfered ebony-velvet plinth body + smooth active turn glow crossfade */}
      <div
        className={`absolute inset-0 ${
          isLeft ? 'hud-wing-plinth-left' : 'hud-wing-plinth-right'
        }`}
      />
      <div
        className={`absolute inset-0 ${
          isLeft ? 'hud-wing-plinth-left-active' : 'hud-wing-plinth-right-active'
        } ${active ? 'opacity-100' : 'opacity-0'}`}
      />

      {/* Inward front vertical hammered antique-brass rail facing the walnut table */}
      <div
        className={`absolute top-[18px] bottom-[18px] w-[1.5px] hud-stage-ornament ${
          isLeft ? 'right-0' : 'left-0'
        }`}
        style={{
          background: active
            ? 'linear-gradient(180deg, rgba(184,152,92,0.52) 0%, #d6b873 24%, #ead5a0 50%, #d6b873 76%, rgba(184,152,92,0.52) 100%)'
            : 'linear-gradient(180deg, rgba(184,152,92,0.24) 0%, rgba(200,164,93,0.46) 50%, rgba(184,152,92,0.24) 100%)',
        }}
      />
      <div
        className={`absolute top-[22px] bottom-[22px] w-px hud-stage-ornament ${
          isLeft ? 'right-[4.5px]' : 'left-[4.5px]'
        }`}
        style={{ background: innerFiligree }}
      />

      {/* Top & bottom horizontal antique-brass rails fading gently to the outer bezel */}
      <div
        className={`absolute top-0 h-[1.5px] ${
          isLeft ? 'left-0 right-[18px]' : 'left-[18px] right-0'
        }`}
        style={{
          background: isLeft
            ? `linear-gradient(90deg, rgba(184,152,92,0.14) 0%, ${railColor} 100%)`
            : `linear-gradient(270deg, rgba(184,152,92,0.14) 0%, ${railColor} 100%)`,
        }}
      />
      <div
        className={`absolute bottom-0 h-[1.5px] ${
          isLeft ? 'left-0 right-[18px]' : 'left-[18px] right-0'
        }`}
        style={{
          background: isLeft
            ? `linear-gradient(90deg, rgba(184,152,92,0.14) 0%, ${railColor} 100%)`
            : `linear-gradient(270deg, rgba(184,152,92,0.14) 0%, ${railColor} 100%)`,
        }}
      />

      {/* Precision 45-degree chamfered brass corner moldings + rivets on inward top & bottom corners */}
      <svg
        width="22"
        height="22"
        viewBox="0 0 22 22"
        fill="none"
        className={`absolute top-0 ${isLeft ? 'right-0 -scale-x-100' : 'left-0'}`}
      >
        <path
          d="M 0.75 18.2 L 18.2 0.75"
          stroke={railColor}
          strokeWidth="1.6"
          strokeLinecap="square"
        />
        <path
          d="M 4.5 20.5 L 4.5 19.2 L 19.2 4.5 L 20.5 4.5"
          stroke={innerFiligree}
          strokeWidth="0.9"
        />
        <circle
          cx="11.5"
          cy="11.5"
          r="1.4"
          fill={active ? '#dec17d' : '#80673a'}
        />
      </svg>

      <svg
        width="22"
        height="22"
        viewBox="0 0 22 22"
        fill="none"
        className={`absolute bottom-0 ${
          isLeft ? 'right-0 -scale-x-100 -scale-y-100' : 'left-0 -scale-y-100'
        }`}
      >
        <path
          d="M 0.75 18.2 L 18.2 0.75"
          stroke={railColor}
          strokeWidth="1.6"
          strokeLinecap="square"
        />
        <path
          d="M 4.5 20.5 L 4.5 19.2 L 19.2 4.5 L 20.5 4.5"
          stroke={innerFiligree}
          strokeWidth="0.9"
        />
        <circle
          cx="11.5"
          cy="11.5"
          r="1.4"
          fill={active ? '#dec17d' : '#80673a'}
        />
      </svg>

      {/* Center inward-facing diamond brass clasp pointing straight at the walnut table */}
      <div
        className={`absolute top-1/2 -translate-y-1/2 flex flex-col items-center gap-1 ${
          isLeft ? '-right-[4px]' : '-left-[4px]'
        }`}
      >
        <span
          className="h-5 w-[1.5px] rounded-full hud-stage-ornament"
          style={{
            background: active
              ? 'linear-gradient(180deg, transparent, #d6b873)'
              : 'linear-gradient(180deg, transparent, rgba(184,152,92,0.36))',
          }}
        />
        <span
          className={`w-[7px] h-[7px] rotate-45 border hud-stage-ornament ${
            active
              ? 'bg-[#e5c983] border-[#261a08] shadow-[0_0_9px_rgba(226,197,122,0.68)]'
              : 'bg-[#261f17] border-[#b8985c]/50'
          }`}
        />
        <span
          className="h-5 w-[1.5px] rounded-full hud-stage-ornament"
          style={{
            background: active
              ? 'linear-gradient(180deg, #d6b873, transparent)'
              : 'linear-gradient(180deg, rgba(184,152,92,0.36), transparent)',
          }}
        />
      </div>
    </div>
  );
}

/** Sculpted horizontal Renaissance brass diamond divider (90-deg twin of PlayerDock's pillar divider) */
function HorizontalBrassDivider() {
  return (
    <div
      aria-hidden="true"
      className="relative flex items-center justify-center w-full h-[6px] my-2.5"
    >
      <span className="h-px w-full bg-gradient-to-r from-transparent via-[#c8a45d]/42 to-transparent" />
      <span className="absolute w-[4.5px] h-[4.5px] rotate-45 bg-[#d6b365]/75 border border-[#14100a]" />
    </div>
  );
}

/** Tactile miniature sculpted Venetian ceramic poker chip (or antique reeded gold ducat) */
function MiniVenetianChip({
  color,
  count,
  sizeClass,
  title,
}: {
  color: TokenColor;
  count: number;
  sizeClass: string;
  title?: string;
}) {
  const chip = VENETIAN_CHIP_STYLES[color];
  return (
    <span
      title={title}
      style={{
        background: chip.rimPattern,
        boxShadow:
          '0 1.5px 0 rgba(0, 0, 0, 0.82), 0 3px 6px rgba(0, 0, 0, 0.62), inset 0 0.5px 0.5px rgba(255, 250, 238, 0.34)',
      }}
      className={`${sizeClass} rounded-full p-[2px] inline-flex items-center justify-center shrink-0`}
    >
      <span
        style={{
          background: chip.coreBg,
          borderColor: chip.innerBorder,
          color: chip.text,
          textShadow: chip.textShadow,
        }}
        className="w-full h-full rounded-full border inline-flex items-center justify-center text-[10px] font-bold leading-none tabular-nums"
      >
        {count}
      </span>
    </span>
  );
}

/** Shared smoked-glass popover listing an opponent's reserved cards (official rule: board reserves public, deck blind-draws hidden) */
function ReservedCardsPopover({
  player,
  playerIndex,
  positionClass,
  transformOrigin,
  onSelectCard,
}: {
  player: PlayerState;
  playerIndex: number;
  positionClass: string;
  transformOrigin: string;
  onSelectCard: (card: PlayerState['reserved'][number]) => void;
}) {
  return (
    <div
      role="dialog"
      aria-label={`${player.name}的预留卡牌`}
      style={{ transformOrigin }}
      className={`hud-glass-elevated absolute z-40 w-[252px] rounded-[16px] p-1.5 overscroll-contain ${positionClass}`}
    >
      <div className="flex items-center justify-between px-2.5 pt-1.5 pb-2">
        <span className="text-[11.5px] font-medium text-[#efe7d6] truncate">
          {player.name} 预留卡牌
        </span>
        <span className="text-[10.5px] font-medium text-[#e2c57a] tabular-nums shrink-0">
          {player.reserved.length}/{MAX_RESERVED_CARDS}
        </span>
      </div>

      <div className="flex flex-col gap-1">
        {player.reserved.map((card) => {
          const blind = isReservedCardBlind(player, card.id);
          if (blind) {
            const tierVisual = RESERVE_TIER_BACK[card.tier];
            return (
              <div
                key={card.id}
                aria-label={`${card.tier} 阶暗抽预留卡（仅本人可见）`}
                className="rounded-[10px] bg-white/[0.03] border border-[#e6d5b2]/[0.08] px-2.5 py-2 flex items-center justify-between gap-2 select-none"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    style={{
                      background: tierVisual.bg,
                      boxShadow:
                        'inset 0 1px 0 rgba(255, 248, 230, 0.22), 0 2px 5px rgba(0, 0, 0, 0.62)',
                    }}
                    className="w-[26px] h-[34px] rounded-[4px] border border-[#d9be78]/58 flex flex-col items-center justify-center gap-[2px] shrink-0"
                  >
                    <span className="font-display text-[9.5px] font-bold text-[#f3e3ba] leading-none tracking-wider">
                      {'I'.repeat(card.tier)}
                    </span>
                    <Lock size={9} strokeWidth={2} className="text-[#e2c57a]/80" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[12px] font-medium text-[#e6dac4] leading-tight">
                      {card.tier} 阶暗抽
                    </div>
                    <div className="text-[10px] text-[#9b907d] mt-0.5 leading-none">
                      牌库盲抽保密
                    </div>
                  </div>
                </div>
                <Lock
                  size={12}
                  strokeWidth={1.8}
                  absoluteStrokeWidth
                  className="text-[#a89a82]/65 shrink-0"
                />
              </div>
            );
          }

          const cardCosts = GEM_COLORS.map(
            (c) => [c, card.cost[c]] as const,
          ).filter(([, amt]) => amt > 0);

          return (
            <button
              key={card.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectCard(card);
              }}
              title={`点击查看 ${player.name} 的公开预留卡详情`}
              className={`w-full rounded-[10px] bg-white/[0.04] hover:bg-white/[0.08] border border-[#e6d5b2]/[0.08] hover:border-[#e2c278]/45 px-2.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer ${TOOLBAR_BUTTON_MOTION}`}
              data-player-index={playerIndex}
            >
              <div className="flex items-center gap-2 shrink-0">
                <TabletopCardPlaque
                  color={card.bonus}
                  tier={card.tier}
                  points={card.points}
                  variant="reserved-crest"
                />

                {card.points > 0 ? (
                  <span className="font-display text-[13px] font-bold text-[#e8d094] tabular-nums leading-none">
                    +{card.points}
                  </span>
                ) : (
                  <span className="text-[10.5px] text-[#cfc5b2]/38 leading-none">
                    0分
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 flex-wrap justify-end">
                {cardCosts.map(([c, amt]) => (
                  <MiniVenetianChip
                    key={c}
                    color={c}
                    count={amt}
                    sizeClass="w-[19px] h-[19px]"
                    title={`${GEM_META[c].label} ${amt}`}
                  />
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function useDismissiblePopover(
  isOpen: boolean,
  setIsOpen: (next: boolean) => void,
  hasItems: boolean,
) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hasItems && isOpen) {
      setIsOpen(false);
    }
  }, [hasItems, isOpen, setIsOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, setIsOpen]);

  return ref;
}

interface OpponentOnlineMeta {
  connected: boolean;
  latencyMs: number | null;
  voiceJoined: boolean;
  voiceSelfMuted: boolean;
  voiceLocallyMuted: boolean;
  voiceSpeaking: boolean;
}

function OpponentVoiceBadge({ meta }: { meta?: OpponentOnlineMeta }) {
  if (!meta) return null;
  if (meta.voiceLocallyMuted) {
    return (
      <span
        title="已闭麦此玩家"
        className="inline-flex items-center text-[#ea8e9a] shrink-0"
      >
        <VolumeX size={10} strokeWidth={2} absoluteStrokeWidth />
      </span>
    );
  }
  if (!meta.voiceJoined) return null;
  if (meta.voiceSelfMuted) {
    return (
      <span
        title="对方已闭麦"
        className="inline-flex items-center text-[#b7a98d]/72 shrink-0"
      >
        <MicOff size={10} strokeWidth={1.9} absoluteStrokeWidth />
      </span>
    );
  }
  return (
    <span
      title={meta.voiceSpeaking ? '正在说话' : '已开启语音'}
      className={`inline-flex items-center shrink-0 ${
        meta.voiceSpeaking
          ? 'text-[#7ff0b8] drop-shadow-[0_0_5px_rgba(107,240,175,0.85)]'
          : 'text-[#6be0a6]/80'
      }`}
    >
      <Mic size={10} strokeWidth={2} absoluteStrokeWidth />
    </span>
  );
}

/**
 * Slim inline horizontal opponent plaque used for the Top-Center seat (2p / 4p)
 * and as a responsive fallback on 16:10 / narrow viewports.
 */
function OpponentTopPlaque({
  player,
  playerIndex,
  winningPoints,
  isCurrent,
  compact,
  onlineState,
  onInspectPlayer,
}: {
  player: PlayerState;
  playerIndex: number;
  winningPoints: number;
  isCurrent: boolean;
  compact: boolean;
  onlineState?: OpponentOnlineMeta;
  onInspectPlayer: () => void;
}) {
  const points = getPlayerPoints(player);
  const bonuses = getPlayerBonuses(player);
  const totalTokens = getTotalTokens(player.tokens);
  const [reserveOpen, setReserveOpen] = useState(false);
  const reservePopoverRef = useDismissiblePopover(
    reserveOpen,
    setReserveOpen,
    player.reserved.length > 0,
  );
  const activeImpacts = useActiveDockImpacts(player.id);
  const latestPrestigeImpact =
    [...activeImpacts]
      .reverse()
      .find((item) => item.kind === 'noble' || item.points > 0) ?? null;
  const latestNobleImpact =
    [...activeImpacts].reverse().find((item) => item.kind === 'noble') ?? null;

  const cardSize = compact ? 'w-[17px] h-[17px]' : 'w-[18px] h-[18px]';
  const chipSize = compact ? 'w-[17px] h-[17px]' : 'w-[18px] h-[18px]';
  const isOverLimit = totalTokens > MAX_TOKENS;

  return (
    <div
      ref={reservePopoverRef}
      data-player-seat={player.id}
      data-seat-edge="top"
      role="button"
      tabIndex={0}
      aria-label={`查看 ${player.name} 详情`}
      title={`点击查看 ${player.name} 的资产与详情`}
      onClick={onInspectPlayer}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onInspectPlayer();
        }
      }}
      className={`pointer-events-auto relative flex items-center rounded-[12px] shrink-0 cursor-pointer hover:border-[#e2c57a]/55 hover:bg-white/[0.04] transition-[background-color,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
        compact ? 'gap-1.5 px-2 py-1' : 'gap-2 px-2.5 py-1'
      } ${isCurrent ? 'hud-glass-active' : 'hud-glass'}`}
    >
      {/* Live opponent thinking countdown bar along bottom hairline */}
      <TurnTimerProgressBar
        seatIndex={playerIndex}
        className="bottom-0 left-2.5 right-2.5 h-[2px] rounded-full z-10"
      />
      {/* Expanding 24k coronation halo when a noble lands on this top seat */}
      {latestNobleImpact && (
        <span
          key={`top-flash-${latestNobleImpact.id}`}
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[2px] rounded-[13px] border border-[#f5dc92]/90 hud-noble-seat-flash"
        />
      )}
      {latestNobleImpact && (
        <NobleSeatArrivalCallout
          impact={latestNobleImpact}
          positionClass="top-full mt-2 left-1/2 -translate-x-1/2"
        />
      )}

      {/* Left: Framed Renaissance Oil Portrait + Prestige Score + Identity */}
      <div className="flex items-center gap-2 shrink-0 select-none">
        <PlayerAvatar
          playerIndex={playerIndex}
          name={player.name}
          active={isCurrent}
          size={compact ? 30 : 34}
        />

        <div
          key={
            latestPrestigeImpact
              ? `top-pt-${latestPrestigeImpact.id}`
              : 'top-pt-steady'
          }
          data-player-noble-target={player.id}
          data-seat-edge="top"
          title={`声望 ${points} / ${winningPoints}`}
          className={`relative flex flex-col items-center justify-center min-w-[20px] ${
            latestPrestigeImpact ? 'hud-crest-pulse' : ''
          }`}
        >
          {latestPrestigeImpact && latestPrestigeImpact.kind !== 'noble' && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-5 left-1/2 px-1.5 py-0.5 rounded-full bg-[#1a1309]/92 border border-[#f2d892]/75 font-display text-[10.5px] font-extrabold text-[#fae7ad] tabular-nums whitespace-nowrap shadow-[0_3px_10px_rgba(0,0,0,0.8)] hud-floating-gain"
            >
              +{latestPrestigeImpact.points}
            </span>
          )}
          <span
            className={`font-display font-bold leading-none tabular-nums ${
              compact ? 'text-[16px]' : 'text-[17px]'
            } ${isCurrent ? 'text-[#e8d094]' : 'text-[#f2ead9]'}`}
          >
            {points}
          </span>
          <span className="text-[8.5px] text-[#cfc5b2]/38 leading-none tabular-nums mt-0.5">
            /{winningPoints}
          </span>
        </div>

        <div className={`flex flex-col ${compact ? 'min-w-[46px]' : 'min-w-[60px]'}`}>
          <div className="flex items-center gap-1">
            {player.type === 'ai' ? (
              <Feather
                size={10.5}
                strokeWidth={1.65}
                absoluteStrokeWidth
                className={`shrink-0 ${
                  isCurrent ? 'text-[#e2c57a]' : 'text-[#cfc5b2]/50'
                }`}
              />
            ) : (
              <User
                size={10.5}
                strokeWidth={1.65}
                absoluteStrokeWidth
                className="text-[#d6b873] shrink-0"
              />
            )}
            <span
              className={`font-display text-[11.5px] font-semibold truncate leading-none ${
                compact ? 'max-w-[52px]' : 'max-w-[82px]'
              } ${isCurrent ? 'text-[#f8f0dc]' : 'text-[#dfd5c3]'}`}
            >
              {player.name}
            </span>
            {isCurrent && <TurnTimerBadge seatIndex={playerIndex} size="xs" />}
            <OpponentVoiceBadge meta={onlineState} />
          </div>

          <div className="flex items-center gap-2 mt-1 text-[10px] leading-none tabular-nums whitespace-nowrap">
            <span
              title={`持有筹码 ${totalTokens} / ${MAX_TOKENS}`}
              className={`inline-flex items-center gap-1 ${
                isOverLimit
                  ? 'text-[#e48c98] font-semibold'
                  : totalTokens > 0
                    ? 'text-[#d4cab5] font-medium'
                    : 'text-[#cfc5b2]/45'
              }`}
            >
              <StackedChipsIcon
                className={
                  isOverLimit
                    ? 'text-[#e48c98]'
                    : totalTokens > 0
                      ? 'text-[#d6b873]'
                      : 'text-[#c8a45d]/55'
                }
              />
              <span>
                {totalTokens}
                <span className="text-[#cfc5b2]/32">/{MAX_TOKENS}</span>
              </span>
            </span>

            {player.nobles.length > 0 && (
              <AcquiredNoblesMiniStrip nobles={player.nobles} size={16} />
            )}

            {onlineState && player.type === 'human' && (
              onlineState.connected ? (
                <span
                  title={`玩家网络延迟 ${formatLatencyMs(onlineState.latencyMs)}`}
                  className={`inline-flex items-center gap-0.5 text-[9.5px] font-semibold tabular-nums ${getLatencyToneClass(onlineState.latencyMs)}`}
                >
                  <Wifi size={9.5} strokeWidth={1.9} absoluteStrokeWidth />
                  <span>{formatLatencyMs(onlineState.latencyMs)}</span>
                </span>
              ) : (
                <span
                  title="玩家当前离线"
                  className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-[#ea8e9a]"
                >
                  <WifiOff size={9.5} strokeWidth={1.9} absoluteStrokeWidth />
                  <span>离线</span>
                </span>
              )
            )}
          </div>
        </div>
      </div>

      {/* Hairline divider */}
      <span
        aria-hidden="true"
        className="h-6 w-px bg-[#e6d5b2]/[0.14] shrink-0"
      />

      {/* Center: Tactile Miniature Splendor Piece Pairs */}
      <div
        className={`flex items-center select-none ${
          compact ? 'gap-[3px]' : 'gap-1'
        }`}
      >
        {GEM_COLORS.map((color) => {
          const bonus = bonuses[color];
          const tok = player.tokens[color];
          const cardStyle = VENETIAN_CARD_STYLES[color];

          return (
            <div
              key={color}
              title={`${GEM_META[color].label}：永久宝石卡 ${bonus} 张，持有筹码 ${tok} 枚`}
              aria-label={`${GEM_META[color].label}：永久宝石卡 ${bonus} 张，持有筹码 ${tok} 枚`}
              className="flex flex-col items-center gap-[2.5px]"
            >
              {bonus > 0 ? (
                <span
                  style={{
                    background: cardStyle.bg,
                    borderColor: cardStyle.border,
                    boxShadow:
                      'inset 0 1px 0 rgba(255, 248, 232, 0.24), 0 1px 3px rgba(0, 0, 0, 0.52)',
                  }}
                  className={`${cardSize} rounded-[4px] border inline-flex items-center justify-center font-display text-[10.5px] font-bold leading-none tabular-nums text-[#faf4e6] [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]`}
                >
                  {bonus}
                </span>
              ) : (
                <span
                  className={`${cardSize} rounded-[4px] hud-card-slot-empty inline-flex items-center justify-center`}
                >
                  <GemCutIcon color={color} size={10} className="opacity-55" />
                </span>
              )}

              {tok > 0 ? (
                <MiniVenetianChip
                  color={color}
                  count={tok}
                  sizeClass={chipSize}
                />
              ) : (
                <span
                  className={`${chipSize} rounded-full hud-poker-chip-empty inline-flex items-center justify-center text-[8.5px] text-[#bdb29c]/35 tabular-nums`}
                >
                  0
                </span>
              )}
            </div>
          );
        })}

        {/* Gold Bullion Column */}
        <div
          title={`万能黄金筹码 ${player.tokens.gold} 枚`}
          aria-label={`万能黄金筹码 ${player.tokens.gold} 枚`}
          className="flex flex-col items-center gap-[2.5px] ml-0.5"
        >
          <span
            className={`${cardSize} inline-flex items-center justify-center`}
          >
            <GemCutIcon
              color="gold"
              size={11.5}
              className={
                player.tokens.gold > 0
                  ? 'opacity-95'
                  : 'opacity-45 saturate-[0.8]'
              }
            />
          </span>

          {player.tokens.gold > 0 ? (
            <MiniVenetianChip
              color="gold"
              count={player.tokens.gold}
              sizeClass={chipSize}
            />
          ) : (
            <span
              className={`${chipSize} rounded-full hud-poker-chip-empty inline-flex items-center justify-center text-[8.5px] text-[#bdb29c]/35 tabular-nums`}
            >
              0
            </span>
          )}
        </div>
      </div>

      {/* Hairline divider */}
      <span
        aria-hidden="true"
        className="h-6 w-px bg-[#e6d5b2]/[0.14] shrink-0"
      />

      {/* Right: 3 Miniature Reserved Card Slots */}
      <button
        type="button"
        disabled={player.reserved.length === 0}
        onClick={(e) => {
          e.stopPropagation();
          setReserveOpen((v) => !v);
        }}
        aria-expanded={player.reserved.length > 0 ? reserveOpen : undefined}
        aria-label={
          player.reserved.length > 0
            ? `查看 ${player.name} 的 ${player.reserved.length} 张预留卡牌`
            : `${player.name} 暂无预留卡牌`
        }
        title={
          player.reserved.length > 0
            ? `已预留 ${player.reserved.length}/${MAX_RESERVED_CARDS} 张卡牌（点击查看）`
            : `已预留 0/${MAX_RESERVED_CARDS} 张卡牌`
        }
        className={`flex flex-col items-center justify-center rounded-[8px] px-1 py-0.5 shrink-0 select-none ${TOOLBAR_BUTTON_MOTION} ${
          player.reserved.length > 0
            ? reserveOpen
              ? 'bg-white/[0.10] cursor-pointer'
              : 'hover:bg-white/[0.06] cursor-pointer'
            : 'cursor-default'
        }`}
      >
        <div className="flex items-center gap-[3px]">
          {Array.from({ length: MAX_RESERVED_CARDS }, (_, slotIdx) => {
            const card = player.reserved[slotIdx];
            if (!card) {
              return (
                <span
                  key={slotIdx}
                  aria-hidden="true"
                  className="w-[10px] h-[14px] rounded-[2.5px] hud-card-slot-empty"
                />
              );
            }

            const tierVisual = RESERVE_TIER_BACK[card.tier];
            return (
              <span
                key={card.id}
                aria-hidden="true"
                style={{
                  background: tierVisual.bg,
                  boxShadow:
                    'inset 0 1px 0 rgba(255, 248, 230, 0.2), 0 1px 3px rgba(0, 0, 0, 0.58)',
                }}
                className="w-[10px] h-[14px] rounded-[2.5px] border border-[#d9be78]/58 flex flex-col items-center justify-center gap-[1.5px]"
              >
                {Array.from({ length: card.tier }, (_, dotIdx) => (
                  <span
                    key={dotIdx}
                    style={{ backgroundColor: tierVisual.dot }}
                    className="w-[2.5px] h-[2.5px] rounded-full"
                  />
                ))}
              </span>
            );
          })}
        </div>

        <span
          className={`mt-0.5 text-[9px] leading-none tabular-nums font-medium ${
            player.reserved.length > 0 ? 'text-[#e2c57a]' : 'text-[#cfc5b2]/38'
          }`}
        >
          {player.reserved.length}/{MAX_RESERVED_CARDS}
        </span>
      </button>

      {reserveOpen && player.reserved.length > 0 && (
        <ReservedCardsPopover
          player={player}
          playerIndex={playerIndex}
          positionClass="right-0 top-full mt-2"
          transformOrigin="top right"
          onSelectCard={(card) => {
            setReserveOpen(false);
            useGameStore.getState().inspectTarget({
              kind: 'reserved',
              playerIndex,
              card,
            });
          }}
        />
      )}
    </div>
  );
}

/**
 * Heirloom Edge-Docked Left/Right Merchant Console — exact architectural sibling of PlayerDock.
 * Docked flush to the left or right viewport edge, chamfered in hammered antique brass facing
 * inward toward the walnut gaming table, with an octagonal 15-tick cast-bronze Prestige Shield,
 * Renaissance oil portrait, sunken walnut-leather gem & chip rack, circular gold bullion well,
 * and bookmark-watermarked reserve card pockets.
 */
function OpponentSideConsole({
  player,
  playerIndex,
  winningPoints,
  isCurrent,
  side,
  onlineState,
  onInspectPlayer,
}: {
  player: PlayerState;
  playerIndex: number;
  winningPoints: number;
  isCurrent: boolean;
  side: 'left' | 'right';
  onlineState?: OpponentOnlineMeta;
  onInspectPlayer: () => void;
}) {
  const isLeft = side === 'left';
  const points = getPlayerPoints(player);
  const bonuses = getPlayerBonuses(player);
  const totalTokens = getTotalTokens(player.tokens);
  const isOverLimit = totalTokens > MAX_TOKENS;
  const isTokenWarn = !isOverLimit && totalTokens >= 9;
  const [reserveOpen, setReserveOpen] = useState(false);
  const reservePopoverRef = useDismissiblePopover(
    reserveOpen,
    setReserveOpen,
    player.reserved.length > 0,
  );
  const activeImpacts = useActiveDockImpacts(player.id);
  const latestPrestigeImpact =
    [...activeImpacts]
      .reverse()
      .find((item) => item.kind === 'noble' || item.points > 0) ?? null;
  const latestNobleImpact =
    [...activeImpacts].reverse().find((item) => item.kind === 'noble') ?? null;

  return (
    <div
      ref={reservePopoverRef}
      data-player-seat={player.id}
      data-seat-edge={side}
      role="button"
      tabIndex={0}
      aria-label={`查看 ${player.name} 详情`}
      title={`点击查看 ${player.name} 的资产与详情`}
      onClick={onInspectPlayer}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onInspectPlayer();
        }
      }}
      style={{ width: 'clamp(198px, calc(50vw - 65.8vh), 248px)' }}
      className={`pointer-events-auto relative select-none py-4 cursor-pointer group ${
        isLeft ? 'pl-3 pr-4.5' : 'pl-4.5 pr-3'
      }`}
    >
      {/* Chamfered ebony-velvet & hammered antique-brass architectural console frame */}
      <SideStageArchitecturalFrame side={side} active={isCurrent} />

      {/* Live opponent thinking countdown bar along top brass rail */}
      <TurnTimerProgressBar
        seatIndex={playerIndex}
        className="top-0 left-4 right-4 h-[2.5px] rounded-full z-20"
      />

      {/* Expanding 24k coronation halo + royal arrival pill when a noble lands on this side seat */}
      {latestNobleImpact && (
        <span
          key={`side-flash-${latestNobleImpact.id}`}
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-[2px] border border-[#f5dc92]/90 z-20 hud-noble-seat-flash ${
            isLeft ? 'rounded-r-[16px]' : 'rounded-l-[16px]'
          }`}
        />
      )}
      {latestNobleImpact && (
        <NobleSeatArrivalCallout
          impact={latestNobleImpact}
          positionClass={
            isLeft ? 'left-full ml-2.5 top-4' : 'right-full mr-2.5 top-4'
          }
        />
      )}

      <div className="relative z-10 flex flex-col">
        {/* Zone 1: Mirrored Portrait Medallion + Octagonal Cast-Bronze Prestige Shield */}
        <div
          className={`flex items-center justify-between gap-2 ${
            isLeft ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
          {/* Outer side: Renaissance Portrait Medallion */}
          <PlayerAvatar
            playerIndex={playerIndex}
            name={player.name}
            active={isCurrent}
            size={46}
          />

          {/* Center-stacked Merchant Name + Iconic Token Tally */}
          <div
            className={`flex-1 min-w-0 flex flex-col ${
              isLeft ? 'items-start text-left' : 'items-end text-right'
            }`}
          >
            <div
              className={`flex items-center gap-1 max-w-full ${
                isLeft ? 'flex-row' : 'flex-row-reverse'
              }`}
            >
              <span
                title={player.name}
                className={`font-display text-[13px] font-bold tracking-wide truncate leading-tight ${
                  isCurrent ? 'text-[#fbf3e1]' : 'text-[#e5dac6]'
                }`}
              >
                {player.name}
              </span>
              {isCurrent && <TurnTimerBadge seatIndex={playerIndex} size="sm" />}
              <OpponentVoiceBadge meta={onlineState} />
            </div>

            <div
              className={`mt-1.5 flex items-center gap-2 text-[11px] leading-none tabular-nums ${
                isLeft ? 'flex-row' : 'flex-row-reverse'
              }`}
            >
              <span
                title={`持有筹码 ${totalTokens} / ${MAX_TOKENS}`}
                className={`inline-flex items-center gap-1 font-semibold ${
                  isOverLimit
                    ? 'text-[#e48c98]'
                    : isTokenWarn
                      ? 'text-[#e2c57a]'
                      : totalTokens > 0
                        ? 'text-[#dfd5c1]'
                        : 'text-[#bdb29c]/65'
                }`}
              >
                <StackedChipsIcon
                  className={
                    isOverLimit
                      ? 'text-[#e48c98]'
                      : isTokenWarn
                        ? 'text-[#e2c57a]'
                        : 'text-[#c8a45d]'
                  }
                />
                <span>
                  {totalTokens}
                  <span className="text-[#8d8372]">/{MAX_TOKENS}</span>
                </span>
              </span>

              {player.nobles.length > 0 && (
                <AcquiredNoblesMiniStrip nobles={player.nobles} size={17} />
              )}

              {onlineState && player.type === 'human' && (
                onlineState.connected ? (
                  <span
                    title={`玩家网络延迟 ${formatLatencyMs(onlineState.latencyMs)}`}
                    className={`inline-flex items-center gap-0.5 text-[10px] font-semibold tabular-nums ${getLatencyToneClass(onlineState.latencyMs)}`}
                  >
                    <Wifi size={10} strokeWidth={1.85} absoluteStrokeWidth />
                    <span>{formatLatencyMs(onlineState.latencyMs)}</span>
                  </span>
                ) : (
                  <span
                    title="玩家当前离线"
                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#ea8e9a]"
                  >
                    <WifiOff size={10} strokeWidth={1.85} absoluteStrokeWidth />
                    <span>离线</span>
                  </span>
                )
              )}
            </div>
          </div>

          {/* Inward corner (facing the walnut table): Octagonal Cast-Bronze Prestige Shield */}
          <div
            data-player-noble-target={player.id}
            data-seat-edge={side}
            className="shrink-0"
          >
            <SidePrestigeCrest
              points={points}
              winningPoints={winningPoints}
              active={isCurrent}
              impact={latestPrestigeImpact}
            />
          </div>
        </div>

        <HorizontalBrassDivider />

        {/* Zone 2: Sunken Walnut-Leather Velvet Tray (exact sibling of PlayerDock Zone 2) */}
        <div className="hud-tray-recess px-[7px] py-[8px]">
          <div className="grid grid-cols-5 gap-1 justify-items-center">
            {GEM_COLORS.map((color) => {
              const bonus = bonuses[color];
              const tok = player.tokens[color];
              const gemImpact =
                [...activeImpacts]
                  .reverse()
                  .find((item) => item.kind === 'card' && item.bonus === color) ??
                null;

              return (
                <div
                  key={gemImpact ? `${color}-${gemImpact.id}` : color}
                  title={`${GEM_META[color].label}：永久宝石卡 ${bonus} 张，持有筹码 ${tok} 枚`}
                  aria-label={`${GEM_META[color].label}：永久宝石卡 ${bonus} 张，持有筹码 ${tok} 枚`}
                  className={`relative flex flex-col items-center ${
                    gemImpact ? 'hud-gem-impact' : ''
                  }`}
                >
                  {/* Miniature vertical beveled Splendor development card slot */}
                  {bonus > 0 ? (
                    <TabletopCardPlaque
                      color={color}
                      count={bonus}
                      variant="side-slot"
                    />
                  ) : (
                    <div className="hud-card-slot-empty w-[28px] h-[34px] rounded-[4.5px] flex flex-col overflow-hidden">
                      <div className="w-full h-[12px] px-[2.5px] flex items-center justify-end bg-white/[0.03] border-b border-[#c8a45d]/[0.12]">
                        <GemCutIcon
                          color={color}
                          size={9.5}
                          className="opacity-70"
                        />
                      </div>
                      <div className="flex-1 flex items-center justify-center">
                        <span className="font-display text-[10.5px] font-semibold leading-none tabular-nums text-[#8d8372]/55">
                          0
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Sculpted Ceramic Poker Chip tucked right under the card edge (matches PlayerDock) */}
                  <div className="-mt-[6px] relative z-10">
                    {tok > 0 ? (
                      <MiniVenetianChip
                        color={color}
                        count={tok}
                        sizeClass="w-[22px] h-[22px]"
                      />
                    ) : (
                      <span className="hud-poker-chip-empty w-[22px] h-[22px] rounded-full inline-flex items-center justify-center text-[9.5px] font-medium tabular-nums text-[#9c907b]/52">
                        0
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <HorizontalBrassDivider />

        {/* Zone 3: Circular Gold Bullion Cradle + 3 Recessed Bookmark-Lock Reserve Pockets */}
        <div
          className={`flex items-center justify-between gap-2 ${
            isLeft ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
          {/* Circular Gold Bullion Cradle matching PlayerDock's GoldBullionWell */}
          <div
            title={`万能黄金筹码 ${player.tokens.gold} 枚`}
            aria-label={`万能黄金筹码 ${player.tokens.gold} 枚`}
            className="hud-gold-well w-[34px] h-[34px] rounded-full p-[3px] flex items-center justify-center shrink-0"
          >
            {player.tokens.gold > 0 ? (
              <MiniVenetianChip
                color="gold"
                count={player.tokens.gold}
                sizeClass="w-full h-full"
              />
            ) : (
              <span className="hud-gold-medallion-empty w-full h-full rounded-full inline-flex items-center justify-center gap-0.5 text-[10px] font-semibold tabular-nums text-[#8e826d]/68">
                0
              </span>
            )}
          </div>

          {/* 3 Recessed Reserve Card Pockets matching PlayerDock Zone 3 */}
          <button
            type="button"
            disabled={player.reserved.length === 0}
            onClick={(e) => {
              e.stopPropagation();
              setReserveOpen((v) => !v);
            }}
            aria-expanded={player.reserved.length > 0 ? reserveOpen : undefined}
            aria-label={
              player.reserved.length > 0
                ? `查看 ${player.name} 的 ${player.reserved.length} 张预留卡牌`
                : `${player.name} 暂无预留卡牌`
            }
            title={
              player.reserved.length > 0
                ? `已预留 ${player.reserved.length}/${MAX_RESERVED_CARDS} 张卡牌（点击查看）`
                : `已预留 0/${MAX_RESERVED_CARDS} 张卡牌`
            }
            className={`inline-flex items-center gap-2 rounded-[9px] px-1.5 py-1 shrink-0 ${TOOLBAR_BUTTON_MOTION} ${
              player.reserved.length > 0
                ? reserveOpen
                  ? 'bg-white/[0.10] cursor-pointer'
                  : 'hover:bg-white/[0.06] cursor-pointer'
                : 'cursor-default'
            }`}
          >
            <div className="flex items-center gap-[5px]">
              {Array.from({ length: MAX_RESERVED_CARDS }, (_, slotIdx) => {
                const card = player.reserved[slotIdx];
                if (!card) {
                  return (
                    <span
                      key={slotIdx}
                      aria-hidden="true"
                      className="hud-card-slot-empty w-[22px] h-[30px] rounded-[4px] inline-flex items-center justify-center"
                    >
                      <ReservePocketWatermark />
                    </span>
                  );
                }
                const tierVisual = RESERVE_TIER_BACK[card.tier];
                return (
                  <span
                    key={card.id}
                    aria-hidden="true"
                    style={{
                      background: tierVisual.bg,
                      boxShadow:
                        'inset 0 1px 0 rgba(255, 248, 230, 0.28), 0 2px 6px rgba(0, 0, 0, 0.65)',
                    }}
                    className="w-[22px] h-[30px] rounded-[4px] border border-[#e5c982]/68 flex flex-col items-center justify-center gap-[2px]"
                  >
                    {Array.from({ length: card.tier }, (_, dotIdx) => (
                      <span
                        key={dotIdx}
                        style={{ backgroundColor: tierVisual.dot }}
                        className="w-[3.5px] h-[3.5px] rounded-full"
                      />
                    ))}
                  </span>
                );
              })}
            </div>
            <span
              className={`text-[10.5px] leading-none tabular-nums font-semibold ${
                player.reserved.length > 0
                  ? 'text-[#edd289]'
                  : 'text-[#8d8372]/72'
              }`}
            >
              {player.reserved.length}/{MAX_RESERVED_CARDS}
            </span>
          </button>
        </div>
      </div>

      {/* Inward-Opening Reserved Cards Popover (never clips outside screen edge) */}
      {reserveOpen && player.reserved.length > 0 && (
        <ReservedCardsPopover
          player={player}
          playerIndex={playerIndex}
          positionClass={
            isLeft
              ? 'left-full ml-3 top-1/2 -translate-y-1/2'
              : 'right-full mr-3 top-1/2 -translate-y-1/2'
          }
          transformOrigin={isLeft ? 'left center' : 'right center'}
          onSelectCard={(card) => {
            setReserveOpen(false);
            useGameStore.getState().inspectTarget({
              kind: 'reserved',
              playerIndex,
              card,
            });
          }}
        />
      )}
    </div>
  );
}

const CAMERA_LABELS = {
  classic: '经典',
  top: '俯视',
  dramatic: '低角',
};

/** Isolated camera preset button so switching views never re-renders the entire TopBar + side wings */
function CameraPresetButton() {
  const cameraPreset = useGameStore((s) => s.cameraPreset);
  const cycleCameraPreset = useGameStore((s) => s.cycleCameraPreset);
  return (
    <button
      type="button"
      onClick={cycleCameraPreset}
      title={`切换视角（当前：${CAMERA_LABELS[cameraPreset]}）`}
      aria-label={`切换视角，当前${CAMERA_LABELS[cameraPreset]}`}
      className={`h-8 pl-2.5 pr-3 rounded-full inline-flex items-center gap-1.5 text-[11.5px] font-medium tracking-wide text-[#cfc5b2] hover:text-[#f6efe0] hover:bg-white/[0.08] cursor-pointer whitespace-nowrap ${TOOLBAR_BUTTON_MOTION}`}
    >
      <Compass
        size={14}
        strokeWidth={1.65}
        absoluteStrokeWidth
        className="shrink-0"
      />
      <span className="hidden xl:inline">{CAMERA_LABELS[cameraPreset]}</span>
    </button>
  );
}

export function TopBar({ primaryPlayerIndex }: { primaryPlayerIndex: number }) {
  const { isMobile } = useDeviceLayout();
  if (isMobile) {
    return <MobileTopBar primaryPlayerIndex={primaryPlayerIndex} />;
  }
  return <DesktopTopBar primaryPlayerIndex={primaryPlayerIndex} />;
}

function DesktopTopBar({ primaryPlayerIndex }: { primaryPlayerIndex: number }) {
  const game = useGameStore((s) => s.game);
  const connectionMode = useGameStore((s) => s.connectionMode);
  const room = useGameStore((s) => s.room);
  const localRttMs = useGameStore((s) => s.localRttMs);
  const roomLatencies = useGameStore((s) => s.roomLatencies);
  const voicePeerStates = useGameStore((s) => s.voicePeerStates);
  const voicePeerPrefs = useGameStore((s) => s.voicePeerPrefs);
  const voiceSpeakingIds = useGameStore((s) => s.voiceSpeakingIds);
  const isLocalPassAndPlay = useGameStore(selectIsLocalPassAndPlay);
  const localPassHandoffEnabled = useGameStore(
    (s) => s.localPassHandoffEnabled,
  );
  const setLocalPassHandoffEnabled = useGameStore(
    (s) => s.setLocalPassHandoffEnabled,
  );
  const setShowSetupModal = useGameStore((s) => s.setShowSetupModal);
  const setShowRulesModal = useGameStore((s) => s.setShowRulesModal);
  const returnToMainHall = useGameStore((s) => s.returnToMainHall);
  const inspectPlayer = useGameStore((s) => s.inspectPlayer);

  const getOnlineState = (playerId: string): OpponentOnlineMeta | undefined => {
    if (connectionMode !== 'remote' || !room) return undefined;
    const seat = room.seats.find((st) => st.playerId === playerId);
    if (!seat || seat.type !== 'human') return undefined;
    const vState = voicePeerStates[playerId];
    const vPref = voicePeerPrefs[playerId];
    return {
      connected: seat.connected,
      latencyMs: roomLatencies[playerId] ?? seat.latencyMs,
      voiceJoined: vState?.joined ?? seat.voiceJoined,
      voiceSelfMuted: vState?.muted ?? seat.voiceMuted,
      voiceLocallyMuted: Boolean(vPref?.muted),
      voiceSpeaking: Boolean(voiceSpeakingIds[playerId]),
    };
  };

  // Build clockwise seating order starting immediately to the primary player's left
  const n = game.players.length;
  const clockwiseOpponents: { player: PlayerState; index: number }[] = [];
  for (let offset = 1; offset < n; offset++) {
    const index = (primaryPlayerIndex + offset) % n;
    clockwiseOpponents.push({ player: game.players[index], index });
  }

  // Assign physical seats around the walnut gaming table:
  // 2p: Bottom (you) vs Top
  // 3p: Bottom (you), Left, Right (Top-Center stays 100% open!)
  // 4p: Bottom (you) -> Left -> Top (inline 46px ribbon) -> Right
  let leftOpponent: { player: PlayerState; index: number } | null = null;
  let topOpponent: { player: PlayerState; index: number } | null = null;
  let rightOpponent: { player: PlayerState; index: number } | null = null;

  if (clockwiseOpponents.length === 1) {
    topOpponent = clockwiseOpponents[0];
  } else if (clockwiseOpponents.length === 2) {
    leftOpponent = clockwiseOpponents[0];
    rightOpponent = clockwiseOpponents[1];
  } else if (clockwiseOpponents.length >= 3) {
    leftOpponent = clockwiseOpponents[0];
    topOpponent = clockwiseOpponents[1];
    rightOpponent = clockwiseOpponents[2];
  }

  const isNarrowCompact = clockwiseOpponents.length >= 3;

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-30 pointer-events-none px-3.5 pt-2 pb-4 bg-gradient-to-b from-[#17110c]/64 via-[#17110c]/16 to-transparent flex items-center justify-between gap-2.5">
        {/* Left: Architectural Serif Masthead + Prominent Gilded Victory Target Seal + Round */}
        <div className="pointer-events-auto flex items-center gap-2.5 shrink-0 whitespace-nowrap select-none">
          <h1 className="font-display text-[16px] font-semibold tracking-[0.20em] text-[#f2ead9] leading-none [text-shadow:0_1px_12px_rgba(0,0,0,0.7)]">
            SPLENDOR
          </h1>
          <span
            className="h-4 w-px bg-[#e6d5b2]/[0.18] shrink-0"
            aria-hidden="true"
          />
          <span
            title={
              game.finalRound
                ? `终局轮：率先达到 ${game.winningPoints} 声望且本轮结束后最高分获胜`
                : `胜利条件：率先达到 ${game.winningPoints} 声望触发终局`
            }
            aria-label={`目标 ${game.winningPoints} 分`}
            style={{
              boxShadow: game.finalRound
                ? '0 4px 16px rgba(0, 0, 0, 0.72), 0 0 18px rgba(212, 108, 122, 0.34), inset 0 1px 0 rgba(255, 224, 228, 0.32)'
                : '0 4px 16px rgba(0, 0, 0, 0.68), 0 0 16px rgba(228, 197, 126, 0.24), inset 0 1px 0 rgba(255, 246, 212, 0.36)',
            }}
            className={`inline-flex items-center gap-1.5 h-[30px] px-3 rounded-full border tabular-nums leading-none ${
              game.finalRound
                ? 'bg-gradient-to-b from-[#5e1825]/95 via-[#3c1019]/95 to-[#240a10]/95 border-[#eb93a0]/75 text-[#ffe6ea]'
                : 'bg-gradient-to-b from-[#3f2f16]/96 via-[#281d0e]/96 to-[#191208]/96 border-[#ebc978]/78 text-[#f7e5b0]'
            }`}
          >
            <Crown
              size={13.5}
              strokeWidth={2}
              absoluteStrokeWidth
              className={`shrink-0 ${
                game.finalRound
                  ? 'text-[#f8d77f] fill-[#f8d77f]/35'
                  : 'text-[#f4d47c] fill-[#f4d47c]/28'
              }`}
            />
            {game.finalRound && (
              <>
                <span className="text-[11px] font-bold tracking-wider text-[#ffd4da]">
                  终局轮
                </span>
                <span
                  aria-hidden="true"
                  className="w-px h-3 bg-[#f3c2c9]/35 shrink-0"
                />
              </>
            )}
            <span className="text-[11px] font-medium tracking-wide text-[#e5cfa0]">
              目标
            </span>
            <span className="font-display text-[17px] font-extrabold text-[#fff4c9] leading-none [text-shadow:0_1px_8px_rgba(242,208,118,0.58)]">
              {game.winningPoints}
            </span>
            <span className="text-[11px] font-semibold text-[#e9cf8d]">
              分
            </span>
          </span>
          <span
            title={`第 ${game.round} 轮`}
            aria-label={`第 ${game.round} 轮`}
            className="text-[11.5px] font-medium tracking-[0.04em] text-[#d6cbb7]/68 tabular-nums leading-none"
          >
            第{game.round}轮
          </span>
          {connectionMode === 'remote' && room && (
            <button
              type="button"
              onClick={() => setShowSetupModal(true, 'online')}
              title={`在线联机房间 ${room.roomCode}，当前延迟 ${formatLatencyMs(localRttMs)}（点击查看房间与全员延迟）`}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#1a2b22]/80 border border-[#5ec294]/40 hover:border-[#8be0b8]/70 text-[10.5px] font-medium tracking-wider text-[#b7efd3] cursor-pointer leading-none transition-colors tabular-nums"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${getLatencyDotClass(localRttMs)}`}
              />
              <span>联机 {room.roomCode}</span>
              <span className={`font-semibold ${getLatencyToneClass(localRttMs)}`}>
                {formatLatencyMs(localRttMs)}
              </span>
            </button>
          )}
          {isLocalPassAndPlay && (
            <button
              type="button"
              onClick={() =>
                setLocalPassHandoffEnabled(!localPassHandoffEnabled)
              }
              title={
                localPassHandoffEnabled
                  ? '同机轮换交接已开启（点击切换为即时轮换）'
                  : '同机轮换交接已关闭（点击开启交接遮罩）'
              }
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium leading-none cursor-pointer transition-colors ${
                localPassHandoffEnabled
                  ? 'bg-[#e2c57a]/16 border-[#d6b873]/45 text-[#f0dca8] hover:bg-[#e2c57a]/24'
                  : 'bg-white/[0.04] border-[#e6d5b2]/[0.14] text-[#b3a895] hover:text-[#f2ead9]'
              }`}
            >
              <ArrowLeftRight size={10} strokeWidth={1.85} absoluteStrokeWidth />
              <span>{localPassHandoffEnabled ? '同机轮换' : '即时切换'}</span>
            </button>
          )}
        </div>

        {/* Center (Widescreen >= 1380px & aspect >= 1.68): Only Top-Center seat (2p / 4p); empty in 3p */}
        <div className="side-seats-show items-center justify-center flex-nowrap min-w-0">
          {topOpponent && (
            <OpponentTopPlaque
              key={topOpponent.player.id}
              player={topOpponent.player}
              playerIndex={topOpponent.index}
              winningPoints={game.winningPoints}
              isCurrent={game.currentPlayerIndex === topOpponent.index}
              compact={false}
              onlineState={getOnlineState(topOpponent.player.id)}
              onInspectPlayer={() => inspectPlayer(topOpponent.player.id)}
            />
          )}
        </div>

        {/* Center Fallback (16:10 / narrower screens where the widened table spans edge-to-edge): All opponents in slim top row */}
        <div
          className={`side-seats-fallback items-center justify-center flex-nowrap min-w-0 ${
            isNarrowCompact ? 'gap-1.5' : 'gap-2'
          }`}
        >
          {clockwiseOpponents.map(({ player, index }) => (
            <OpponentTopPlaque
              key={player.id}
              player={player}
              playerIndex={index}
              winningPoints={game.winningPoints}
              isCurrent={game.currentPlayerIndex === index}
              compact={isNarrowCompact}
              onlineState={getOnlineState(player.id)}
              onInspectPlayer={() => inspectPlayer(player.id)}
            />
          ))}
        </div>

        {/* Right: Collapsed Online Users Pill + Floating Smoked-Glass Control Pill */}
        <div className="pointer-events-auto relative shrink-0 flex items-center gap-1.5">
          <OnlineUsersButton />

          <nav
            aria-label="桌面控制"
            className="hud-glass rounded-full p-1 flex items-center gap-0.5 whitespace-nowrap"
          >
            <CameraPresetButton />

            <QualityControllerButton />

            <AudioControllerButton />

            <VoiceControllerButton />

            <button
              type="button"
              onClick={() => setShowSetupModal(true, 'online')}
              title={
                connectionMode === 'remote' && room
                  ? `联机房间 ${room.roomCode}`
                  : '在线联机对战'
              }
              aria-label="在线联机"
              className={`h-8 px-2.5 rounded-full inline-flex items-center gap-1.5 text-[11.5px] font-medium tracking-wide cursor-pointer whitespace-nowrap ${TOOLBAR_BUTTON_MOTION} ${
                connectionMode === 'remote'
                  ? 'text-[#9ce8c4] bg-[#1b3629]/55 hover:bg-[#224433]/75'
                  : 'text-[#cfc5b2] hover:text-[#f6efe0] hover:bg-white/[0.08]'
              }`}
            >
              <Globe
                size={13.5}
                strokeWidth={1.65}
                absoluteStrokeWidth
                className="shrink-0"
              />
              <span className="hidden xl:inline">
                {connectionMode === 'remote' && room ? room.roomCode : '联机'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              title="规则手册"
              aria-label="规则手册"
              className={`w-8 h-8 rounded-full inline-flex items-center justify-center text-[#cfc5b2] hover:text-[#f6efe0] hover:bg-white/[0.08] cursor-pointer ${TOOLBAR_BUTTON_MOTION}`}
            >
              <BookOpen
                size={14}
                strokeWidth={1.65}
                absoluteStrokeWidth
                className="shrink-0"
              />
            </button>

            <span
              aria-hidden="true"
              className="w-px h-4 bg-[#e6d5b2]/[0.12] mx-0.5 shrink-0"
            />

            <button
              type="button"
              onClick={() => setShowSetupModal(true, 'local')}
              title="开始新局"
              aria-label="开始新局"
              className={`w-8 h-8 rounded-full inline-flex items-center justify-center text-[#e2c57a] hover:text-[#f2dfb0] hover:bg-[#e2c57a]/[0.12] cursor-pointer ${TOOLBAR_BUTTON_MOTION}`}
            >
              <RotateCcw
                size={14}
                strokeWidth={1.7}
                absoluteStrokeWidth
                className="shrink-0"
              />
            </button>

            <button
              type="button"
              onClick={returnToMainHall}
              title="返回主厅"
              aria-label="返回主厅"
              className={`w-8 h-8 rounded-full inline-flex items-center justify-center text-[#cfc5b2] hover:text-[#f6efe0] hover:bg-white/[0.08] cursor-pointer ${TOOLBAR_BUTTON_MOTION}`}
            >
              <Home
                size={14}
                strokeWidth={1.7}
                absoluteStrokeWidth
                className="shrink-0"
              />
            </button>
          </nav>
        </div>
      </header>

      {/* Left Edge-Docked Chamfered Merchant Console (exact architectural sibling of PlayerDock) */}
      {leftOpponent && (
        <aside
          aria-label={`左侧席位 ${leftOpponent.player.name}`}
          className="side-seats-show fixed left-0 top-1/2 -translate-y-1/2 -mt-3 z-20 pointer-events-none items-center"
        >
          <OpponentSideConsole
            player={leftOpponent.player}
            playerIndex={leftOpponent.index}
            winningPoints={game.winningPoints}
            isCurrent={game.currentPlayerIndex === leftOpponent.index}
            side="left"
            onlineState={getOnlineState(leftOpponent.player.id)}
            onInspectPlayer={() => inspectPlayer(leftOpponent.player.id)}
          />
        </aside>
      )}

      {/* Right Edge-Docked Chamfered Merchant Console (exact mirrored sibling of PlayerDock) */}
      {rightOpponent && (
        <aside
          aria-label={`右侧席位 ${rightOpponent.player.name}`}
          className="side-seats-show fixed right-0 top-1/2 -translate-y-1/2 -mt-3 z-20 pointer-events-none items-center"
        >
          <OpponentSideConsole
            player={rightOpponent.player}
            playerIndex={rightOpponent.index}
            winningPoints={game.winningPoints}
            isCurrent={game.currentPlayerIndex === rightOpponent.index}
            side="right"
            onlineState={getOnlineState(rightOpponent.player.id)}
            onInspectPlayer={() => inspectPlayer(rightOpponent.player.id)}
          />
        </aside>
      )}
    </>
  );
}
