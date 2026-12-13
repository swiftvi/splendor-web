import { useMemo } from 'react';
import { Wifi } from 'lucide-react';
import {
  DevelopmentCard,
  GEM_COLORS,
  GEM_META,
  GemColor,
  MAX_RESERVED_CARDS,
  MAX_TOKENS,
  calculateCardPayment,
  getPlayerBonuses,
  getPlayerPoints,
  getTotalTokens,
} from '../game-core';
import {
  DockImpactEvent,
  selectCanLocalHumanAct,
  useGameStore,
} from '../store/useGameStore';
import { useDeviceLayout } from '../utils/device';
import { MobilePlayerDock } from './MobileHud';
import {
  AcquiredNoblesMiniStrip,
  NobleSeatArrivalCallout,
  useActiveDockImpacts,
} from './CelebrationOverlay';
import { GemCutIcon } from './GemBadge';
import { formatLatencyMs, getLatencyToneClass } from './latencyFormat';
import { PlayerAvatar } from './PlayerAvatar';
import { TurnTimerBadge, TurnTimerProgressBar } from './TurnTimer';

interface GemPiecePalette {
  cardBg: string;
  cardBorder: string;
  cardHeaderBg: string;
  stackBg: string;
  stackDeepBg: string;
  chipRimA: string;
  chipRimB: string;
  chipCoreBg: string;
  chipText: string;
  chipTextShadow: string;
}

const GEM_PALETTE: Record<GemColor, GemPiecePalette> = {
  white: {
    cardBg: 'linear-gradient(158deg, #647387 0%, #374354 52%, #1a222e 100%)',
    cardBorder: 'rgba(214, 184, 115, 0.56)',
    cardHeaderBg: 'rgba(241, 244, 248, 0.14)',
    stackBg: '#3b4859',
    stackDeepBg: '#242e3b',
    chipRimA: '#ece6d9',
    chipRimB: '#67768a',
    chipCoreBg: 'radial-gradient(circle at 34% 28%, #f1f3f6 0%, #dde4ec 56%, #9aa7b8 100%)',
    chipText: '#18202c',
    chipTextShadow: '0 1px 0 rgba(255, 255, 255, 0.55)',
  },
  blue: {
    cardBg: 'linear-gradient(158deg, #27519c 0%, #16336b 52%, #0a1938 100%)',
    cardBorder: 'rgba(140, 180, 235, 0.52)',
    cardHeaderBg: 'rgba(176, 206, 242, 0.13)',
    stackBg: '#183874',
    stackDeepBg: '#0e224a',
    chipRimA: '#e6decb',
    chipRimB: '#16346d',
    chipCoreBg: 'radial-gradient(circle at 34% 28%, #3c69b8 0%, #234c96 56%, #142f63 100%)',
    chipText: '#f6f2e8',
    chipTextShadow: '0 1px 2px rgba(4, 12, 32, 0.9)',
  },
  green: {
    cardBg: 'linear-gradient(158deg, #186e4b 0%, #0d452f 52%, #062116 100%)',
    cardBorder: 'rgba(126, 201, 166, 0.48)',
    cardHeaderBg: 'rgba(156, 218, 188, 0.13)',
    stackBg: '#104f36',
    stackDeepBg: '#083121',
    chipRimA: '#e6decb',
    chipRimB: '#0c4730',
    chipCoreBg: 'radial-gradient(circle at 34% 28%, #22825c 0%, #146b49 56%, #0a3f2b 100%)',
    chipText: '#f6f2e8',
    chipTextShadow: '0 1px 2px rgba(3, 20, 12, 0.9)',
  },
  red: {
    cardBg: 'linear-gradient(158deg, #942136 0%, #5b1120 52%, #29060d 100%)',
    cardBorder: 'rgba(224, 154, 166, 0.48)',
    cardHeaderBg: 'rgba(236, 182, 190, 0.13)',
    stackBg: '#681524',
    stackDeepBg: '#410c16',
    chipRimA: '#e6decb',
    chipRimB: '#5c111f',
    chipCoreBg: 'radial-gradient(circle at 34% 28%, #ab2c42 0%, #8f1d32 56%, #520e1b 100%)',
    chipText: '#f6f2e8',
    chipTextShadow: '0 1px 2px rgba(34, 4, 10, 0.9)',
  },
  black: {
    cardBg: 'linear-gradient(158deg, #4b425b 0%, #2a2436 52%, #13101a 100%)',
    cardBorder: 'rgba(180, 170, 196, 0.46)',
    cardHeaderBg: 'rgba(218, 210, 232, 0.12)',
    stackBg: '#332b42',
    stackDeepBg: '#201b2b',
    chipRimA: '#ded6c8',
    chipRimB: '#1d1825',
    chipCoreBg: 'radial-gradient(circle at 34% 28%, #4d455c 0%, #362f42 56%, #1a1622 100%)',
    chipText: '#f4eee2',
    chipTextShadow: '0 1px 2px rgba(0, 0, 0, 0.95)',
  },
};

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
) {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = endDeg - startDeg <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function buildPrestigeTickPaths(winningPoints: number): string[] {
  const count = Math.max(5, Math.min(30, winningPoints));
  const step = 360 / count;
  const gap = Math.min(3.4, step * 0.16);
  return Array.from({ length: count }, (_, idx) => {
    const startDeg = -90 + idx * step + gap;
    const endDeg = -90 + (idx + 1) * step - gap;
    return describeArc(36, 36, 25.8, startDeg, endDeg);
  });
}

/** Chamfered Renaissance ebony & hammered-brass plinth backdrop (kept behind content so protruding crest & lifted cards never clip) */
function StageArchitecturalFrame({
  active,
  turnCueSeq,
}: {
  active: boolean;
  turnCueSeq: number;
}) {
  const railColor = active
    ? 'rgba(234, 200, 122, 0.92)'
    : 'rgba(184, 152, 92, 0.36)';
  const innerFiligree = active
    ? 'rgba(234, 200, 122, 0.38)'
    : 'rgba(184, 152, 92, 0.14)';

  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 pointer-events-none ${
        active ? 'hud-stage-shadow-active' : 'hud-stage-shadow'
      }`}
    >
      {/* Calm breathing 24k candlelight canopy along the top brass molding when it is your turn */}
      {active && (
        <div
          className="absolute -top-[18px] left-[10%] right-[10%] h-[22px] hud-turn-ambient-halo"
          style={{
            background:
              'radial-gradient(ellipse 68% 100% at 50% 100%, rgba(246, 214, 128, 0.44) 0%, rgba(226, 184, 92, 0.14) 54%, transparent 82%)',
          }}
        />
      )}

      {/* Chamfered ebony-velvet plinth body + compositor-only active turn glow crossfade */}
      <div className="absolute inset-0 hud-stage-plinth" />
      <div
        className={`absolute inset-0 hud-stage-plinth-active ${
          active ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* One-shot diagonal gilded sheen sweep + exact chamfered 24k rim flash */}
      {active && turnCueSeq > 0 && (
        <>
          <div
            key={`stage-turn-sheen-${turnCueSeq}`}
            className="absolute inset-0 overflow-hidden"
            style={{
              clipPath:
                'polygon(18px 0, calc(100% - 18px) 0, 100% 18px, 100% 100%, 0 100%, 0 18px)',
            }}
          >
            <div className="hud-turn-sheen-sweep" />
          </div>

          <div
            key={`stage-turn-chamfer-flash-${turnCueSeq}`}
            className="absolute inset-0 hud-turn-chamfer-flash"
          >
            <div
              className="absolute inset-0"
              style={{
                clipPath:
                  'polygon(18px 0, calc(100% - 18px) 0, 100% 18px, 100% 100%, 0 100%, 0 18px)',
                background:
                  'linear-gradient(180deg, rgba(255, 240, 190, 0.28) 0%, rgba(242, 202, 108, 0.08) 58%, transparent 100%)',
              }}
            />
            <div
              className="absolute top-0 left-[18px] right-[18px] h-[2.5px]"
              style={{
                background:
                  'linear-gradient(90deg, rgba(250,224,142,0.85) 0%, #fff6d4 50%, rgba(250,224,142,0.85) 100%)',
              }}
            />
            <div
              className="absolute left-0 top-[18px] bottom-0 w-[2px]"
              style={{
                background:
                  'linear-gradient(180deg, rgba(255,240,188,0.92) 0%, rgba(240,198,104,0.22) 100%)',
              }}
            />
            <div
              className="absolute right-0 top-[18px] bottom-0 w-[2px]"
              style={{
                background:
                  'linear-gradient(180deg, rgba(255,240,188,0.92) 0%, rgba(240,198,104,0.22) 100%)',
              }}
            />
            <svg
              width="22"
              height="22"
              viewBox="0 0 22 22"
              fill="none"
              className="absolute top-0 left-0"
            >
              <path
                d="M 0.75 18.2 L 18.2 0.75"
                stroke="#fff2c4"
                strokeWidth="2.4"
                strokeLinecap="square"
              />
            </svg>
            <svg
              width="22"
              height="22"
              viewBox="0 0 22 22"
              fill="none"
              className="absolute top-0 right-0 -scale-x-100"
            >
              <path
                d="M 0.75 18.2 L 18.2 0.75"
                stroke="#fff2c4"
                strokeWidth="2.4"
                strokeLinecap="square"
              />
            </svg>
          </div>
        </>
      )}

      {/* Top hammered antique-brass molding + recessed hairline */}
      <div
        className={`absolute top-0 left-[18px] right-[18px] hud-stage-ornament ${
          active ? 'h-[2px]' : 'h-[1.5px]'
        }`}
        style={{
          background: active
            ? 'linear-gradient(90deg, rgba(206,168,94,0.62) 0%, #e4c376 22%, #fff0c0 50%, #e4c376 78%, rgba(206,168,94,0.62) 100%)'
            : 'linear-gradient(90deg, rgba(184,152,92,0.24) 0%, rgba(200,164,93,0.44) 50%, rgba(184,152,92,0.24) 100%)',
        }}
      />
      <div
        className="absolute top-[4.5px] left-[22px] right-[22px] h-px hud-stage-ornament"
        style={{ background: innerFiligree }}
      />

      {/* Left & Right vertical side brass trim below the 18px chamfer */}
      <div
        className="absolute left-0 top-[18px] bottom-0 w-[1.5px]"
        style={{
          background: `linear-gradient(180deg, ${railColor} 0%, rgba(184,152,92,0.14) 100%)`,
        }}
      />
      <div
        className="absolute right-0 top-[18px] bottom-0 w-[1.5px]"
        style={{
          background: `linear-gradient(180deg, ${railColor} 0%, rgba(184,152,92,0.14) 100%)`,
        }}
      />

      {/* Precision 45-degree chamfered brass corner moldings + corner rivets */}
      <svg
        width="22"
        height="22"
        viewBox="0 0 22 22"
        fill="none"
        className="absolute top-0 left-0"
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
        className="absolute top-0 right-0 -scale-x-100"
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

      {/* Center top brass clasp ornament with active jewel glint */}
      <div className="absolute -top-[4px] left-1/2 -translate-x-1/2 flex items-center gap-1">
        <span
          className="w-6 h-[1.5px] rounded-full hud-stage-ornament"
          style={{
            background: active
              ? 'linear-gradient(90deg, transparent, #f0d284)'
              : 'linear-gradient(90deg, transparent, rgba(184,152,92,0.36))',
          }}
        />
        <span
          className={`w-[7.5px] h-[7.5px] rotate-45 border hud-stage-ornament ${
            active
              ? 'bg-[#fff0bf] border-[#261a08] shadow-[0_0_12px_rgba(248,218,132,0.88)]'
              : 'bg-[#261f17] border-[#b8985c]/50'
          }`}
        />
        <span
          className="w-6 h-[1.5px] rounded-full hud-stage-ornament"
          style={{
            background: active
              ? 'linear-gradient(90deg, #f0d284, transparent)'
              : 'linear-gradient(90deg, rgba(184,152,92,0.36), transparent)',
          }}
        />
      </div>
    </div>
  );
}

/** Sculpted vertical Renaissance brass pillar divider */
function BrassPillarDivider() {
  return (
    <div
      aria-hidden="true"
      className="relative hidden sm:flex flex-col items-center justify-center h-[52px] w-[6px] shrink-0"
    >
      <span className="w-px h-full bg-gradient-to-b from-transparent via-[#c8a45d]/42 to-transparent" />
      <span className="absolute w-[4.5px] h-[4.5px] rotate-45 bg-[#d6b365]/75 border border-[#14100a]" />
    </div>
  );
}

/** Miniature stacked-poker-chips SVG icon replacing the word "筹码" */
function StackedChipsIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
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

/** Delicate bookmark-lock SVG watermark for empty reserve card pockets */
function ReserveSealWatermark() {
  return (
    <svg
      width="14"
      height="16"
      viewBox="0 0 16 18"
      fill="none"
      aria-hidden="true"
      className="text-[#c8a45d]/28"
    >
      <path
        d="M3.2 2.2C3.2 1.65 3.65 1.2 4.2 1.2H11.8C12.35 1.2 12.8 1.65 12.8 2.2V15.6L8 12.7L3.2 15.6V2.2Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M6.4 6.6V5.6C6.4 4.72 7.12 4 8 4C8.88 4 9.6 4.72 9.6 5.6V6.6"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      <rect
        x="5.6"
        y="6.6"
        width="4.8"
        height="3.4"
        rx="0.9"
        stroke="currentColor"
        strokeWidth="1.1"
      />
    </svg>
  );
}

/** Protruding Octagonal Royal Shield Prestige Medallion with discrete golden ticks matching winningPoints */
function PrestigeMedallionCrest({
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
  const isWinning = points >= winningPoints;
  const isNobleImpact = impact?.kind === 'noble';
  const tickPaths = useMemo(
    () => buildPrestigeTickPaths(winningPoints),
    [winningPoints],
  );

  return (
    <div
      className="relative w-[70px] h-[70px] self-start -mt-[11px] flex items-center justify-center shrink-0 select-none"
      title={`声望 ${points} / ${winningPoints}`}
    >
      {/* Arrival shockwave rings + rising gilded prestige delta when points or a Noble arrive */}
      {impact && (
        <div
          key={impact.id}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <span
            className="absolute inset-0 rounded-full border-2 border-[#f4dc98]/85 shadow-[0_0_22px_rgba(244,218,140,0.68)] hud-crest-ring-a"
          />
          {isNobleImpact && (
            <span
              className="absolute inset-[-3px] rounded-full border border-[#e3b954]/80 shadow-[0_0_30px_rgba(232,188,84,0.62)] hud-crest-ring-b"
            />
          )}
          {!isNobleImpact && (
            <span className="absolute -top-4 left-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1a1309]/92 border border-[#f2d892]/75 font-display text-[13px] font-extrabold text-[#fae7ad] tabular-nums shadow-[0_4px_14px_rgba(0,0,0,0.8)] whitespace-nowrap hud-floating-gain">
              <span>+{impact.points}</span>
            </span>
          )}
        </div>
      )}

      <div
        key={impact ? `pulse-${impact.id}` : 'steady'}
        className={`relative w-full h-full flex items-center justify-center ${
          impact ? 'hud-crest-pulse' : ''
        }`}
      >
        <svg
        width="70"
        height="70"
        viewBox="0 0 72 72"
        fill="none"
        className="absolute inset-0 w-full h-full overflow-visible drop-shadow-[0_6px_14px_rgba(0,0,0,0.82)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id="hud-crest-bezel"
            x1="12%"
            y1="4%"
            x2="88%"
            y2="96%"
          >
            <stop offset="0%" stopColor={active ? '#e6cd8d' : '#c6a55f'} />
            <stop offset="35%" stopColor="#936f32" />
            <stop offset="70%" stopColor="#493516" />
            <stop offset="100%" stopColor={active ? '#d6b873' : '#7e612c'} />
          </linearGradient>

          <radialGradient
            id="hud-crest-core"
            cx="38%"
            cy="26%"
            r="72%"
          >
            <stop offset="0%" stopColor={active ? '#2b2216' : '#1f1a14'} />
            <stop offset="56%" stopColor="#14110e" />
            <stop offset="100%" stopColor="#0a0807" />
          </radialGradient>

          <linearGradient
            id="hud-crest-tick-lit"
            x1="0%"
            y1="0%"
            x2="100%"
            y2="100%"
          >
            <stop offset="0%" stopColor="#f2e2b4" />
            <stop offset="52%" stopColor="#d6b262" />
            <stop offset="100%" stopColor="#a97a29" />
          </linearGradient>

          <radialGradient
            id="hud-crest-active-halo"
            cx="50%"
            cy="50%"
            r="50%"
          >
            <stop offset="68%" stopColor="rgba(214, 184, 115, 0.2)" />
            <stop offset="100%" stopColor="rgba(214, 184, 115, 0)" />
          </radialGradient>
        </defs>

        {/* Soft metallic aura behind shield on active turn or victory */}
        {(active || isWinning) && (
          <circle
            cx="36"
            cy="36"
            r="38"
            fill="url(#hud-crest-active-halo)"
          />
        )}

        {/* Outer sculpted octagonal cast-bronze royal shield plate */}
        <polygon
          points="22.8,2.2 49.2,2.2 69.8,22.8 69.8,49.2 49.2,69.8 22.8,69.8 2.2,49.2 2.2,22.8"
          fill="#15120d"
          stroke="url(#hud-crest-bezel)"
          strokeWidth={active ? '2.1' : '1.5'}
          strokeLinejoin="round"
        />

        {/* Secondary fine engraved chamfer outline */}
        <polygon
          points="24.2,5 47.8,5 67,24.2 67,47.8 47.8,67 24.2,67 5,47.8 5,24.2"
          fill="none"
          stroke="rgba(228, 197, 126, 0.22)"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />

        {/* Deep recessed circular velvet-bronze dial bed */}
        <circle
          cx="36"
          cy="36"
          r="29.6"
          fill="url(#hud-crest-core)"
          stroke="rgba(200, 164, 93, 0.34)"
          strokeWidth="1"
        />

        {/* Discrete golden perimeter prestige ticks */}
        {tickPaths.map((d, idx) => {
          const lit = idx < points;
          return (
            <g key={idx}>
              {lit && (
                <path
                  d={d}
                  stroke="rgba(247, 218, 134, 0.38)"
                  strokeWidth="5.4"
                  strokeLinecap="butt"
                  fill="none"
                />
              )}
              <path
                d={d}
                stroke={
                  lit
                    ? 'url(#hud-crest-tick-lit)'
                    : 'rgba(200, 164, 93, 0.16)'
                }
                strokeWidth={lit ? '3.4' : '2.8'}
                strokeLinecap="butt"
                fill="none"
              />
            </g>
          );
        })}

        {/* Inner concentric filigree ring framing the numeral */}
        <circle
          cx="36"
          cy="36"
          r="21.4"
          fill="none"
          stroke={
            active
              ? 'rgba(240, 212, 138, 0.42)'
              : 'rgba(200, 164, 93, 0.22)'
          }
          strokeWidth="1"
        />
        <circle
          cx="36"
          cy="36"
          r="19.2"
          fill="none"
          stroke="rgba(200, 164, 93, 0.12)"
          strokeWidth="0.7"
          strokeDasharray="2 2.4"
        />

        {/* Cardinal filigree accents (top 12 o'clock becomes glowing turn jewel) */}
        <polygon
          points="36,1.2 39.2,4.4 36,7.6 32.8,4.4"
          fill={active ? '#e8cf8e' : '#4a3c24'}
          stroke={active ? '#2b1d08' : '#b8944f'}
          strokeWidth="0.9"
        />
        <polygon
          points="36,66.2 38,68.2 36,70.2 34,68.2"
          fill="rgba(214, 184, 115, 0.58)"
        />
        <polygon
          points="3.8,36 5.8,38 7.8,36 5.8,34"
          fill="rgba(214, 184, 115, 0.5)"
        />
        <polygon
          points="64.2,36 66.2,38 68.2,36 66.2,34"
          fill="rgba(214, 184, 115, 0.5)"
        />
      </svg>

      {/* Center crisp Cinzel serif prestige numeral + engraved /winningPoints target */}
      <div className="relative flex flex-col items-center justify-center leading-none tabular-nums">
        <span
          className={`font-display font-bold leading-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.92)] ${
            points >= 10 ? 'text-[20px] tracking-tight' : 'text-[22px]'
          } ${
            isWinning
              ? 'text-[#f0d998]'
              : points > 0 || active
                ? 'text-[#f4ede0]'
                : 'text-[#d6cebc]'
          }`}
        >
          {points}
        </span>
        <span className="mt-[2px] font-display text-[9.5px] font-semibold tracking-tight text-[#d8bc78]/85 leading-none">
          /{winningPoints}
        </span>
      </div>
      </div>
    </div>
  );
}

/** Diegetic Splendor pair: Miniature Beveled Gem Card Tile (56x58) + Lower-Right Ceramic Poker Chip (28x28) */
function GemPieceCluster({
  color,
  bonus,
  tokens,
  impact,
}: {
  color: GemColor;
  bonus: number;
  tokens: number;
  impact: DockImpactEvent | null;
}) {
  const meta = GEM_META[color];
  const palette = GEM_PALETTE[color];

  return (
    <div
      key={impact ? `gem-impact-${impact.id}` : `gem-steady-${color}`}
      title={`${meta.label}：永久宝石卡 ${bonus} 张，持有筹码 ${tokens} 枚`}
      aria-label={`${meta.label}：永久宝石卡 ${bonus} 张，持有筹码 ${tokens} 枚`}
      className={`relative w-[56px] h-[58px] shrink-0 select-none ${
        impact ? 'hud-gem-impact' : ''
      }`}
    >
      {/* Tactile gold-rimmed arrival shockwave + rising +1 gem glint when purchased card lands */}
      {impact && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20"
        >
          <span
            style={{ borderColor: palette.cardBorder }}
            className="absolute -inset-[2px] rounded-[6px] border-2 shadow-[0_0_18px_rgba(242,216,138,0.62)] hud-gem-impact-ring"
          />
          <span className="absolute -top-4 left-1/2 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#18120a]/92 border border-[#ebd088]/65 font-display text-[11px] font-bold text-[#f7e5b0] tabular-nums shadow-[0_3px_10px_rgba(0,0,0,0.75)] whitespace-nowrap hud-floating-gain">
            <GemCutIcon color={color} size={11} />
            <span>+1</span>
          </span>
        </div>
      )}
      {/* Physical layered stacked card edges peeking out at top/right:
          1 layer for 1 card, 2 layered edges for 2+ cards, 3 layered edges for 4+ cards */}
      {bonus >= 4 && (
        <div
          aria-hidden="true"
          style={{
            background: palette.stackDeepBg,
            borderColor: 'rgba(214, 184, 115, 0.28)',
          }}
          className="absolute -top-[5px] -right-[5px] w-[56px] h-[58px] rounded-[4px] border hud-card-stack-edge"
        />
      )}
      {bonus >= 2 && (
        <div
          aria-hidden="true"
          style={{
            background: palette.stackBg,
            borderColor: 'rgba(214, 184, 115, 0.46)',
          }}
          className="absolute -top-[2.5px] -right-[2.5px] w-[56px] h-[58px] rounded-[4px] border hud-card-stack-edge"
        />
      )}

      {/* Permanent Collected Gem Card Tile (56x58): upper-left count + upper-right gem icon */}
      {bonus === 0 ? (
        <div className="relative w-[56px] h-[58px] rounded-[4px] hud-card-slot-empty overflow-hidden flex flex-col justify-between">
          <span
            aria-hidden="true"
            className="absolute top-[3px] left-[3px] w-[4px] h-[4px] border-t border-l border-[#c8a45d]/24"
          />
          <span
            aria-hidden="true"
            className="absolute top-[3px] right-[3px] w-[4px] h-[4px] border-t border-r border-[#c8a45d]/24"
          />
          <span
            aria-hidden="true"
            className="absolute bottom-[3px] left-[3px] w-[4px] h-[4px] border-b border-l border-[#c8a45d]/20"
          />

          {/* Top Splendor card header band: engraved 0 (top-left) + quiet faceted gem (top-right) */}
          <div className="w-full h-[27px] px-[6px] border-b border-[#c8a45d]/10 bg-white/[0.02] flex items-center justify-between leading-none">
            <span className="font-display text-[16px] font-bold leading-none tabular-nums text-[#70695b] translate-y-[0.5px]">
              0
            </span>
            <GemCutIcon
              color={color}
              size={17}
              className="opacity-58 saturate-[0.85]"
            />
          </div>

          {/* Recessed card lower field (clean lower-right space reserved for the coin divot) */}
          <div className="flex-1 px-[7px] pb-[6px] flex items-end justify-start">
            <span
              aria-hidden="true"
              className="w-[5px] h-[5px] rotate-45 border border-[#c8a45d]/16"
            />
          </div>
        </div>
      ) : (
        <div
          style={{
            background: palette.cardBg,
            borderColor: palette.cardBorder,
          }}
          className="relative w-[56px] h-[58px] rounded-[4.5px] border hud-card-tile overflow-hidden flex flex-col justify-between"
        >
          {/* Fine engraved inner filigree hairline matching 3D tabletop cards */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-[2px] rounded-[2.5px] border border-[#f5e1a8]/22"
          />

          {/* Dynamic arrival gilding sheen sweep when a newly bought card settles into this mine */}
          {impact && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-y-2 left-0 w-7 bg-gradient-to-r from-transparent via-[#fff6d8]/75 to-transparent hud-gem-sheen"
            />
          )}

          {/* Top enameled header strip mirroring a real Splendor card: bold count (top-left) + chip-matched gem (top-right) */}
          <div
            style={{ background: palette.cardHeaderBg }}
            className="relative z-10 w-full h-[27px] px-[6px] border-b border-[#dfc074]/48 flex items-center justify-between leading-none"
          >
            <span
              className={`font-display font-extrabold leading-none tabular-nums text-[#fbf3e1] translate-y-[0.5px] [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] ${
                bonus >= 10 ? 'text-[15px] tracking-tight' : 'text-[18px]'
              }`}
            >
              {bonus}
            </span>
            <GemCutIcon
              color={color}
              size={18}
              className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
            />
          </div>

          {/* Lower enameled jewel body with subtle gilt lozenge in lower-left */}
          <div className="relative z-10 flex-1 px-[7px] pb-[6px] flex items-end justify-start">
            <span
              aria-hidden="true"
              className="w-[5.5px] h-[5.5px] rotate-45 border border-[#e7cb82]/50 bg-[#e7cb82]/14"
            />
          </div>
        </div>
      )}

      {/* Lower-Right Anchored Spendable Ceramic Poker Chip (28x28, tucked outward at -bottom-2 -right-2) */}
      {tokens === 0 ? (
        <div className="absolute -bottom-2 -right-2 z-10 w-[28px] h-[28px] rounded-full hud-poker-chip-empty flex items-center justify-center">
          <span className="text-[11px] font-semibold tabular-nums leading-none text-[#6c6658]">
            0
          </span>
        </div>
      ) : (
        <div
          style={{
            background: `repeating-conic-gradient(from 15deg, ${palette.chipRimA} 0deg 24deg, ${palette.chipRimB} 24deg 60deg)`,
          }}
          className="absolute -bottom-2 -right-2 z-10 w-[28px] h-[28px] rounded-full p-[2.5px] hud-poker-chip flex items-center justify-center"
        >
          <div
            style={{ background: palette.chipCoreBg }}
            className="w-full h-full rounded-full border border-black/40 flex items-center justify-center"
          >
            <span
              style={{
                color: palette.chipText,
                textShadow: palette.chipTextShadow,
              }}
              className="text-[13px] font-extrabold tabular-nums leading-none"
            >
              {tokens}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Sculpted Circular 24k Gold Bullion Coin Well (50x50, distinct from the 5 mine stations) */
function GoldBullionWell({ count }: { count: number }) {
  return (
    <div
      title={`万能黄金筹码 ${count} 枚`}
      aria-label={`万能黄金筹码 ${count} 枚`}
      className="w-[50px] h-[50px] rounded-full hud-gold-well flex items-center justify-center shrink-0 select-none"
    >
      {count === 0 ? (
        <div className="w-[44px] h-[44px] rounded-full hud-gold-medallion-empty flex flex-col items-center justify-center">
          <GemCutIcon
            color="gold"
            size={16}
            className="opacity-52 saturate-[0.8]"
          />
          <span className="text-[10.5px] font-semibold tabular-nums leading-none text-[#6c6658] mt-0.5">
            0
          </span>
        </div>
      ) : (
        <div className="w-[44px] h-[44px] rounded-full p-[3px] hud-gold-medallion-active flex items-center justify-center">
          <div
            style={{
              background:
                'radial-gradient(circle at 36% 24%, #3c2b10 0%, #1b1307 72%, #100b04 100%)',
            }}
            className="w-full h-full rounded-full border border-[#ebd192]/48 flex flex-col items-center justify-center"
          >
            <GemCutIcon
              color="gold"
              size={17}
              className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.88)]"
            />
            <span className="font-display text-[13px] font-extrabold leading-none tabular-nums text-[#ebd192] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] mt-[1px]">
              {count}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Miniature Reserve Pocket / Reserved Card Slot (42x56) */
function ReserveSlot({
  card,
  affordMode,
  isSelected,
  onSelect,
}: {
  card?: DevelopmentCard;
  affordMode: 'none' | 'direct' | 'gold';
  isSelected: boolean;
  onSelect?: () => void;
}) {
  if (!card) {
    return (
      <div
        aria-label="空预留位"
        title="空预留位"
        className="relative w-[42px] h-[56px] rounded-[4px] hud-reserve-pocket flex items-center justify-center shrink-0 select-none"
      >
        <span
          aria-hidden="true"
          className="absolute top-[3px] left-[3px] w-[5px] h-[5px] border-t border-l border-[#c8a45d]/35"
        />
        <span
          aria-hidden="true"
          className="absolute top-[3px] right-[3px] w-[5px] h-[5px] border-t border-r border-[#c8a45d]/35"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-[3px] left-[3px] w-[5px] h-[5px] border-b border-l border-[#c8a45d]/35"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-[3px] right-[3px] w-[5px] h-[5px] border-b border-r border-[#c8a45d]/35"
        />
        <ReserveSealWatermark />
      </div>
    );
  }

  const palette = GEM_PALETTE[card.bonus];
  const romanTier = 'I'.repeat(card.tier);
  const affordableLabel =
    affordMode === 'direct'
      ? '（当前可直接购买）'
      : affordMode === 'gold'
        ? '（可用万能黄金购买）'
        : '';

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      aria-label={`预留的 ${romanTier} 阶${GEM_META[card.bonus].label}卡${card.points > 0 ? `，${card.points} 声望` : ''}${affordableLabel}`}
      title={`点击展开查看详情${affordMode !== 'none' ? '或购买' : ''}：${romanTier} 阶${GEM_META[card.bonus].label}卡${affordableLabel}`}
      style={{ background: palette.cardBg }}
      className={`relative w-[42px] h-[56px] rounded-[4.5px] overflow-hidden flex flex-col justify-between border cursor-pointer shrink-0 hud-reserve-card ${
        isSelected
          ? 'hud-reserve-card-selected'
          : affordMode === 'direct'
            ? 'hud-reserve-affordable-direct hud-reserve-card-affordable'
            : affordMode === 'gold'
              ? 'hud-reserve-affordable-gold hud-reserve-card-affordable'
              : 'hud-reserve-card-idle'
      }`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[1.5px] rounded-[2.5px] border border-[#f4df9e]/24"
      />

      {/* Top gleam bar distinguishing direct buy (celadon-jade) vs gold-wildcard buy (molten gold) */}
      {affordMode !== 'none' && !isSelected && (
        <span
          aria-hidden="true"
          className={`z-20 absolute top-0 left-1/2 -translate-x-1/2 w-6 h-[2px] bg-gradient-to-r from-transparent to-transparent ${
            affordMode === 'gold' ? 'via-[#ffd159]' : 'via-[#78e8c2]'
          }`}
        />
      )}

      {/* Miniature top header strip: serif prestige + chip-matched gem */}
      <div className="relative z-10 w-full px-[4.5px] py-[3.5px] bg-black/32 border-b border-[#e2c278]/45 flex items-center justify-between leading-none">
        <span className="font-display text-[12.5px] font-bold text-[#fff7e4] tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.95)]">
          {card.points > 0 ? card.points : ''}
        </span>
        <GemCutIcon color={card.bonus} size={12.5} />
      </div>

      {/* Subtle enameled lower body + engraved Roman tier hallmark */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-end pb-[4.5px]">
        <span
          aria-hidden="true"
          className="w-[5px] h-[5px] rotate-45 border border-[#d6b873]/38 mb-[4px]"
        />
        <span className="font-display text-[9.5px] font-semibold tracking-[0.14em] text-[#e2c57a]/92 leading-none">
          {romanTier}
        </span>
      </div>
    </button>
  );
}

export function PlayerDock({ primaryPlayerIndex }: { primaryPlayerIndex: number }) {
  const { isMobile } = useDeviceLayout();
  if (isMobile) {
    return <MobilePlayerDock primaryPlayerIndex={primaryPlayerIndex} />;
  }
  return <DesktopPlayerDock primaryPlayerIndex={primaryPlayerIndex} />;
}

function DesktopPlayerDock({ primaryPlayerIndex }: { primaryPlayerIndex: number }) {
  const game = useGameStore((s) => s.game);
  const connectionMode = useGameStore((s) => s.connectionMode);
  const localRttMs = useGameStore((s) => s.localRttMs);
  const roomLatencies = useGameStore((s) => s.roomLatencies);
  const pendingHandoffPlayerIndex = useGameStore(
    (s) => s.pendingHandoffPlayerIndex,
  );
  const inspected = useGameStore((s) => s.inspected);
  const inspectTarget = useGameStore((s) => s.inspectTarget);
  const turnCueSeq = useGameStore((s) => s.turnCueSeq);
  const canLocalAct = useGameStore(selectCanLocalHumanAct);

  const player = game.players[primaryPlayerIndex];
  const activePlayer = game.players[game.currentPlayerIndex];
  const isMyTurn =
    game.currentPlayerIndex === primaryPlayerIndex && canLocalAct;
  const turnBadge = isMyTurn
    ? game.phase === 'DISCARD_TOKENS'
      ? {
          label: '弃置筹码',
          className:
            'bg-[#4a1d24]/92 border-[#e48c98]/68 text-[#ffd7dc] shadow-[0_0_10px_rgba(228,140,152,0.28)]',
          dotClass: 'bg-[#f49ca8]',
        }
      : game.phase === 'CHOOSE_NOBLE'
        ? {
            label: '选择贵族',
            className:
              'bg-[#423012]/94 border-[#f8de8f]/82 text-[#fff4ce] shadow-[0_0_12px_rgba(248,222,143,0.34)]',
            dotClass: 'bg-[#fff2be]',
          }
        : {
            label: '你的回合',
            className:
              'bg-gradient-to-b from-[#453315]/95 to-[#2c1f0c]/95 border-[#ecc974]/75 text-[#fce9b5] shadow-[0_0_10px_rgba(236,201,116,0.26)]',
            dotClass: 'bg-[#ffe9a6]',
          }
    : null;
  const hideReservesForHandoff = pendingHandoffPlayerIndex !== null;
  const myLatencyMs =
    connectionMode === 'remote'
      ? (roomLatencies[player.id] ?? localRttMs)
      : null;

  const points = getPlayerPoints(player);
  const bonuses = getPlayerBonuses(player);
  const totalTokens = getTotalTokens(player.tokens);
  const isTokenOver = totalTokens > MAX_TOKENS;
  const isTokenWarn = !isTokenOver && totalTokens >= 9;

  const activeImpacts = useActiveDockImpacts(player.id);
  const latestPrestigeImpact =
    [...activeImpacts]
      .reverse()
      .find((item) => item.kind === 'noble' || item.points > 0) ?? null;
  const latestNobleImpact =
    [...activeImpacts].reverse().find((item) => item.kind === 'noble') ?? null;

  return (
    <footer className="fixed bottom-0 left-0 right-0 z-20 pointer-events-none px-2 sm:px-4 flex justify-center">
      <div
        data-player-seat={player.id}
        data-seat-edge="bottom"
        className="pointer-events-auto relative shrink-0 h-[84px] pt-[5px] pb-[3px] w-fit pl-5 pr-6 sm:pl-6 sm:pr-7 flex items-center gap-3 sm:gap-4 lg:gap-5 max-[1120px]:scale-[0.94] max-[1000px]:scale-[0.86] max-[860px]:scale-[0.78] max-[740px]:scale-[0.7] origin-bottom"
      >
        {/* Sculpted chamfered dark-ebony & hammered-brass architectural stage */}
        <StageArchitecturalFrame active={isMyTurn} turnCueSeq={turnCueSeq} />

        {/* Live per-turn thinking countdown ribbon kissing the top brass molding */}
        <TurnTimerProgressBar
          seatIndex={primaryPlayerIndex}
          className="top-0 left-[18px] right-[18px] h-[2.5px] z-[16]"
        />

        {/* Expanding 24k coronation flash + floating arrival badge on bottom dock */}
        {latestNobleImpact && (
          <span
            key={`dock-flash-${latestNobleImpact.id}`}
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[2px] rounded-t-[16px] border border-[#f5dc92]/90 z-20 hud-noble-seat-flash"
          />
        )}
        {latestNobleImpact && (
          <NobleSeatArrivalCallout
            impact={latestNobleImpact}
            positionClass="-top-9 left-8"
          />
        )}

        {/* Zone 1 (Left): Protruding Royal Prestige Crest, Renaissance Portrait & Iconic Status */}
        <div className="relative z-10 flex items-center gap-2.5 sm:gap-3 h-full shrink-0">
          <div
            data-player-noble-target={player.id}
            data-seat-edge="bottom"
            className="shrink-0"
          >
            <PrestigeMedallionCrest
              points={points}
              winningPoints={game.winningPoints}
              active={isMyTurn}
              impact={latestPrestigeImpact}
            />
          </div>

          <PlayerAvatar
            playerIndex={primaryPlayerIndex}
            name={player.name}
            active={isMyTurn}
            size={44}
          />

          <div className="flex flex-col justify-center min-w-[74px] max-w-[228px]">
            {/* Player serif identity + active antique-gold turn cartouche & live countdown */}
            <div className="flex items-center gap-1.5 leading-none">
              <span
                className={`font-display text-[15px] font-bold tracking-wide truncate transition-[color] duration-150 ${
                  isMyTurn ? 'text-[#fbf3de]' : 'text-[#b5ac9a]'
                }`}
              >
                {player.name}
              </span>

              {turnBadge ? (
                <>
                  <span
                    data-turn-badge="active"
                    className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-[2.5px] rounded-[4px] border text-[10px] font-bold tracking-[0.06em] leading-none ${turnBadge.className}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-[4.5px] h-[4.5px] rotate-45 shrink-0 hud-turn-ambient-halo ${turnBadge.dotClass}`}
                    />
                    {turnBadge.label}
                  </span>
                  <TurnTimerBadge seatIndex={primaryPlayerIndex} size="md" />
                </>
              ) : !isMyTurn && game.phase !== 'GAME_OVER' && activePlayer.id !== player.id ? (
                <span
                  title={activePlayer.name}
                  className="inline-flex items-center gap-1 text-[11px] text-[#8d8372] truncate max-w-[74px]"
                >
                  <span
                    aria-hidden="true"
                    className="w-1 h-1 rounded-full bg-[#c8a45d]/55 shrink-0"
                  />
                  <span className="truncate">{activePlayer.name}</span>
                </span>
              ) : null}
            </div>

            {/* Iconic token-capacity meter + conditional noble crown count */}
            <div className="flex items-center gap-2 mt-[7px] leading-none tabular-nums">
              <span
                title={`持有筹码 ${totalTokens} / ${MAX_TOKENS}`}
                className={`inline-flex items-center gap-1 text-[12px] font-semibold transition-[color] duration-150 ${
                  isTokenOver
                    ? 'text-[#e48c98] hud-token-over'
                    : isTokenWarn
                      ? 'text-[#e2c57a]'
                      : 'text-[#d4cab5]'
                }`}
              >
                <StackedChipsIcon
                  className={
                    isTokenOver
                      ? 'text-[#e48c98]'
                      : isTokenWarn
                        ? 'text-[#e2c57a]'
                        : 'text-[#c8a45d]'
                  }
                />
                <span>
                  {totalTokens}
                  <span
                    className={
                      isTokenOver
                        ? 'text-[#e48c98]/80'
                        : isTokenWarn
                          ? 'text-[#bfa058]'
                          : 'text-[#7c7362]'
                    }
                  >
                    /{MAX_TOKENS}
                  </span>
                </span>
              </span>

              {player.nobles.length > 0 && (
                <>
                  <span
                    aria-hidden="true"
                    className="w-px h-3 bg-[#c8a45d]/28"
                  />
                  <AcquiredNoblesMiniStrip nobles={player.nobles} size={18} />
                </>
              )}

              {connectionMode === 'remote' && (
                <>
                  <span
                    aria-hidden="true"
                    className="w-px h-3 bg-[#c8a45d]/28"
                  />
                  <span
                    title={`当前网络延迟 ${formatLatencyMs(myLatencyMs)}`}
                    className={`inline-flex items-center gap-0.5 text-[10.5px] font-semibold tabular-nums ${getLatencyToneClass(myLatencyMs)}`}
                  >
                    <Wifi size={10.5} strokeWidth={1.85} absoluteStrokeWidth />
                    <span>{formatLatencyMs(myLatencyMs)}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <BrassPillarDivider />

        {/* Zone 2 (Centerpiece): Generous Velvet Tray holding 5 Gem Mine Stations + Gold Bullion Well */}
        <div className="relative z-10 flex items-center gap-3.5 p-[7px] hud-tray-recess shrink-0">
          <div className="flex items-center gap-3.5 pr-[8px]">
            {GEM_COLORS.map((color) => {
              const gemImpact =
                [...activeImpacts]
                  .reverse()
                  .find((item) => item.kind === 'card' && item.bonus === color) ??
                null;
              return (
                <GemPieceCluster
                  key={color}
                  color={color}
                  bonus={bonuses[color]}
                  tokens={player.tokens[color]}
                  impact={gemImpact}
                />
              );
            })}
          </div>

          {/* Thin vertical brass divider separating the 5 mines from Wild Gold */}
          <span
            aria-hidden="true"
            className="h-[44px] w-px bg-gradient-to-b from-transparent via-[#c8a45d]/48 to-transparent shrink-0"
          />

          <div className="pr-[2px]">
            <GoldBullionWell count={player.tokens.gold} />
          </div>
        </div>

        <BrassPillarDivider />

        {/* Zone 3 (Right): 3 Recessed Reserve Card Pockets (purely iconic, zero text labels) */}
        <div className="relative z-10 flex items-center gap-2 shrink-0">
          {Array.from({ length: MAX_RESERVED_CARDS }, (_, idx) => {
            const card = hideReservesForHandoff ? undefined : player.reserved[idx];
            if (!card) {
              return (
                <ReserveSlot
                  key={`empty-${idx}`}
                  affordMode="none"
                  isSelected={false}
                />
              );
            }

            const payment = isMyTurn ? calculateCardPayment(player, card) : null;
            const affordMode: 'none' | 'direct' | 'gold' =
              payment && payment.canAfford
                ? payment.goldNeeded > 0
                  ? 'gold'
                  : 'direct'
                : 'none';
            const isSelected =
              inspected?.kind === 'reserved' && inspected.card.id === card.id;

            return (
              <ReserveSlot
                key={card.id}
                card={card}
                affordMode={affordMode}
                isSelected={isSelected}
                onSelect={() =>
                  inspectTarget({
                    kind: 'reserved',
                    playerIndex: primaryPlayerIndex,
                    card,
                  })
                }
              />
            );
          })}
        </div>
      </div>
    </footer>
  );
}
