import { useEffect, useState } from 'react';
import { selectCanLocalHumanAct, useGameStore } from '../store/useGameStore';
import { useDeviceLayout } from '../utils/device';

/**
 * Transient, non-blocking Renaissance golden spotlight wash & "轮到你了" gilded micro-plaque
 * triggered strictly on fresh transitions into the local player's turn.
 * Zero idle DOM nodes; automatically hides the micro-plaque if ActionDock opens.
 */
export function YourTurnCueOverlay() {
  const turnCueSeq = useGameStore((s) => s.turnCueSeq);
  const turnCueLabel = useGameStore((s) => s.turnCueLabel);
  const turnCueAt = useGameStore((s) => s.turnCueAt);
  const canLocalAct = useGameStore(selectCanLocalHumanAct);
  const phase = useGameStore((s) => s.game.phase);
  const inspected = useGameStore((s) => s.inspected);
  const stagedTokens = useGameStore((s) => s.stagedTokens);
  const { isMobilePortrait, isMobileLandscape } = useDeviceLayout();

  const [activeSeq, setActiveSeq] = useState(0);

  useEffect(() => {
    if (turnCueSeq <= 0 || !canLocalAct || phase === 'GAME_OVER') {
      setActiveSeq(0);
      return;
    }
    const age = performance.now() - turnCueAt;
    if (age > 1500) {
      setActiveSeq(0);
      return;
    }
    setActiveSeq(turnCueSeq);
    const remaining = Math.max(200, Math.round(1700 - Math.max(0, age)));
    const timer = window.setTimeout(() => {
      setActiveSeq((cur) => (cur === turnCueSeq ? 0 : cur));
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [turnCueSeq, turnCueAt, canLocalAct, phase]);

  if (activeSeq === 0 || !canLocalAct || phase === 'GAME_OVER') return null;

  const hasStaged = Object.values(stagedTokens).some((n) => (n ?? 0) > 0);
  const hideBannerForActionDock =
    hasStaged ||
    inspected !== null ||
    phase === 'DISCARD_TOKENS' ||
    phase === 'CHOOSE_NOBLE';

  const bannerBottomClass = isMobilePortrait
    ? 'bottom-[184px]'
    : isMobileLandscape
      ? 'bottom-[58px]'
      : 'bottom-[104px]';

  return (
    <>
      {/* Full-viewport lower-edge golden chandelier spotlight wash (sits right behind PlayerDock z-20) */}
      <div
        key={`turn-rim-${activeSeq}`}
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 h-[210px] sm:h-[260px] z-[19] overflow-hidden hud-turn-rim-wash"
      >
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 68% 92% at 50% 108%, rgba(246, 212, 122, 0.32) 0%, rgba(226, 184, 86, 0.14) 44%, rgba(196, 152, 62, 0.04) 72%, transparent 100%)',
          }}
        />
        {/* Crisp luminous hairline kissing the bottom viewport edge */}
        <span
          className="absolute bottom-0 left-[8%] right-[8%] h-[2px]"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(246, 216, 134, 0.55) 28%, rgba(255, 244, 206, 0.92) 50%, rgba(246, 216, 134, 0.55) 72%, transparent 100%)',
          }}
        />
      </div>

      {/* Transient non-blocking Florentine gilded micro-plaque right above PlayerDock */}
      {!hideBannerForActionDock && (
        <div
          key={`turn-banner-${activeSeq}`}
          role="status"
          aria-live="polite"
          className={`pointer-events-none fixed ${bannerBottomClass} left-1/2 -translate-x-1/2 z-30 px-3`}
        >
          <div className="hud-turn-banner-pop relative inline-flex items-center gap-2.5 px-4 sm:px-5 py-1.5 sm:py-2 rounded-full border border-[#f2d68a]/80 bg-gradient-to-b from-[#332411]/96 via-[#1e150b]/97 to-[#120d07]/98 shadow-[0_10px_30px_rgba(0,0,0,0.82),0_0_24px_rgba(244,210,120,0.38),inset_0_1px_0_rgba(255,248,224,0.4)] overflow-hidden select-none whitespace-nowrap">
            <span aria-hidden="true" className="hud-turn-sheen-sweep" />
            <span
              aria-hidden="true"
              className="w-5 h-[1.5px] bg-gradient-to-r from-transparent to-[#efd38a]"
            />
            <span
              aria-hidden="true"
              className="w-[7px] h-[7px] rotate-45 bg-[#fce7a6] border border-[#2a1d08] shadow-[0_0_10px_rgba(250,224,142,0.9)] shrink-0"
            />
            <span className="relative z-10 font-display text-[13px] sm:text-[14px] font-bold tracking-[0.14em] text-[#fff4d2] [text-shadow:0_1px_8px_rgba(0,0,0,0.88)]">
              {turnCueLabel}
            </span>
            <span
              aria-hidden="true"
              className="w-[7px] h-[7px] rotate-45 bg-[#fce7a6] border border-[#2a1d08] shadow-[0_0_10px_rgba(250,224,142,0.9)] shrink-0"
            />
            <span
              aria-hidden="true"
              className="w-5 h-[1.5px] bg-gradient-to-l from-transparent to-[#efd38a]"
            />
          </div>
        </div>
      )}
    </>
  );
}
