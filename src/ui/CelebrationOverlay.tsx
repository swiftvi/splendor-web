import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Crown } from 'lucide-react';
import type { NobleTile } from '../game-core';
import { getNobleArtUrl } from '../scene/textures/artCatalog';
import {
  DockImpactEvent,
  NOBLE_VISIT_IMPACT_DELAY_MS,
  NobleVisitEffect,
  useGameStore,
} from '../store/useGameStore';
import { useDeviceLayout } from '../utils/device';
import { PlayerAvatar } from './PlayerAvatar';
import { getPlayerSeatScreenPoint } from './seatAnchors';

const EDGE_HINT_LABEL: Record<'bottom' | 'top' | 'left' | 'right', string> = {
  left: '左侧席位',
  right: '右侧席位',
  top: '上方席位',
  bottom: '下方席位',
};

/**
 * Fires transient HUD arrival pulses on a player's dock/console synchronized
 * precisely with the 3D card/noble flight arrival timestamp (`triggerAt`).
 * Uses only one-shot timers (zero continuous RAF or idle overhead).
 */
export function useActiveDockImpacts(playerId: string): DockImpactEvent[] {
  const dockImpacts = useGameStore((s) => s.dockImpacts);
  const vfxTimeScale = useGameStore((s) => s.vfxTimeScale);
  const [activeImpacts, setActiveImpacts] = useState<DockImpactEvent[]>([]);
  const scheduledRef = useRef<
    Map<string, { triggerAt: number; fireTimer: number; clearTimer?: number }>
  >(new Map());

  useEffect(() => {
    const scheduled = scheduledRef.current;
    return () => {
      for (const entry of scheduled.values()) {
        window.clearTimeout(entry.fireTimer);
        if (entry.clearTimer !== undefined) window.clearTimeout(entry.clearTimer);
      }
      scheduled.clear();
    };
  }, []);

  useEffect(() => {
    const scale = Math.max(0.05, vfxTimeScale);
    const now = performance.now();
    const scheduled = scheduledRef.current;

    for (const impact of dockImpacts) {
      if (impact.playerId !== playerId) continue;
      if (impact.pendingReveal) continue;

      const existing = scheduled.get(impact.id);
      if (existing) {
        // Already scheduled at the same timestamp; keep intact
        if (Math.abs(existing.triggerAt - impact.triggerAt) < 25) continue;
        // Clock was rebased (e.g., macOS window un-occluded): cancel old timer and reschedule cleanly
        window.clearTimeout(existing.fireTimer);
        if (existing.clearTimer !== undefined) {
          window.clearTimeout(existing.clearTimer);
        }
        scheduled.delete(impact.id);
      }

      const delayMs = Math.max(0, Math.round(impact.triggerAt - now));
      const holdMs = Math.round(
        (impact.kind === 'noble' ? 1720 : 960) / scale,
      );

      const entry: { triggerAt: number; fireTimer: number; clearTimer?: number } = {
        triggerAt: impact.triggerAt,
        fireTimer: 0,
      };
      entry.fireTimer = window.setTimeout(() => {
        setActiveImpacts((prev) => [
          ...prev.filter((item) => item.id !== impact.id).slice(-4),
          impact,
        ]);

        entry.clearTimer = window.setTimeout(() => {
          setActiveImpacts((prev) => prev.filter((item) => item.id !== impact.id));
        }, holdMs);
      }, delayMs);

      scheduled.set(impact.id, entry);
    }

    // Prune tracked entries once removed from store
    const liveIds = new Set(dockImpacts.map((d) => d.id));
    for (const [id, entry] of scheduled.entries()) {
      if (!liveIds.has(id)) {
        window.clearTimeout(entry.fireTimer);
        if (entry.clearTimer !== undefined) window.clearTimeout(entry.clearTimer);
        scheduled.delete(id);
      }
    }
  }, [dockImpacts, playerId, vfxTimeScale]);

  return activeImpacts;
}

/**
 * Persistent miniature gilded portrait medallions of acquired nobles on any player seat.
 * Gives every viewer an instant static cue of WHO owns WHICH nobles even after the flight settles.
 */
export function AcquiredNoblesMiniStrip({
  nobles,
  size = 18,
}: {
  nobles: readonly NobleTile[];
  size?: number;
}) {
  if (nobles.length === 0) return null;
  const names = nobles.map((n) => n.name).join('、');

  return (
    <span
      title={`已获贵族 ${nobles.length} 位：${names}`}
      aria-label={`已获贵族 ${nobles.length} 位：${names}`}
      className="inline-flex items-center gap-1 shrink-0"
    >
      <span className="inline-flex items-center -space-x-1.5">
        {nobles.slice(0, 3).map((noble) => (
          <span
            key={noble.id}
            style={{ width: size, height: size }}
            className="rounded-full p-[1px] bg-gradient-to-b from-[#f6e0a2] via-[#c89e48] to-[#6a4e1c] shadow-[0_1px_4px_rgba(0,0,0,0.75)] inline-flex shrink-0"
          >
            <img
              src={getNobleArtUrl(noble.id)}
              alt={noble.name}
              className="w-full h-full rounded-full object-cover object-top bg-[#18120c]"
            />
          </span>
        ))}
      </span>
      <span className="inline-flex items-center gap-0.5 text-[#f0d27d] font-bold tabular-nums leading-none">
        <Crown
          size={Math.max(10, Math.round(size * 0.62))}
          strokeWidth={1.9}
          absoluteStrokeWidth
          className="shrink-0 fill-[#e2c57a]/25"
        />
        <span>{nobles.length}</span>
      </span>
    </span>
  );
}

/**
 * Floating Royal Arrival Callout anchored directly onto the recipient's seat panel
 * at the exact moment the 3D noble plaque lands (`impact.triggerAt`).
 */
export function NobleSeatArrivalCallout({
  impact,
  positionClass,
}: {
  impact: DockImpactEvent;
  positionClass: string;
}) {
  if (impact.kind !== 'noble') return null;
  const artUrl = impact.nobleId ? getNobleArtUrl(impact.nobleId) : null;

  return (
    <div
      key={`noble-arrival-${impact.id}`}
      aria-hidden="true"
      className={`pointer-events-none absolute z-50 whitespace-nowrap hud-noble-arrival-pill ${positionClass}`}
    >
      <div className="flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 rounded-full bg-gradient-to-b from-[#332411]/97 to-[#171008]/98 border border-[#f2d68a]/82 shadow-[0_6px_20px_rgba(0,0,0,0.86),0_0_18px_rgba(244,210,120,0.42)]">
        {artUrl && (
          <span className="w-[22px] h-[22px] rounded-full p-[1.5px] bg-gradient-to-b from-[#f9e5ac] to-[#a67c2c] shrink-0">
            <img
              src={artUrl}
              alt=""
              className="w-full h-full rounded-full object-cover object-top bg-[#18120c]"
            />
          </span>
        )}
        <span className="text-[11px] font-semibold text-[#faf0d7] leading-none">
          {impact.nobleName ?? '贵族来访'}
        </span>
        <span className="font-display text-[12px] font-extrabold text-[#fce59f] tabular-nums leading-none">
          +{impact.points}
        </span>
      </div>
    </div>
  );
}

/**
 * Non-blocking Florentine Sovereign Decree Ribbon rendered during a Royal Patronage Visit.
 * - When the local player earns a noble: celebrates "亲临你的商行".
 * - When ANOTHER player earns a noble (online teammate, AI, or co-player): displays BOTH
 *   the Noble's portrait AND the winning player's Renaissance avatar connected by a directional
 *   golden arrow + seat location hint so ownership is 100% unmistakable at a glance.
 */
function NobleCoronationRibbon({ effect }: { effect: NobleVisitEffect }) {
  const vfxTimeScale = useGameStore((s) => s.vfxTimeScale);
  const [stage, setStage] = useState<'enter' | 'visible' | 'exit'>('enter');
  const [seatEdge, setSeatEdge] = useState<'bottom' | 'top' | 'left' | 'right' | null>(null);

  useEffect(() => {
    if (effect.pendingReveal) {
      setStage('enter');
      return;
    }

    const now = performance.now();
    const scale = Math.max(0.05, vfxTimeScale);
    const elapsedRealMs = Math.max(0, now - effect.createdAt);
    const showAtMs = Math.round((effect.startDelayMs + 40) / scale);
    // Exit smoothly right before the 1820ms seat arrival so top-row arrival callouts are 100% unobstructed
    const exitAtMs = Math.round(
      (effect.startDelayMs + NOBLE_VISIT_IMPACT_DELAY_MS - 240) / scale,
    );
    const showDelay = Math.max(0, showAtMs - elapsedRealMs);
    const exitDelay = Math.max(showDelay + 240, exitAtMs - elapsedRealMs);

    const pt = getPlayerSeatScreenPoint(effect.playerId);
    setSeatEdge(pt?.edge ?? null);

    if (elapsedRealMs >= exitAtMs) {
      setStage('exit');
      return;
    }

    setStage('enter');
    const t1 = window.setTimeout(() => {
      const livePt = getPlayerSeatScreenPoint(effect.playerId);
      if (livePt) setSeatEdge(livePt.edge);
      setStage('visible');
    }, showDelay);
    const t2 = window.setTimeout(() => setStage('exit'), exitDelay);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [
    effect.id,
    effect.playerId,
    effect.startDelayMs,
    effect.createdAt,
    effect.pendingReveal,
    vfxTimeScale,
  ]);

  const artUrl = getNobleArtUrl(effect.noble.id);

  const motionClass =
    stage === 'visible'
      ? 'opacity-100 motion-safe:translate-y-0 motion-safe:scale-100 duration-300'
      : stage === 'exit'
        ? 'opacity-0 motion-safe:-translate-y-2 motion-safe:scale-[0.985] duration-200'
        : 'opacity-0 motion-safe:translate-y-2 motion-safe:scale-[0.97] duration-300';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none relative transition-[transform,opacity] ease-[cubic-bezier(0.23,1,0.32,1)] ${motionClass}`}
    >
      <div className="relative hud-noble-banner-shadow">
        {/* 45-degree chamfered ebony-velvet & 24k antique-brass body */}
        <div
          aria-hidden="true"
          className="absolute inset-0 hud-noble-banner-plinth"
        />

        {/* Diagonal gilded sheen sweep across the Sovereign Ribbon */}
        <div
          aria-hidden="true"
          className="absolute inset-0 overflow-hidden hud-noble-banner-clip"
        >
          <span className="hud-banner-sheen-sweep" />
        </div>

        {/* Top & bottom hammered 24k brass rails */}
        <span
          aria-hidden="true"
          className="absolute top-0 left-[14px] right-[14px] h-[1.5px]"
          style={{
            background:
              'linear-gradient(90deg, rgba(184,152,92,0.45) 0%, #f3da96 50%, rgba(184,152,92,0.45) 100%)',
          }}
        />
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-[14px] right-[14px] h-[1.5px]"
          style={{
            background:
              'linear-gradient(90deg, rgba(184,152,92,0.38) 0%, rgba(235,204,126,0.82) 50%, rgba(184,152,92,0.38) 100%)',
          }}
        />
        <span
          aria-hidden="true"
          className="absolute top-[4px] left-[18px] right-[18px] h-px bg-[#f4dc9a]/24"
        />

        {/* Left & right vertical hammered brass edges */}
        <span
          aria-hidden="true"
          className="absolute left-0 top-[14px] bottom-[14px] w-[1.5px] bg-[#e2c278]/72"
        />
        <span
          aria-hidden="true"
          className="absolute right-0 top-[14px] bottom-[14px] w-[1.5px] bg-[#e2c278]/72"
        />

        {/* Four 45-degree mitered corner moldings with 24k gold rivets */}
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
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            className={`pointer-events-none absolute ${pos}`}
          >
            <path
              d="M 0.75 14.2 L 14.2 0.75"
              stroke="rgba(235, 204, 128, 0.82)"
              strokeWidth="1.5"
              strokeLinecap="square"
            />
            <circle cx="8.8" cy="8.8" r="1.15" fill="#f3da96" />
          </svg>
        ))}

        {/* Top center royal diamond clasp */}
        <div
          aria-hidden="true"
          className="absolute -top-[4px] left-1/2 -translate-x-1/2 flex items-center gap-1"
        >
          <span className="w-6 h-[1.5px] bg-gradient-to-r from-transparent to-[#efd38a]" />
          <span className="w-[7px] h-[7px] rotate-45 bg-[#f7e2a8] border border-[#2a1d08] shadow-[0_0_10px_rgba(245,216,136,0.78)]" />
          <span className="w-6 h-[1.5px] bg-gradient-to-l from-transparent to-[#efd38a]" />
        </div>

        {/* Content Row */}
        <div className="relative z-10 flex items-center gap-2 sm:gap-3 px-3 sm:px-5 py-2 sm:py-2.5 select-none">
          {/* Left: Crowned circular oil portrait medallion of the Noble */}
          <div className="relative shrink-0">
            <div className="w-[38px] h-[38px] sm:w-[44px] sm:h-[44px] rounded-full p-[2px] bg-gradient-to-b from-[#f6e0a2] via-[#c89e48] to-[#6a4e1c] shadow-[0_4px_14px_rgba(0,0,0,0.78)]">
              <div className="w-full h-full rounded-full overflow-hidden bg-[#18120c] border border-black/50">
                <img
                  src={artUrl}
                  alt={effect.noble.name}
                  className="w-full h-full object-cover object-top"
                />
              </div>
            </div>
            <span
              aria-hidden="true"
              className="absolute -top-1.5 -right-1 w-[18px] h-[18px] rounded-full bg-gradient-to-b from-[#f4dc98] to-[#b88b32] border border-[#261a08] flex items-center justify-center shadow-[0_2px_6px_rgba(0,0,0,0.7)]"
            >
              <Crown
                size={10}
                strokeWidth={2.2}
                absoluteStrokeWidth
                className="text-[#1a1206]"
              />
            </span>
          </div>

          {effect.isLocalSelf ? (
            <>
              {/* Self Coronation Layout */}
              <div className="flex flex-col justify-center min-w-0 pr-1">
                <div className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-[0.14em] text-[#e7ca7d] leading-none">
                  <span>贵族亲临</span>
                  <span
                    aria-hidden="true"
                    className="w-[4px] h-[4px] rotate-45 bg-[#e7ca7d]/75 shrink-0"
                  />
                  <span className="text-[#f4e6c2]">亲临你的商行</span>
                </div>

                <div className="mt-1 flex items-baseline gap-2 leading-none">
                  <span className="font-display text-[17px] font-bold tracking-wide text-[#faf3e2] [text-shadow:0_1px_6px_rgba(0,0,0,0.85)] whitespace-nowrap">
                    {effect.noble.name}
                  </span>
                  <span className="text-[11px] text-[#cbbca1]/78 truncate max-w-[150px] hidden sm:inline">
                    {effect.noble.title}
                  </span>
                </div>
              </div>

              <div
                aria-hidden="true"
                className="relative flex flex-col items-center justify-center h-8 w-[5px] shrink-0"
              >
                <span className="w-px h-full bg-gradient-to-b from-transparent via-[#d6b365]/55 to-transparent" />
                <span className="absolute w-[4px] h-[4px] rotate-45 bg-[#edd086] border border-[#1a1308]" />
              </div>

              <div className="flex flex-col items-center justify-center px-2.5 py-1 rounded-[8px] bg-gradient-to-b from-[#3b2c15]/95 to-[#1f170c]/95 border border-[#edd086]/58 shadow-[inset_0_1px_0_rgba(255,246,216,0.28),0_3px_10px_rgba(0,0,0,0.5)] shrink-0">
                <span className="font-display text-[18px] font-extrabold text-[#f8e4a8] tabular-nums leading-none [text-shadow:0_1px_5px_rgba(0,0,0,0.85)]">
                  +{effect.noble.points}
                </span>
                <span className="text-[9.5px] font-semibold tracking-[0.16em] text-[#dfc074] leading-none mt-0.5">
                  声望
                </span>
              </div>
            </>
          ) : (
            <>
              {/* Opponent / Other-Player Dual-Portrait Transfer Layout */}
              <div className="flex flex-col justify-center min-w-0">
                <span className="text-[9.5px] sm:text-[10px] font-semibold tracking-[0.12em] text-[#e7ca7d] leading-none">
                  贵族归属
                </span>
                <div className="mt-1 flex items-center gap-1.5 leading-none">
                  <span className="font-display text-[13.5px] sm:text-[16px] font-bold tracking-wide text-[#faf3e2] whitespace-nowrap [text-shadow:0_1px_6px_rgba(0,0,0,0.85)]">
                    {effect.noble.name}
                  </span>
                  <span className="px-1.5 py-[2px] rounded-[5px] bg-[#3b2c15]/95 border border-[#edd086]/58 font-display text-[10.5px] sm:text-[11px] font-extrabold text-[#f8e4a8] tabular-nums leading-none">
                    +{effect.noble.points}
                  </span>
                </div>
              </div>

              {/* Animated directional arrow connecting Noble -> Winning Player */}
              <div
                aria-hidden="true"
                className="flex items-center justify-center px-0.5 sm:px-1 shrink-0"
              >
                <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-[#e2c57a]/14 border border-[#e2c57a]/45 flex items-center justify-center text-[#f4dc98]">
                  <ArrowRight
                    size={12}
                    strokeWidth={2.2}
                    absoluteStrokeWidth
                    className="hud-noble-chevron-flow"
                  />
                </span>
              </div>

              {/* Recipient Player Portrait + Name + Seat Edge Cue */}
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <PlayerAvatar
                  playerIndex={effect.recipientSeatIndex}
                  name={effect.playerName}
                  active
                  size={34}
                />
                <div className="flex flex-col justify-center min-w-0">
                  <span className="font-display text-[13.5px] sm:text-[15.5px] font-bold text-[#fff3d2] truncate max-w-[130px] sm:max-w-[160px] leading-tight [text-shadow:0_1px_6px_rgba(0,0,0,0.85)]">
                    {effect.playerName}
                  </span>
                  <span className="text-[9.5px] sm:text-[10px] font-medium text-[#dfd0ae]/85 leading-none mt-1 whitespace-nowrap">
                    {seatEdge ? `前往${EDGE_HINT_LABEL[seatEdge]}` : '已获得该贵族'}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Root overlay hosting non-blocking Noble Coronation Sovereign Ribbons */
export function CelebrationOverlay() {
  const nobleEffects = useGameStore((s) => s.nobleVisitEffects);
  const playerCount = useGameStore((s) => s.game.players.length);
  const { isMobilePortrait, isMobileLandscape } = useDeviceLayout();

  const visibleNobles = nobleEffects.filter((n) => !n.pendingReveal);
  if (visibleNobles.length === 0) return null;

  const latestNoble = visibleNobles[visibleNobles.length - 1];

  // Keep the ribbon cleanly clear of the Top Opponent chip (2p / 4p desktop) and mobile opponent strip
  const hasDesktopTopOpponent =
    !isMobilePortrait && !isMobileLandscape && (playerCount === 2 || playerCount >= 4);
  const topClass = isMobilePortrait
    ? 'top-[104px]'
    : isMobileLandscape
      ? 'top-[46px]'
      : hasDesktopTopOpponent
        ? 'top-[86px]'
        : 'top-[62px]';

  return (
    <div
      className={`fixed ${topClass} left-1/2 -translate-x-1/2 z-[60] pointer-events-none px-3 max-w-[94vw]`}
    >
      <NobleCoronationRibbon key={latestNoble.id} effect={latestNoble} />
    </div>
  );
}
