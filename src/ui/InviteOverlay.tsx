import { useEffect, useState } from 'react';
import { Check, Clock, Crown, Gem, X } from 'lucide-react';
import { ActiveIncomingInvite, useGameStore } from '../store/useGameStore';

const INVITE_BTN_MOTION =
  'transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

function InviteCard({ invite }: { invite: ActiveIncomingInvite }) {
  const respondToInvite = useGameStore((s) => s.respondToInvite);
  const [progress, setProgress] = useState(1);

  useEffect(() => {
    const update = () => {
      const total = Math.max(1, invite.expiresAtPerfMs - invite.receivedAtPerfMs);
      const rem = Math.max(0, invite.expiresAtPerfMs - performance.now());
      setProgress(Math.max(0, Math.min(1, rem / total)));
    };
    update();
    const id = window.setInterval(update, 120);
    return () => window.clearInterval(id);
  }, [invite.receivedAtPerfMs, invite.expiresAtPerfMs]);

  return (
    <div
      role="alertdialog"
      aria-label={`来自 ${invite.fromUsername} 的联机邀请`}
      data-incoming-invite={invite.inviteId}
      className="pointer-events-auto relative w-[min(420px,calc(100vw-24px))] rounded-[14px] guild-charter border border-[#ebc978]/72 shadow-[0_18px_48px_rgba(0,0,0,0.82),0_0_28px_rgba(235,201,120,0.24)] overflow-hidden hud-popover-enter"
    >
      {/* Top 30s expiry hairline */}
      <div
        aria-hidden="true"
        className="absolute top-0 inset-x-0 h-[2.5px] bg-black/45 overflow-hidden"
      >
        <div
          className="w-full h-full origin-left"
          style={{
            transform: `scaleX(${progress})`,
            transition: 'transform 130ms linear',
            background:
              'linear-gradient(90deg, #b88e3d 0%, #e8c673 65%, #fff3c4 100%)',
          }}
        />
      </div>

      <div className="px-4 py-3.5 pt-4 space-y-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="mt-0.5 w-8 h-8 rounded-[9px] bg-[#e2c57a]/16 border border-[#e2c57a]/45 inline-flex items-center justify-center shrink-0">
              <Gem
                size={15}
                strokeWidth={1.85}
                absoluteStrokeWidth
                className="text-[#f4d88c]"
              />
            </span>
            <div className="min-w-0">
              <div className="text-[13.5px] font-bold text-[#fbf3df] leading-snug">
                <span className="text-[#f4d88c]">{invite.fromUsername}</span>{' '}
                邀请你加入联机对局
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#c4b9a4] tabular-nums">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-white/[0.06] border border-[#e6d5b2]/[0.12]">
                  <Crown size={10.5} className="text-[#e6c473]" />
                  目标 {invite.winningPoints} 分
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-white/[0.06] border border-[#e6d5b2]/[0.12]">
                  <Clock size={10.5} className="text-[#e6c473]" />
                  {invite.turnTimeLimitSec !== null
                    ? `${invite.turnTimeLimitSec} 秒/回合`
                    : '不限时'}
                </span>
                <span className="px-1.5 py-0.5 rounded-[5px] bg-white/[0.06] border border-[#e6d5b2]/[0.12]">
                  房间 {invite.roomCode}（{invite.seatCount}/{invite.maxPlayers}）
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="婉拒邀请"
            onClick={() => respondToInvite(invite.inviteId, false)}
            className="w-6 h-6 rounded-full inline-flex items-center justify-center text-[#a99e8a] hover:text-[#f5ecd9] hover:bg-white/[0.08] cursor-pointer shrink-0"
          >
            <X size={13} />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            data-invite-decline={invite.inviteId}
            onClick={() => respondToInvite(invite.inviteId, false)}
            className={`h-8 px-3.5 rounded-[8px] bg-white/[0.06] hover:bg-white/[0.12] border border-[#e6d5b2]/[0.16] text-[12px] font-medium text-[#d6cbb7] cursor-pointer ${INVITE_BTN_MOTION}`}
          >
            婉拒
          </button>
          <button
            type="button"
            data-invite-accept={invite.inviteId}
            onClick={() => respondToInvite(invite.inviteId, true)}
            style={{
              boxShadow:
                'inset 0 1px 0 rgba(255, 250, 232, 0.5), 0 4px 14px rgba(0, 0, 0, 0.4)',
            }}
            className={`h-8 px-4 rounded-[8px] bg-[#e2c57a] hover:bg-[#ecd496] border border-[#f5e3b2]/65 text-[#171209] text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${INVITE_BTN_MOTION}`}
          >
            <Check size={13} strokeWidth={2.3} absoluteStrokeWidth />
            <span>接受并入座</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** Global non-blocking stack of incoming online room invitations */
export function InviteOverlay() {
  const incomingInvites = useGameStore((s) => s.incomingInvites);
  if (incomingInvites.length === 0) return null;

  return (
    <div className="pointer-events-none fixed top-[64px] left-1/2 -translate-x-1/2 z-[55] flex flex-col items-center gap-2.5">
      {incomingInvites.map((invite) => (
        <InviteCard key={invite.inviteId} invite={invite} />
      ))}
    </div>
  );
}
