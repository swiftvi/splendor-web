import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { selectCanLocalHumanAct, useGameStore } from '../store/useGameStore';

export type TurnTimerUrgency = 'normal' | 'warning' | 'urgent';

export interface SeatTurnTimerSample {
  secondsLeft: number;
  remainingMs: number;
  limitMs: number;
  progress: number;
  urgency: TurnTimerUrgency;
}

function sampleTimer(
  deadlinePerfMs: number,
  limitMs: number,
): SeatTurnTimerSample {
  const remainingMs = Math.max(0, deadlinePerfMs - performance.now());
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const progress =
    limitMs > 0 ? Math.max(0, Math.min(1, remainingMs / limitMs)) : 0;
  const urgency: TurnTimerUrgency =
    secondsLeft <= 5 ? 'urgent' : secondsLeft <= 15 ? 'warning' : 'normal';
  return { secondsLeft, remainingMs, limitMs, progress, urgency };
}

/**
 * Lightweight per-seat countdown hook.
 * Returns `null` with ZERO timers/intervals for non-active seats or unlimited matches.
 */
export function useTurnTimerForSeat(
  seatIndex: number,
): SeatTurnTimerSample | null {
  const turnTimer = useGameStore((s) => s.turnTimer);
  const isGameOver = useGameStore((s) => s.game.phase === 'GAME_OVER');
  const isActiveSeat =
    !isGameOver && turnTimer !== null && turnTimer.seatIndex === seatIndex;

  const [sample, setSample] = useState<SeatTurnTimerSample | null>(() =>
    isActiveSeat && turnTimer
      ? sampleTimer(turnTimer.deadlinePerfMs, turnTimer.limitMs)
      : null,
  );

  useEffect(() => {
    if (!isActiveSeat || !turnTimer) {
      setSample(null);
      return;
    }

    const update = () => {
      setSample(sampleTimer(turnTimer.deadlinePerfMs, turnTimer.limitMs));
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [isActiveSeat, turnTimer]);

  return isActiveSeat ? sample : null;
}

/**
 * Zero-DOM audio driver that plays a subtle antique pocket-watch tick on the final
 * 5 seconds (`5, 4, 3, 2, 1`) strictly during the local human player's own turn.
 */
export function TurnTimerSoundDriver() {
  const turnTimer = useGameStore((s) => s.turnTimer);
  const canLocalAct = useGameStore(selectCanLocalHumanAct);
  const isGameOver = useGameStore((s) => s.game.phase === 'GAME_OVER');
  const currentPlayerIndex = useGameStore((s) => s.game.currentPlayerIndex);

  const lastTickRef = useRef<{ seq: number; sec: number } | null>(null);

  useEffect(() => {
    if (
      !turnTimer ||
      !canLocalAct ||
      isGameOver ||
      turnTimer.seatIndex !== currentPlayerIndex
    ) {
      lastTickRef.current = null;
      return;
    }

    const checkTick = () => {
      const remMs = Math.max(0, turnTimer.deadlinePerfMs - performance.now());
      const sec = Math.ceil(remMs / 1000);
      if (sec >= 1 && sec <= 5) {
        const prev = lastTickRef.current;
        if (!prev || prev.seq !== turnTimer.seq || prev.sec !== sec) {
          lastTickRef.current = { seq: turnTimer.seq, sec };
          soundEngine.playTimerTick(sec);
        }
      }
    };

    checkTick();
    const id = window.setInterval(checkTick, 120);
    return () => window.clearInterval(id);
  }, [turnTimer, canLocalAct, isGameOver, currentPlayerIndex]);

  return null;
}

/**
 * Renaissance gilded / amber / Venetian-crimson countdown badge for any seat.
 * Renders `null` when unlimited or not that seat's turn.
 */
export function TurnTimerBadge({
  seatIndex,
  size = 'sm',
}: {
  seatIndex: number;
  size?: 'xs' | 'sm' | 'md';
}) {
  const sample = useTurnTimerForSeat(seatIndex);
  if (!sample) return null;

  const toneClass =
    sample.urgency === 'urgent'
      ? 'bg-[#4f141f]/95 border-[#f47c8e]/85 text-[#ffe1e6] shadow-[0_0_12px_rgba(244,107,125,0.42)] hud-timer-urgent'
      : sample.urgency === 'warning'
        ? 'bg-[#42270d]/94 border-[#f2ad54]/78 text-[#ffe6be] shadow-[0_0_10px_rgba(242,173,84,0.3)]'
        : 'bg-[#2a2010]/94 border-[#dfc074]/68 text-[#f7e4b2] shadow-[0_0_8px_rgba(226,197,122,0.2)]';

  const sizeClass =
    size === 'md'
      ? 'px-1.5 py-[2.5px] text-[10.5px] gap-1'
      : size === 'sm'
        ? 'px-1.5 py-[2px] text-[10px] gap-1'
        : 'px-1 py-[1.5px] text-[9.5px] gap-0.5';

  const iconSize = size === 'md' ? 10.5 : size === 'sm' ? 9.5 : 9;

  return (
    <span
      data-turn-timer-seat={seatIndex}
      data-turn-timer-urgency={sample.urgency}
      aria-label={`剩余思考时间 ${sample.secondsLeft} 秒`}
      className={`shrink-0 inline-flex items-center rounded-[4px] border font-bold tabular-nums leading-none select-none ${sizeClass} ${toneClass}`}
    >
      <Clock
        size={iconSize}
        strokeWidth={2.1}
        absoluteStrokeWidth
        className="shrink-0"
      />
      <span>{sample.secondsLeft}s</span>
    </span>
  );
}

/**
 * GPU-composited (`scaleX`) hairline countdown progress ribbon for seat frames.
 * Renders `null` when unlimited or not that seat's turn.
 */
export function TurnTimerProgressBar({
  seatIndex,
  className = '',
}: {
  seatIndex: number;
  className?: string;
}) {
  const sample = useTurnTimerForSeat(seatIndex);
  if (!sample) return null;

  const barGradient =
    sample.urgency === 'urgent'
      ? 'linear-gradient(90deg, #c9334b 0%, #f56c80 65%, #ffd2d9 100%)'
      : sample.urgency === 'warning'
        ? 'linear-gradient(90deg, #c97b24 0%, #f4ae52 65%, #ffe6b8 100%)'
        : 'linear-gradient(90deg, #b88e3d 0%, #e8c673 65%, #fff3c4 100%)';

  const glowColor =
    sample.urgency === 'urgent'
      ? 'rgba(244, 107, 125, 0.72)'
      : sample.urgency === 'warning'
        ? 'rgba(244, 174, 82, 0.58)'
        : 'rgba(242, 208, 122, 0.52)';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute overflow-hidden bg-black/40 ${className}`}
    >
      <div
        className="w-full h-full origin-left will-change-transform"
        style={{
          transform: `scaleX(${sample.progress})`,
          transition: 'transform 110ms linear',
          background: barGradient,
          boxShadow: `0 0 8px ${glowColor}`,
        }}
      />
    </div>
  );
}
