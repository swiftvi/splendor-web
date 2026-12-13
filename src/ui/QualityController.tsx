import { useEffect, useRef, useState } from 'react';
import { Check, Monitor } from 'lucide-react';
import {
  GpuQualityPref,
  computeSafeCanvasDpr,
  getGpuProfile,
  setGpuQualityPref,
} from '../scene/gpuProfile';

const QUALITY_OPTIONS: readonly {
  id: GpuQualityPref;
  label: string;
  desc: string;
}[] = [
  {
    id: 'auto',
    label: '自动',
    desc: '按屏幕与显卡自动匹配',
  },
  {
    id: 'ultra',
    label: '超清 4K',
    desc: '原生 1:1 渲染与 2x 高清原画包',
  },
  {
    id: 'balanced',
    label: '流畅',
    desc: '核显低显存高帧率优先',
  },
];

const TIER_BADGE: Record<'ultra' | 'high' | 'balanced', string> = {
  ultra: '超清',
  high: '高清',
  balanced: '流畅',
};

export function QualityControllerButton({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const profile = getGpuProfile();
  const effectiveDpr = computeSafeCanvasDpr(profile);
  const renderW =
    typeof window !== 'undefined'
      ? Math.round(window.innerWidth * effectiveDpr)
      : 1920;
  const renderH =
    typeof window !== 'undefined'
      ? Math.round(window.innerHeight * effectiveDpr)
      : 1080;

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
        title={`画质设置：${TIER_BADGE[profile.tier]} (${renderW}x${renderH})`}
        className={`${
          compact ? 'w-[26px] h-[26px]' : 'w-8 h-8'
        } rounded-full inline-flex items-center justify-center cursor-pointer transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.94] [-webkit-tap-highlight-color:transparent] ${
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
          aria-label="画面清晰度设置"
          style={{ transformOrigin: 'top right' }}
          className="absolute right-0 top-full mt-2.5 z-50 w-[238px] max-w-[calc(100vw-20px)] whitespace-normal hud-action-shadow hud-popover-enter"
        >
          <div className="relative">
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

            <div className="relative z-10 px-3.5 py-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#d6b873]/18">
                <span className="font-display text-[12px] font-bold tracking-[0.06em] text-[#f4e8ce]">
                  画面清晰度
                </span>
                <span className="text-[10px] font-mono tabular-nums text-[#cbb992]/80">
                  {renderW}x{renderH}
                </span>
              </div>

              <div className="flex flex-col gap-1">
                {QUALITY_OPTIONS.map((opt) => {
                  const selected = profile.qualityPref === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelect(opt.id)}
                      className={`w-full px-2.5 py-1.5 rounded-[8px] border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#e2c57a]/16 border-[#e2c57a]/55 text-[#fff4d4]'
                          : 'bg-white/[0.025] border-[#e6d5b2]/[0.08] text-[#d4cab5] hover:bg-white/[0.07] hover:text-[#faf2df]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold leading-tight flex items-center gap-1.5">
                          <span>{opt.label}</span>
                          {opt.id === 'auto' && (
                            <span className="text-[9.5px] font-medium px-1.5 py-[1px] rounded-full bg-white/[0.08] text-[#e4cf98]">
                              {TIER_BADGE[profile.tier]}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#a99e8a] leading-snug mt-0.5">
                          {opt.desc}
                        </div>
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
