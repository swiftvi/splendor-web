import { ReactNode, useEffect, useRef, useState } from 'react';
import { Check, Gem, Monitor, Sparkles, Zap } from 'lucide-react';
import {
  GpuQualityPref,
  getGpuProfile,
  setGpuQualityPref,
} from '../scene/gpuProfile';

const BUTTON_MOTION =
  'transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

const QUALITY_OPTIONS: readonly {
  id: GpuQualityPref;
  label: string;
  hint: string;
  icon: ReactNode;
}[] = [
  {
    id: 'auto',
    label: '自动',
    hint: '按屏幕与显卡自动匹配',
    icon: <Sparkles size={13} strokeWidth={1.8} absoluteStrokeWidth />,
  },
  {
    id: 'ultra',
    label: '超清 4K',
    hint: '原生 1:1 渲染与 2x 高清原画包',
    icon: <Gem size={13} strokeWidth={1.8} absoluteStrokeWidth />,
  },
  {
    id: 'balanced',
    label: '流畅',
    hint: '核显低显存高帧率优先',
    icon: <Zap size={13} strokeWidth={1.8} absoluteStrokeWidth />,
  },
];

const TIER_BADGE: Record<'ultra' | 'high' | 'balanced', string> = {
  ultra: '超清',
  high: '高清',
  balanced: '流畅',
};

export function QualityControllerButton({
  compact = false,
}: {
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const profile = getGpuProfile();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleSelect = (pref: GpuQualityPref) => {
    setOpen(false);
    if (pref === profile.qualityPref) return;
    setGpuQualityPref(pref);
  };

  return (
    <div ref={rootRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`画质设置（当前${TIER_BADGE[profile.tier]}）`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`画质：${TIER_BADGE[profile.tier]}`}
        className={`${
          compact ? 'w-[26px] h-[26px]' : 'w-8 h-8'
        } rounded-full inline-flex items-center justify-center cursor-pointer ${BUTTON_MOTION} ${
          open || profile.tier === 'ultra'
            ? 'text-[#f0d58c] bg-[#e2c57a]/[0.12]'
            : 'text-[#cfc5b2] hover:text-[#f6efe0] hover:bg-white/[0.08]'
        }`}
      >
        <Monitor
          size={compact ? 13.5 : 14}
          strokeWidth={1.7}
          absoluteStrokeWidth
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="画质设置"
          style={{ transformOrigin: 'top right' }}
          className="absolute right-0 top-full mt-2.5 z-50 w-[204px] max-w-[calc(100vw-20px)] whitespace-normal hud-action-shadow hud-popover-enter"
        >
          <div className="relative">
            {/* Complete 45-degree chamfered ebony-velvet & hammered antique-brass frame */}
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none hud-action-plinth"
            />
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

            <div className="relative z-10 p-3 flex flex-col gap-2.5">
              {/* Minimal header */}
              <div className="flex items-center gap-2 select-none px-0.5">
                <span
                  aria-hidden="true"
                  className="w-[5px] h-[5px] rotate-45 bg-[#e2c57a] border border-[#24190a]"
                />
                <span className="font-display text-[13px] font-bold tracking-[0.08em] text-[#f3ead8] leading-none">
                  画质
                </span>
              </div>

              {/* Recessed tray with spacious single-line icon-led options */}
              <div className="hud-tray-recess p-1.5 flex flex-col gap-1">
                {QUALITY_OPTIONS.map((opt) => {
                  const selected = profile.qualityPref === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.hint}
                      aria-pressed={selected}
                      onClick={() => handleSelect(opt.id)}
                      className={`w-full px-2.5 py-2 rounded-[7px] border text-left flex items-center justify-between gap-2 cursor-pointer ${BUTTON_MOTION} ${
                        selected
                          ? 'bg-[#e2c57a]/16 border-[#e2c57a]/55 text-[#fff4d4]'
                          : 'bg-transparent border-transparent text-[#cfc5b2] hover:bg-white/[0.06] hover:text-[#faf2df]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`shrink-0 ${
                            selected ? 'text-[#f3d88e]' : 'text-[#a99e8a]'
                          }`}
                        >
                          {opt.icon}
                        </span>
                        <span className="text-[12.5px] font-semibold leading-none truncate">
                          {opt.label}
                        </span>
                        {opt.id === 'auto' && (
                          <span className="text-[10px] font-medium px-1.5 py-[2px] rounded-full bg-white/[0.07] text-[#dfca96] leading-none shrink-0">
                            {TIER_BADGE[profile.tier]}
                          </span>
                        )}
                      </div>
                      {selected && (
                        <Check
                          size={13.5}
                          strokeWidth={2.2}
                          className="text-[#f0d58c] shrink-0"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
