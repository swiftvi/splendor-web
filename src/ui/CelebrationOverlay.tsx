import { useEffect, useRef, useState } from 'react';
import { Crown } from 'lucide-react';
import { getNobleArtUrl } from '../scene/textures/artCatalog';
import {
  DockImpactEvent,
  NOBLE_VISIT_FLIGHT_MS,
  NobleVisitEffect,
  useGameStore,
} from '../store/useGameStore';

/**
 * Fires transient HUD arrival pulses on a player's dock/console synchronized
 * precisely with the 3D card/noble flight arrival timestamp (`triggerAt`).
 * Uses only one-shot timers (zero continuous RAF or idle overhead).
 */
export function useActiveDockImpacts(playerId: string): DockImpactEvent[] {
  const dockImpacts = useGameStore((s) => s.dockImpacts);
  const vfxTimeScale = useGameStore((s) => s.vfxTimeScale);
  const [activeImpacts, setActiveImpacts] = useState<DockImpactEvent[]>([]);
  const scheduledIdsRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of timers) window.clearTimeout(t);
      timers.length = 0;
    };
  }, []);

  useEffect(() => {
    const scale = Math.max(0.05, vfxTimeScale);
    const now = performance.now();

    for (const impact of dockImpacts) {
      if (impact.playerId !== playerId) continue;
      if (scheduledIdsRef.current.has(impact.id)) continue;
      scheduledIdsRef.current.add(impact.id);

      const delayMs = Math.max(0, Math.round(impact.triggerAt - now));
      const holdMs = Math.round(
        (impact.kind === 'noble' ? 1320 : 960) / scale,
      );

      const fireTimer = window.setTimeout(() => {
        setActiveImpacts((prev) => [...prev.slice(-4), impact]);

        const clearTimer = window.setTimeout(() => {
          setActiveImpacts((prev) => prev.filter((item) => item.id !== impact.id));
        }, holdMs);
        timersRef.current.push(clearTimer);
      }, delayMs);

      timersRef.current.push(fireTimer);
    }

    // Prune tracked IDs once removed from store
    const liveIds = new Set(dockImpacts.map((d) => d.id));
    for (const id of scheduledIdsRef.current) {
      if (!liveIds.has(id)) {
        scheduledIdsRef.current.delete(id);
      }
    }
  }, [dockImpacts, playerId, vfxTimeScale]);

  return activeImpacts;
}

/**
 * Non-blocking Florentine Sovereign Decree Ribbon rendered above the hovering
 * 3D Noble plaque during a Royal Patronage Visit. Matches the exact 45-degree
 * chamfered ebony-velvet & hammered antique-brass architectural language.
 */
function NobleCoronationRibbon({ effect }: { effect: NobleVisitEffect }) {
  const vfxTimeScale = useGameStore((s) => s.vfxTimeScale);
  const [stage, setStage] = useState<'enter' | 'visible' | 'exit'>('enter');

  useEffect(() => {
    const scale = Math.max(0.05, vfxTimeScale);
    const showDelay = Math.round(180 / scale);
    const exitDelay = Math.round((NOBLE_VISIT_FLIGHT_MS - 360) / scale);

    const t1 = window.setTimeout(() => setStage('visible'), showDelay);
    const t2 = window.setTimeout(() => setStage('exit'), exitDelay);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [effect.id, vfxTimeScale]);

  const artUrl = getNobleArtUrl(effect.noble.id);
  const recipientLabel = effect.isHuman
    ? '亲临你的商行'
    : `拜访 ${effect.playerName}`;

  const motionClass =
    stage === 'visible'
      ? 'opacity-100 motion-safe:translate-y-0 motion-safe:scale-100 duration-300'
      : stage === 'exit'
        ? 'opacity-0 motion-safe:-translate-y-2.5 motion-safe:scale-[0.985] duration-200'
        : 'opacity-0 motion-safe:translate-y-2.5 motion-safe:scale-[0.97] duration-300';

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
            className={`absolute ${pos}`}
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
        <div className="relative z-10 flex items-center gap-3.5 px-5 py-2.5 select-none">
          {/* Left: Crowned circular oil portrait medallion */}
          <div className="relative shrink-0">
            <div className="w-[46px] h-[46px] rounded-full p-[2px] bg-gradient-to-b from-[#f6e0a2] via-[#c89e48] to-[#6a4e1c] shadow-[0_4px_14px_rgba(0,0,0,0.78)]">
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

          {/* Center: Royal patronage proclamation */}
          <div className="flex flex-col justify-center min-w-0 pr-1">
            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-[0.14em] text-[#e7ca7d] leading-none">
              <span>贵族亲临</span>
              <span
                aria-hidden="true"
                className="w-[4px] h-[4px] rotate-45 bg-[#e7ca7d]/75 shrink-0"
              />
              <span className="text-[#f4e6c2]">{recipientLabel}</span>
            </div>

            <div className="mt-1 flex items-baseline gap-2 leading-none">
              <span className="font-display text-[17px] font-bold tracking-wide text-[#faf3e2] [text-shadow:0_1px_6px_rgba(0,0,0,0.85)] whitespace-nowrap">
                {effect.noble.name}
              </span>
              <span className="text-[11px] text-[#cbbca1]/78 truncate max-w-[160px]">
                {effect.noble.title}
              </span>
            </div>
          </div>

          {/* Sculpted antique-brass diamond divider */}
          <div
            aria-hidden="true"
            className="relative flex flex-col items-center justify-center h-8 w-[5px] shrink-0"
          >
            <span className="w-px h-full bg-gradient-to-b from-transparent via-[#d6b365]/55 to-transparent" />
            <span className="absolute w-[4px] h-[4px] rotate-45 bg-[#edd086] border border-[#1a1308]" />
          </div>

          {/* Right: Sculpted 24k gold +3 Prestige Seal */}
          <div className="flex flex-col items-center justify-center px-2.5 py-1 rounded-[8px] bg-gradient-to-b from-[#3b2c15]/95 to-[#1f170c]/95 border border-[#edd086]/58 shadow-[inset_0_1px_0_rgba(255,246,216,0.28),0_3px_10px_rgba(0,0,0,0.5)] shrink-0">
            <span className="font-display text-[18px] font-extrabold text-[#f8e4a8] tabular-nums leading-none [text-shadow:0_1px_5px_rgba(0,0,0,0.85)]">
              +{effect.noble.points}
            </span>
            <span className="text-[9.5px] font-semibold tracking-[0.16em] text-[#dfc074] leading-none mt-0.5">
              声望
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Root overlay hosting non-blocking Noble Coronation Sovereign Ribbons */
export function CelebrationOverlay() {
  const nobleEffects = useGameStore((s) => s.nobleVisitEffects);
  if (nobleEffects.length === 0) return null;

  const latestNoble = nobleEffects[nobleEffects.length - 1];

  return (
    <div className="fixed top-[68px] left-1/2 -translate-x-1/2 z-40 pointer-events-none px-3 max-w-[94vw]">
      <NobleCoronationRibbon key={latestNoble.id} effect={latestNoble} />
    </div>
  );
}
