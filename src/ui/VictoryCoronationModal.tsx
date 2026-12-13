import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Home, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import {
  GEM_COLORS,
  GEM_META,
  GemColor,
  PlayerState,
  getPlayerBonuses,
  getPlayerPoints,
} from '../game-core';
import {
  NOBLE_VISIT_IMPACT_DELAY_MS,
  useGameStore,
} from '../store/useGameStore';
import { AcquiredNoblesMiniStrip } from './CelebrationOverlay';
import { GemCutIcon } from './GemBadge';
import { PlayerAvatar } from './PlayerAvatar';

const BUTTON_MOTION =
  'transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

const GEM_DOT_BG: Record<GemColor, string> = {
  white: '#ede7d8',
  blue: '#4d8ef0',
  green: '#2eb57d',
  red: '#df4a60',
  black: '#7d758c',
};

interface FoilParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  aspect: number;
  rot: number;
  vRot: number;
  flip: number;
  vFlip: number;
  color: string;
  shape: 'foil' | 'diamond' | 'spark';
  alpha: number;
  life: number;
  maxLife: number;
  ambient: boolean;
}

const FOIL_PALETTE = [
  '#fff4cc',
  '#f8dc8c',
  '#e7be58',
  '#d29f3a',
  '#ffe9a8',
  '#f0c869',
];

const GEM_SPARK_PALETTE = [
  '#fff8e6', // diamond
  '#6db0ff', // sapphire
  '#4be09d', // emerald
  '#ff6c82', // ruby
];

/**
 * High-DPI, single-canvas 24k Venetian gold-leaf & faceted gem celebratory shower.
 * Fires two choreographed coronation fountains (on reveal & on crown descent), then
 * settles into serene ambient sunlit gold dust with near-zero GPU/CPU load.
 */
function VictoryGoldShowerCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const particles: FoilParticle[] = [];

    const spawnCoronationBurst = (count: number, spreadBoost = 1) => {
      const originX = width * 0.5;
      const originY = Math.min(height * 0.36, 320);

      for (let i = 0; i < count; i++) {
        const isGemSpark = i % 6 === 0;
        // Dual royal fountains fanning both upward AND generously outward past the card flanks
        const side = i % 2 === 0 ? 1 : -1;
        const isFlankJet = i % 3 === 0;
        const baseAngle = isFlankJet
          ? -Math.PI * 0.5 + side * (0.72 + Math.random() * 0.62)
          : -Math.PI * 0.5 + side * (0.12 + Math.random() * 0.72);
        const speed = (isFlankJet ? 360 + Math.random() * 480 : 240 + Math.random() * 440) * spreadBoost;

        particles.push({
          x: originX + side * (isFlankJet ? 90 + Math.random() * 70 : Math.random() * 52),
          y: originY + (Math.random() - 0.5) * 34,
          vx: Math.cos(baseAngle) * speed,
          vy: Math.sin(baseAngle) * speed - (isFlankJet ? 40 : 75),
          size: isGemSpark ? 4.8 + Math.random() * 4.8 : 5.2 + Math.random() * 6.8,
          aspect: isGemSpark ? 1 : 0.48 + Math.random() * 0.42,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 6.2,
          flip: Math.random() * Math.PI * 2,
          vFlip: 4.5 + Math.random() * 6.5,
          color: isGemSpark
            ? GEM_SPARK_PALETTE[i % GEM_SPARK_PALETTE.length]
            : FOIL_PALETTE[i % FOIL_PALETTE.length],
          shape: isGemSpark ? 'diamond' : i % 4 === 0 ? 'spark' : 'foil',
          alpha: 0.96,
          life: 0,
          maxLife: 2.6 + Math.random() * 1.9,
          ambient: false,
        });
      }
    };

    const seedAmbientEmbers = (count: number) => {
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 14,
          vy: -(12 + Math.random() * 22),
          size: 2.2 + Math.random() * 3.2,
          aspect: 1,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 1.4,
          flip: Math.random() * Math.PI * 2,
          vFlip: 1.8 + Math.random() * 2.4,
          color: FOIL_PALETTE[i % FOIL_PALETTE.length],
          shape: 'spark',
          alpha: 0.25 + Math.random() * 0.42,
          life: Math.random() * 4,
          maxLife: 6 + Math.random() * 4,
          ambient: true,
        });
      }
    };

    // Wave 1: Grand reveal burst
    spawnCoronationBurst(78, 1.04);
    seedAmbientEmbers(30);

    // Wave 2: Synchronized golden salvo right as the Sovereign Crown lands (~460ms)
    const secondBurstTimer = window.setTimeout(() => {
      spawnCoronationBurst(60, 0.94);
    }, 460);

    let lastTime = performance.now();

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden) {
        lastTime = now;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;

        if (!p.ambient) {
          if (p.life >= p.maxLife || p.y > height + 40) {
            particles.splice(i, 1);
            continue;
          }
          const drag = Math.pow(0.24, dt);
          p.vx *= drag;
          p.vy = p.vy * Math.pow(0.42, dt) + 210 * dt;
          p.x += p.vx * dt + Math.sin(p.flip * 0.7) * 26 * dt;
          p.y += p.vy * dt;
          p.rot += p.vRot * dt;
          p.flip += p.vFlip * dt;
        } else {
          p.x += p.vx * dt + Math.sin(p.flip * 0.5) * 8 * dt;
          p.y += p.vy * dt;
          p.rot += p.vRot * dt;
          p.flip += p.vFlip * dt;
          if (p.y < -20) {
            p.y = height + 16;
            p.x = Math.random() * width;
          }
          if (p.x < -20) p.x = width + 16;
          if (p.x > width + 20) p.x = -16;
        }

        const lifeT = p.ambient ? 0.5 : p.life / p.maxLife;
        const fade = p.ambient
          ? 0.45 + 0.55 * Math.sin(p.flip)
          : lifeT < 0.08
            ? lifeT / 0.08
            : lifeT > 0.68
              ? Math.max(0, (1 - lifeT) / 0.32)
              : 1;
        const opacity = p.alpha * fade;
        if (opacity <= 0.01) continue;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = opacity;
        ctx.fillStyle = p.color;

        if (p.shape === 'foil') {
          const w = p.size;
          const h = Math.max(1.2, p.size * p.aspect * Math.abs(Math.cos(p.flip)));
          ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
        } else if (p.shape === 'diamond') {
          const r = p.size * (0.65 + 0.35 * Math.abs(Math.cos(p.flip)));
          ctx.beginPath();
          ctx.moveTo(0, -r);
          ctx.lineTo(r * 0.72, 0);
          ctx.lineTo(0, r);
          ctx.lineTo(-r * 0.72, 0);
          ctx.closePath();
          ctx.fill();
        } else {
          // 4-point Renaissance star sparkle
          const r = p.size;
          const inner = r * 0.28;
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const rad = k % 2 === 0 ? r : inner;
            const ang = (k * Math.PI) / 4;
            const px = Math.cos(ang) * rad;
            const py = Math.sin(ang) * rad;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      window.clearTimeout(secondBurstTimer);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 w-full h-full z-0"
    />
  );
}

/** Smooth cubic ease-out score rollup for the 1st-place champion prestige seal */
function useAnimatedScore(target: number, durationMs = 880, delayMs = 240): number {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      setValue(target);
      return;
    }

    let rafId = 0;
    const startTimer = window.setTimeout(() => {
      const startTime = performance.now();
      const step = (now: number) => {
        const u = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - u, 3);
        setValue(Math.round(target * eased));
        if (u < 1) {
          rafId = requestAnimationFrame(step);
        }
      };
      rafId = requestAnimationFrame(step);
    }, delayMs);

    return () => {
      window.clearTimeout(startTimer);
      cancelAnimationFrame(rafId);
    };
  }, [target, durationMs, delayMs]);

  return value;
}

/** Sculpted 24k Sovereign Jeweled Crown SVG descending onto the 1st-place medallion */
function SovereignCrownIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      width="44"
      height="30"
      viewBox="0 0 44 30"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="crownGoldGrad" x1="22" y1="2" x2="22" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff4cb" />
          <stop offset="48%" stopColor="#ebc669" />
          <stop offset="100%" stopColor="#9c7021" />
        </linearGradient>
      </defs>
      <path
        d="M4.5 23.5L2.5 9.5L12.5 16L22 4.5L31.5 16L41.5 9.5L39.5 23.5H4.5Z"
        fill="url(#crownGoldGrad)"
        stroke="#fff3c8"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <rect
        x="4.5"
        y="23.5"
        width="35"
        height="4.2"
        rx="2.1"
        fill="url(#crownGoldGrad)"
        stroke="#4b320a"
        strokeWidth="0.9"
      />
      {/* Jewel finials */}
      <circle cx="22" cy="4.2" r="2.5" fill="#fff6d4" stroke="#7d5614" strokeWidth="0.8" />
      <circle cx="2.8" cy="9.2" r="2.1" fill="#f7dd92" stroke="#7d5614" strokeWidth="0.8" />
      <circle cx="41.2" cy="9.2" r="2.1" fill="#f7dd92" stroke="#7d5614" strokeWidth="0.8" />
      {/* Embedded Renaissance gemstones on the band */}
      <circle cx="22" cy="18.2" r="2.3" fill="#df3d57" stroke="#fff0c6" strokeWidth="0.7" />
      <circle cx="13.5" cy="19.8" r="1.7" fill="#3e84ec" stroke="#fff0c6" strokeWidth="0.6" />
      <circle cx="30.5" cy="19.8" r="1.7" fill="#27b578" stroke="#fff0c6" strokeWidth="0.6" />
    </svg>
  );
}

/**
 * Grand Renaissance Coronation Victory Modal with dedicated 1st-place hero ceremony,
 * descending jeweled crown, 24k gold-leaf particle shower, animated prestige roll-up,
 * permanent gem & noble spoils showcase, and staggered standings ledger.
 */
export function VictoryCoronationModal() {
  const game = useGameStore((s) => s.game);
  const connectionMode = useGameStore((s) => s.connectionMode);
  const room = useGameStore((s) => s.room);
  const localSeatIndex = useGameStore((s) => s.localSeatIndex);
  const nobleVisitEffects = useGameStore((s) => s.nobleVisitEffects);
  const vfxTimeScale = useGameStore((s) => s.vfxTimeScale);
  const startNewGame = useGameStore((s) => s.startNewGame);
  const rematchOnlineGame = useGameStore((s) => s.rematchOnlineGame);
  const leaveOnlineRoom = useGameStore((s) => s.leaveOnlineRoom);
  const returnToMainHall = useGameStore((s) => s.returnToMainHall);
  const setShowSetupModal = useGameStore((s) => s.setShowSetupModal);

  const [revealed, setRevealed] = useState(false);

  const isGameOver = game.phase === 'GAME_OVER';
  const hasPendingNobleReveal = nobleVisitEffects.some((n) => n.pendingReveal);

  useEffect(() => {
    if (!isGameOver) {
      setRevealed(false);
      return;
    }
    if (revealed) return;
    // Wait until a background-tab noble visit has resumed and landed before raising the victory curtain
    if (hasPendingNobleReveal) {
      return;
    }
    const now = performance.now();
    const scale = Math.max(0.05, vfxTimeScale);
    let maxNobleRemainingMs = 0;
    for (const n of nobleVisitEffects) {
      const finishAt =
        n.createdAt + (n.startDelayMs + NOBLE_VISIT_IMPACT_DELAY_MS + 480) / scale;
      const rem = finishAt - now;
      if (rem > maxNobleRemainingMs) maxNobleRemainingMs = rem;
    }
    const delayMs =
      maxNobleRemainingMs > 180 ? Math.ceil(maxNobleRemainingMs) : 380;
    const timer = window.setTimeout(() => setRevealed(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [isGameOver, revealed, hasPendingNobleReveal, nobleVisitEffects, vfxTimeScale, game.seq]);

  const ranked = useMemo(() => {
    return game.players
      .map((player, seatIndex) => ({
        player,
        seatIndex,
        points: getPlayerPoints(player),
        bonuses: getPlayerBonuses(player),
        isWinner: game.winnerIds.includes(player.id),
      }))
      .sort((a, b) => {
        if (b.points !== a.points) return b.points - a.points;
        return a.player.cards.length - b.player.cards.length;
      });
  }, [game.players, game.winnerIds]);

  const winners = ranked.filter((r) => r.isWinner);
  const primaryWinner = winners[0] ?? ranked[0];
  const runnerUp = ranked.find((r) => !r.isWinner) ?? null;
  const wonByFewestCards =
    Boolean(primaryWinner && runnerUp && primaryWinner.points === runnerUp.points);

  const animatedChampionPts = useAnimatedScore(
    revealed && primaryWinner ? primaryWinner.points : 0,
    860,
    260,
  );

  if (!isGameOver || !revealed || !primaryWinner) return null;

  const isRemote = connectionMode === 'remote' && room !== null;
  const isRemoteHost = isRemote && localSeatIndex === room.hostSeatIndex;

  const isTieWin = winners.length > 1;
  const winnerDisplayNames = winners.map((w) => w.player.name).join('、');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="璀璨加冕结算"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#090705]/78 backdrop-blur-[8px] victory-backdrop-enter overflow-y-auto"
    >
      {/* Full-viewport 24k gold-leaf & faceted gem celebratory canvas */}
      <VictoryGoldShowerCanvas />

      {/* Centerpiece Chamfered Antique-Brass & Ebony-Velvet Coronation Stage */}
      <div className="relative z-10 w-full max-w-[560px] my-auto victory-stage-enter">
        <div className="relative hud-noble-banner-shadow">
          {/* Outer architectural chamfered plinth */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-[18px] bg-gradient-to-b from-[#241b11]/97 via-[#15100b]/98 to-[#0e0b08]/99 border border-[#e6c372]/55 shadow-[0_28px_80px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,245,212,0.28)]"
          />

          {/* Sweeping diagonal 24k metallic gold sheen across the charter */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[18px] overflow-hidden"
          >
            <div
              className="absolute inset-y-0 w-[44%] victory-gold-sheen"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,235,176,0.22) 50%, transparent 100%)',
              }}
            />
          </div>

          {/* Top & bottom hammered 24k gold crown rails */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-8 right-8 h-[2px]"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, #f6de99 50%, transparent 100%)',
            }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-10 right-10 h-[1.5px]"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(232,197,114,0.68) 50%, transparent 100%)',
            }}
          />

          {/* Content Container */}
          <div className="relative z-10 px-4 sm:px-6 pt-5 sm:pt-6 pb-5 flex flex-col max-h-[92vh] overflow-y-auto">
            {/* ============================================================
                1. GRAND 1ST-PLACE CHAMPION CORONATION STAGE
               ============================================================ */}
            <div className="relative flex flex-col items-center text-center pb-5 border-b border-[#e6d5b2]/[0.14] overflow-hidden rounded-[12px]">
              {/* Warm sunlit cathedral spotlight & rotating conic rays behind champion */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-[94px] left-1/2 w-[360px] h-[360px] -translate-x-1/2 -translate-y-1/2"
              >
                <div
                  className="absolute inset-0 rounded-full opacity-45"
                  style={{
                    background:
                      'radial-gradient(circle, rgba(246,208,116,0.34) 0%, rgba(212,162,64,0.12) 42%, transparent 72%)',
                  }}
                />
                <div
                  className="absolute top-1/2 left-1/2 w-[300px] h-[300px] rounded-full opacity-35 victory-sunburst-spin"
                  style={{
                    background:
                      'repeating-conic-gradient(from 0deg, rgba(252,226,152,0.34) 0deg 10deg, transparent 10deg 30deg)',
                    maskImage:
                      'radial-gradient(circle, black 22%, transparent 70%)',
                    WebkitMaskImage:
                      'radial-gradient(circle, black 22%, transparent 70%)',
                  }}
                />
                <div
                  className="absolute top-1/2 left-1/2 w-[260px] h-[260px] rounded-full opacity-25 victory-sunburst-counter"
                  style={{
                    background:
                      'repeating-conic-gradient(from 15deg, rgba(245,204,104,0.28) 0deg 7deg, transparent 7deg 30deg)',
                    maskImage:
                      'radial-gradient(circle, black 18%, transparent 66%)',
                    WebkitMaskImage:
                      'radial-gradient(circle, black 18%, transparent 66%)',
                  }}
                />
              </div>

              {/* Top Eyebrow Seal */}
              <div className="relative z-10 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-b from-[#453216]/95 to-[#24190a]/95 border border-[#f2d68a]/65 shadow-[0_4px_14px_rgba(0,0,0,0.55)]">
                <Trophy
                  size={12}
                  strokeWidth={2}
                  absoluteStrokeWidth
                  className="text-[#fae29c]"
                />
                <span className="font-display text-[11px] font-bold tracking-[0.18em] text-[#fce7ae] leading-none">
                  {isTieWin ? '并列璀璨桂冠' : '第一名 璀璨加冕'}
                </span>
                <Sparkles
                  size={11}
                  strokeWidth={2}
                  absoluteStrokeWidth
                  className="text-[#f0cf78]"
                />
              </div>

              {/* Champion Medallion(s) with Descending Jeweled Sovereign Crown + Halo Shockwaves */}
              <div className="relative z-10 mt-8 mb-3 flex items-center justify-center gap-5">
                {winners.map((w) => (
                  <div
                    key={w.player.id}
                    className="relative flex flex-col items-center victory-portrait-enter"
                  >
                    {/* Twin expanding 24k coronation shockwaves triggered when crown lands */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-[-6px] rounded-full border-2 border-[#fae096]/90 shadow-[0_0_24px_rgba(248,216,128,0.68)] victory-halo-ring-a"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-[-12px] rounded-full border border-[#e3b548]/75 shadow-[0_0_32px_rgba(232,184,74,0.55)] victory-halo-ring-b"
                    />

                    {/* Descending 24k Sovereign Jeweled Crown */}
                    <div className="pointer-events-none absolute -top-[24px] left-1/2 z-20 drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)] victory-crown-drop">
                      <SovereignCrownIcon />
                    </div>

                    {/* Ornate hammered gold laurel-rim portrait medallion */}
                    <div className="relative rounded-full p-[3.5px] bg-gradient-to-b from-[#fff1be] via-[#dfb44d] to-[#7c5615] victory-champion-ring">
                      <div className="rounded-full p-[2px] bg-[#16100a]">
                        <PlayerAvatar
                          playerIndex={w.seatIndex}
                          name={w.player.name}
                          active
                          size={isTieWin ? 72 : 86}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Champion Name & Animated Prestige Crest */}
              <div className="relative z-10 mt-1 flex flex-col items-center">
                <h2
                  className="font-display text-[25px] sm:text-[29px] font-extrabold tracking-wide leading-tight bg-gradient-to-b from-[#fff9e3] via-[#f6dd97] to-[#cfa041] bg-clip-text text-transparent drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)] max-w-[92vw] truncate px-2"
                  title={winnerDisplayNames}
                >
                  {winnerDisplayNames}
                </h2>

                <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                  {/* Animated Prestige Score Seal */}
                  <div className="inline-flex items-baseline gap-1 px-3.5 py-1 rounded-full bg-gradient-to-b from-[#453317]/95 to-[#21170a]/95 border border-[#f2d68a]/72 shadow-[inset_0_1px_0_rgba(255,248,220,0.34),0_4px_14px_rgba(0,0,0,0.6)]">
                    <span className="font-display text-[22px] font-extrabold text-[#fff2c2] tabular-nums leading-none">
                      {animatedChampionPts}
                    </span>
                    <span className="text-[11px] font-semibold text-[#e6c778] tracking-wider">
                      声望
                    </span>
                  </div>

                  {wonByFewestCards && (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#382712]/90 border border-[#e6c473]/55 text-[11px] font-semibold text-[#f5de9d]">
                      同分少卡胜出
                    </span>
                  )}

                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-white/[0.05] border border-[#e6d5b2]/[0.14] text-[11px] text-[#cdc1ac] tabular-nums">
                    历经 {game.round} 轮商战
                  </span>
                </div>

                {/* Champion's Royal Treasury: 5 Permanent Gem Mines + Acquired Nobles */}
                {!isTieWin && (
                  <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5 px-3 py-1.5 rounded-[10px] bg-black/35 border border-[#d6b873]/22">
                    <div className="flex items-center gap-2">
                      {GEM_COLORS.map((color) => {
                        const count = primaryWinner.bonuses[color];
                        return (
                          <span
                            key={color}
                            title={`${GEM_META[color].label}永久加成 ${count}`}
                            className={`inline-flex items-center gap-0.5 tabular-nums text-[12px] font-bold ${
                              count > 0 ? 'text-[#f6edd9]' : 'text-[#7c7362]/65'
                            }`}
                          >
                            <GemCutIcon
                              color={color}
                              size={13}
                              className={count > 0 ? '' : 'opacity-45'}
                            />
                            <span>{count}</span>
                          </span>
                        );
                      })}
                    </div>

                    <span
                      aria-hidden="true"
                      className="w-px h-3.5 bg-[#d6b873]/28"
                    />

                    <span className="text-[11.5px] font-medium text-[#d4c8b2] tabular-nums">
                      {primaryWinner.player.cards.length} 张发展卡
                    </span>

                    {primaryWinner.player.nobles.length > 0 && (
                      <>
                        <span
                          aria-hidden="true"
                          className="hidden sm:inline-block w-px h-3.5 bg-[#d6b873]/28"
                        />
                        <AcquiredNoblesMiniStrip
                          nobles={primaryWinner.player.nobles}
                          size={20}
                        />
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ============================================================
                2. STAGGERED ARCHITECTURAL STANDINGS LEDGER
               ============================================================ */}
            <div className="my-3.5 flex flex-col gap-2">
              {ranked.map((entry, idx) => {
                const rank = idx + 1;
                const rankBadgeStyle = entry.isWinner
                  ? 'bg-gradient-to-b from-[#fae298] to-[#ba8a2e] text-[#1a1206] border-[#fff2c6]/80 shadow-[0_2px_10px_rgba(240,198,98,0.45)]'
                  : rank === 2
                    ? 'bg-gradient-to-b from-[#dce2ec] to-[#8792a4] text-[#14171d] border-[#f0f4fa]/60'
                    : rank === 3
                      ? 'bg-gradient-to-b from-[#dfad82] to-[#8d5c33] text-[#1c1209] border-[#f2ccb0]/55'
                      : 'bg-white/[0.06] text-[#a79c88] border-[#e6d5b2]/18';

                return (
                  <div
                    key={entry.player.id}
                    style={{ animationDelay: `${300 + idx * 75}ms` }}
                    className={`victory-row-enter flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-[11px] border ${
                      entry.isWinner
                        ? 'bg-gradient-to-r from-[#3a2a13]/88 via-[#261c0e]/85 to-[#1b140c]/88 border-[#eccb78]/62 shadow-[inset_0_1px_0_rgba(255,246,216,0.22),0_6px_18px_rgba(0,0,0,0.42)]'
                        : 'bg-white/[0.03] border-[#e6d5b2]/[0.10]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-[24px] h-[24px] rounded-full border font-display text-[12px] font-extrabold inline-flex items-center justify-center shrink-0 tabular-nums ${rankBadgeStyle}`}
                      >
                        {entry.isWinner ? (
                          <Crown
                            size={12.5}
                            strokeWidth={2.3}
                            absoluteStrokeWidth
                          />
                        ) : (
                          rank
                        )}
                      </span>

                      <PlayerAvatar
                        playerIndex={entry.seatIndex}
                        name={entry.player.name}
                        active={entry.isWinner}
                        size={32}
                      />

                      <div className="min-w-0 flex flex-col">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-[13.5px] font-bold truncate leading-tight ${
                              entry.isWinner ? 'text-[#fff4d4]' : 'text-[#ebe2cf]'
                            }`}
                          >
                            {entry.player.name}
                          </span>
                          {entry.isWinner && (
                            <span className="px-1.5 py-[1px] rounded-full bg-[#e2c57a]/22 border border-[#f2d68a]/52 text-[9.5px] font-bold text-[#fae5a5] leading-tight shrink-0">
                              胜出
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex items-center flex-wrap gap-2 text-[11px] text-[#9b907d] tabular-nums leading-none">
                          <span>{entry.player.cards.length} 卡</span>
                          {/* Compact 5-gem permanent bonus color dots */}
                          <span className="inline-flex items-center gap-1">
                            {GEM_COLORS.map((c) => {
                              const n = entry.bonuses[c];
                              if (n <= 0) return null;
                              return (
                                <span
                                  key={c}
                                  title={`${GEM_META[c].label} +${n}`}
                                  className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#d9ceb8]"
                                >
                                  <span
                                    style={{ backgroundColor: GEM_DOT_BG[c] }}
                                    className="w-[7px] h-[7px] rounded-[2px] inline-block border border-black/40"
                                  />
                                  <span>{n}</span>
                                </span>
                              );
                            })}
                          </span>
                          {entry.player.nobles.length > 0 && (
                            <AcquiredNoblesMiniStrip
                              nobles={entry.player.nobles}
                              size={16}
                            />
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-baseline gap-1 shrink-0 tabular-nums">
                      <span
                        className={`font-display font-extrabold leading-none ${
                          entry.isWinner
                            ? 'text-[24px] text-[#fce7a6] [text-shadow:0_0_12px_rgba(246,210,118,0.42)]'
                            : 'text-[20px] text-[#d9c38c]'
                        }`}
                      >
                        {entry.points}
                      </span>
                      <span className="text-[10px] text-[#9b907d]">分</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* ============================================================
                3. ACTION FOOTER
               ============================================================ */}
            <div className="flex gap-2.5 pt-1">
              {isRemote ? (
                <>
                  {isRemoteHost ? (
                    <button
                      type="button"
                      onClick={rematchOnlineGame}
                      style={{
                        boxShadow:
                          'inset 0 1px 0 rgba(255, 250, 232, 0.55), 0 8px 22px rgba(0, 0, 0, 0.5)',
                      }}
                      className={`flex-1 py-2.5 rounded-[10px] bg-gradient-to-b from-[#efd488] to-[#cca043] hover:from-[#f6df9d] hover:to-[#d9ae51] border border-[#fff0c2]/68 text-[#171209] text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${BUTTON_MOTION}`}
                    >
                      <RotateCcw size={15} strokeWidth={1.9} absoluteStrokeWidth />
                      <span>房主再来一局</span>
                    </button>
                  ) : (
                    <div className="flex-1 py-2.5 px-3 rounded-[10px] bg-white/[0.04] border border-[#e6d5b2]/[0.12] text-center text-[12.5px] text-[#d6cbb7]">
                      等待房主开启下一局
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={leaveOnlineRoom}
                    className={`px-4 py-2.5 rounded-[10px] bg-white/[0.05] border border-[#e6d5b2]/[0.14] hover:bg-white/[0.10] hover:border-[#d47482]/45 text-[#e8dfd0] hover:text-[#f4c6cd] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${BUTTON_MOTION}`}
                  >
                    <Home size={14} strokeWidth={1.85} absoluteStrokeWidth />
                    <span>返回主厅</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      startNewGame(
                        game.players.map((p: PlayerState) => ({
                          id: p.id,
                          name: p.name,
                          type: p.type,
                        })),
                        { winningPoints: game.winningPoints },
                      )
                    }
                    style={{
                      boxShadow:
                        'inset 0 1px 0 rgba(255, 250, 232, 0.55), 0 8px 22px rgba(0, 0, 0, 0.5)',
                    }}
                    className={`flex-1 py-2.5 rounded-[10px] bg-gradient-to-b from-[#efd488] to-[#cca043] hover:from-[#f6df9d] hover:to-[#d9ae51] border border-[#fff0c2]/68 text-[#171209] text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${BUTTON_MOTION}`}
                  >
                    <RotateCcw size={15} strokeWidth={1.9} absoluteStrokeWidth />
                    <span>再来一局</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSetupModal(true, 'local')}
                    className={`px-4 py-2.5 rounded-[10px] bg-white/[0.05] border border-[#e6d5b2]/[0.14] hover:bg-white/[0.10] hover:border-[#d6b873]/45 text-[#e8dfd0] hover:text-[#faf4e8] text-[13px] font-medium cursor-pointer ${BUTTON_MOTION}`}
                  >
                    调整席位
                  </button>
                  <button
                    type="button"
                    onClick={returnToMainHall}
                    className={`px-3.5 py-2.5 rounded-[10px] bg-white/[0.04] border border-[#e6d5b2]/[0.12] hover:bg-white/[0.09] text-[#cfc5b2] hover:text-[#faf4e8] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${BUTTON_MOTION}`}
                  >
                    <Home size={14} strokeWidth={1.85} absoluteStrokeWidth />
                    <span>主厅</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
