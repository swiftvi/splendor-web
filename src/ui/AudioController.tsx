import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  Music,
  RotateCcw,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { useGameStore } from '../store/useGameStore';

const BUTTON_MOTION =
  'transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

/** Single antique-brass volume channel row with 1-click mute icon, custom velvet-brass fader, and tabular % */
function BrassFaderRow({
  id,
  label,
  value,
  muted,
  icon,
  muteTitle,
  statusHint,
  onToggleMute,
  onChange,
  onCommit,
}: {
  id: string;
  label: string;
  value: number;
  muted: boolean;
  icon: ReactNode;
  muteTitle: string;
  statusHint?: string;
  onToggleMute: () => void;
  onChange: (nextValue: number) => void;
  onCommit?: () => void;
}) {
  const pct = Math.round(value * 100);
  const displayPct = muted ? 0 : pct;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 leading-none">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onToggleMute}
            title={muteTitle}
            aria-label={muteTitle}
            aria-pressed={!muted}
            className={`w-[24px] h-[24px] rounded-[6px] border inline-flex items-center justify-center shrink-0 cursor-pointer ${BUTTON_MOTION} ${
              muted
                ? 'bg-[#15100c] border-[#c8a45d]/18 text-[#8f8470]/48 hover:border-[#c8a45d]/40 hover:text-[#d4c8b2]'
                : 'bg-[#241c13] border-[#d6b873]/42 text-[#edd188] hover:border-[#f0d894]/70 hover:bg-[#2f2418]'
            }`}
          >
            {icon}
          </button>

          <label
            htmlFor={id}
            className={`text-[12px] font-medium tracking-wide select-none truncate ${
              muted ? 'text-[#9e937f]/60' : 'text-[#efe6d4]'
            }`}
          >
            {label}
          </label>

          {statusHint && (
            <span className="text-[10px] text-[#c8a45d]/65 tracking-wide shrink-0 select-none">
              {statusHint}
            </span>
          )}
        </div>

        <span
          className={`font-display text-[11.5px] font-semibold tabular-nums w-[34px] text-right select-none ${
            muted || pct === 0 ? 'text-[#877c69]/60' : 'text-[#ebd08c]'
          }`}
        >
          {muted ? '静音' : `${pct}%`}
        </span>
      </div>

      {/* Custom velvet track + brushed 24k brass fill + turned medallion thumb */}
      <div className="group relative h-5 flex items-center select-none">
        <div
          aria-hidden="true"
          className="relative w-full h-[5px] rounded-full bg-[#0c0907] border border-[#c8a45d]/22 shadow-[inset_0_1px_3px_rgba(0,0,0,0.92)] overflow-hidden group-focus-within:border-[#ebd08c]/65"
        >
          <div
            style={{ width: `${displayPct}%` }}
            className={`h-full rounded-full transition-[opacity] duration-150 ${
              muted
                ? 'bg-[#6e5d3d]/40'
                : 'bg-gradient-to-r from-[#8f6a27] via-[#d7b45e] to-[#f6e09e]'
            }`}
          />
        </div>

        <span
          aria-hidden="true"
          style={{ left: `calc(${displayPct}% - 7px)` }}
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 w-[14px] h-[14px] rounded-full border transition-[transform,border-color] duration-150 group-hover:scale-110 group-active:scale-115 flex items-center justify-center ${
            muted
              ? 'bg-[#2a2219] border-[#8b7650]/48 shadow-[0_2px_5px_rgba(0,0,0,0.75)]'
              : 'bg-gradient-to-b from-[#f6e1a2] via-[#cfa54d] to-[#7c5a1a] border-[#fff0c2]/72 shadow-[0_2px_6px_rgba(0,0,0,0.85),0_0_8px_rgba(232,194,104,0.32)]'
          }`}
        >
          <span
            className={`w-[4.5px] h-[4.5px] rounded-full ${
              muted ? 'bg-[#5d5039]' : 'bg-[#1f1608]'
            }`}
          />
        </span>

        <input
          id={id}
          type="range"
          min={0}
          max={100}
          step={1}
          value={displayPct}
          aria-label={label}
          aria-valuetext={muted ? '已静音' : `${pct}%`}
          onChange={(e) => onChange(Number(e.target.value) / 100)}
          onPointerUp={onCommit}
          onKeyUp={(e) => {
            if (
              e.key === 'ArrowLeft' ||
              e.key === 'ArrowRight' ||
              e.key === 'ArrowUp' ||
              e.key === 'ArrowDown' ||
              e.key === 'Home' ||
              e.key === 'End'
            ) {
              onCommit?.();
            }
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer m-0"
        />
      </div>
    </div>
  );
}

/**
 * Compact 45-degree hammered antique-brass & ebony-velvet Audio Controller
 * featuring only Background Music & Tabletop SFX channels.
 */
export function AudioControllerButton({ compact = false }: { compact?: boolean }) {
  const bgmVolume = useGameStore((s) => s.bgmVolume);
  const sfxVolume = useGameStore((s) => s.sfxVolume);
  const bgmEnabled = useGameStore((s) => s.bgmEnabled);
  const bgmPlaying = useGameStore((s) => s.bgmPlaying);
  const muted = useGameStore((s) => s.muted);

  const setBgmVolume = useGameStore((s) => s.setBgmVolume);
  const setSfxVolume = useGameStore((s) => s.setSfxVolume);
  const setMuted = useGameStore((s) => s.setMuted);
  const toggleBgm = useGameStore((s) => s.toggleBgm);

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const bgmSilenced = !bgmEnabled || bgmVolume <= 0.005;
  const sfxSilenced = muted || sfxVolume <= 0.005;
  const allSilenced = bgmSilenced && sfxSilenced;
  const peakLevel = allSilenced
    ? 0
    : Math.max(bgmEnabled ? bgmVolume : 0, muted ? 0 : sfxVolume);

  const handleResetDefaults = () => {
    setMuted(false);
    setBgmVolume(0.55);
    setSfxVolume(0.8);
    if (!bgmEnabled) toggleBgm();
    soundEngine.playChipClink(1.04);
  };

  return (
    <div ref={containerRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="音量与音效控制"
        aria-label="音量与音效控制"
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`relative ${
          compact ? 'w-[26px] h-[26px]' : 'w-8 h-8'
        } rounded-full inline-flex items-center justify-center cursor-pointer ${BUTTON_MOTION} ${
          open
            ? 'bg-white/[0.12] text-[#f4dfa4]'
            : allSilenced
              ? 'text-[#cfc5b2]/38 hover:text-[#f2ead9]/75 hover:bg-white/[0.06]'
              : 'text-[#e8dfd0] hover:text-white hover:bg-white/[0.08]'
        }`}
      >
        {allSilenced ? (
          <VolumeX
            size={14.5}
            strokeWidth={1.65}
            absoluteStrokeWidth
            className="shrink-0"
          />
        ) : peakLevel < 0.42 ? (
          <Volume1
            size={14.5}
            strokeWidth={1.65}
            absoluteStrokeWidth
            className="shrink-0"
          />
        ) : (
          <Volume2
            size={14.5}
            strokeWidth={1.65}
            absoluteStrokeWidth
            className="shrink-0"
          />
        )}

        {(!allSilenced || open) && (
          <span
            aria-hidden="true"
            className={`absolute bottom-[3px] left-1/2 -translate-x-1/2 w-3 h-[1.5px] rounded-full transition-opacity duration-150 ${
              open
                ? 'bg-[#f4dc98] opacity-100'
                : bgmPlaying
                  ? 'bg-[#e2c57a] opacity-95'
                  : 'bg-[#e2c57a]/55 opacity-80'
            }`}
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="音量与音效控制面板"
          style={{ transformOrigin: 'top right' }}
          className="absolute right-0 top-full mt-2.5 z-50 w-[264px] max-w-[calc(100vw-20px)] hud-action-shadow hud-popover-enter"
        >
          <div className="relative">
            {/* 45-degree chamfered ebony-velvet & hammered antique-brass body */}
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none hud-action-plinth"
            />

            {/* Top & bottom hammered antique-brass rails */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-[11px] right-[11px] h-[1.25px]"
              style={{
                background:
                  'linear-gradient(90deg, rgba(184,152,92,0.34) 0%, rgba(232,202,130,0.72) 50%, rgba(184,152,92,0.34) 100%)',
              }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 left-[11px] right-[11px] h-[1.25px]"
              style={{
                background:
                  'linear-gradient(90deg, rgba(184,152,92,0.24) 0%, rgba(208,176,104,0.48) 50%, rgba(184,152,92,0.24) 100%)',
              }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-[3.5px] left-[14px] right-[14px] h-px bg-[#d6b873]/18"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-[11px] bottom-[11px] w-[1.25px] bg-[#c8a45d]/48"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-0 top-[11px] bottom-[11px] w-[1.25px] bg-[#c8a45d]/48"
            />

            {/* Four 45-degree chamfered brass corner moldings + rivets */}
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
                  stroke="rgba(216, 184, 114, 0.56)"
                  strokeWidth="1.35"
                  strokeLinecap="square"
                />
                <circle cx="7.2" cy="7.2" r="1" fill="#d8b568" />
              </svg>
            ))}

            {/* Clean Compact 2-Channel Panel */}
            <div className="relative z-10 p-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 select-none">
                  <span
                    aria-hidden="true"
                    className="w-[5px] h-[5px] rotate-45 bg-[#e2c57a] border border-[#24190a]"
                  />
                  <span className="font-display text-[13px] font-bold tracking-[0.08em] text-[#f3ead8] leading-none">
                    音量与音效
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleResetDefaults}
                  title="恢复默认音量"
                  aria-label="恢复默认音量"
                  className={`h-[22px] px-2 rounded-[6px] inline-flex items-center gap-1 text-[11px] text-[#b8aa90]/78 hover:text-[#f4e8d0] hover:bg-white/[0.06] cursor-pointer ${BUTTON_MOTION}`}
                >
                  <RotateCcw size={11} strokeWidth={1.75} absoluteStrokeWidth />
                  <span>默认</span>
                </button>
              </div>

              <div className="hud-tray-recess p-2.5 flex flex-col gap-3">
                <BrassFaderRow
                  id="audio-bgm-vol"
                  label="背景音乐"
                  value={bgmVolume}
                  muted={!bgmEnabled}
                  muteTitle={bgmEnabled ? '关闭背景音乐' : '开启背景音乐'}
                  statusHint={bgmEnabled && bgmPlaying ? '演奏中' : undefined}
                  icon={
                    <Music size={12.5} strokeWidth={1.75} absoluteStrokeWidth />
                  }
                  onToggleMute={toggleBgm}
                  onChange={setBgmVolume}
                />

                <span
                  aria-hidden="true"
                  className="h-px w-full bg-gradient-to-r from-transparent via-[#c8a45d]/22 to-transparent"
                />

                <BrassFaderRow
                  id="audio-sfx-vol"
                  label="桌面音效"
                  value={sfxVolume}
                  muted={muted}
                  muteTitle={muted ? '开启桌面音效' : '关闭桌面音效'}
                  icon={
                    <Sparkles size={12.5} strokeWidth={1.75} absoluteStrokeWidth />
                  }
                  onToggleMute={() => setMuted(!muted)}
                  onChange={setSfxVolume}
                  onCommit={() => soundEngine.playChipClink(1.04)}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
