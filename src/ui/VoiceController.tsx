import { useEffect, useRef, useState } from 'react';
import {
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useGameStore } from '../store/useGameStore';
import { PlayerAvatar } from './PlayerAvatar';

const BUTTON_MOTION =
  'transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

/**
 * Compact 45-degree chamfered antique-brass & ebony-velvet Online Voice Chat controller.
 * Appears strictly in online multiplayer rooms, letting each player toggle voice / self-mic,
 * adjust any other online player's volume (0%-100%), or locally mute any specific player.
 */
export function VoiceControllerButton({ compact = false }: { compact?: boolean }) {
  const connectionMode = useGameStore((s) => s.connectionMode);
  const room = useGameStore((s) => s.room);
  const localSeatIndex = useGameStore((s) => s.localSeatIndex);
  const voiceJoined = useGameStore((s) => s.voiceJoined);
  const voiceSelfMuted = useGameStore((s) => s.voiceSelfMuted);
  const voiceListenOnly = useGameStore((s) => s.voiceListenOnly);
  const voiceAudioSuspended = useGameStore((s) => s.voiceAudioSuspended);
  const voiceError = useGameStore((s) => s.voiceError);
  const voiceSpeakingIds = useGameStore((s) => s.voiceSpeakingIds);
  const voicePeerStates = useGameStore((s) => s.voicePeerStates);
  const voicePeerPrefs = useGameStore((s) => s.voicePeerPrefs);
  const voiceAutoMutedIds = useGameStore((s) => s.voiceAutoMutedIds);
  const joinVoice = useGameStore((s) => s.joinVoice);
  const leaveVoice = useGameStore((s) => s.leaveVoice);
  const toggleVoiceSelfMute = useGameStore((s) => s.toggleVoiceSelfMute);
  const resumeVoiceAudio = useGameStore((s) => s.resumeVoiceAudio);
  const setPeerVoiceVolume = useGameStore((s) => s.setPeerVoiceVolume);
  const togglePeerVoiceMuted = useGameStore((s) => s.togglePeerVoiceMuted);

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

  if (connectionMode !== 'remote' || !room) return null;

  const mySeat =
    localSeatIndex !== null ? room.seats[localSeatIndex] : undefined;
  const isSelfSpeaking = Boolean(mySeat && voiceSpeakingIds[mySeat.playerId]);

  const otherHumanSeats = room.seats.filter(
    (s) => s.type === 'human' && s.seatIndex !== localSeatIndex,
  );
  const activeVoiceCount = room.seats.filter(
    (s) =>
      s.type === 'human' &&
      (voicePeerStates[s.playerId]?.joined ?? s.voiceJoined),
  ).length;

  return (
    <div ref={containerRef} className="relative flex items-center gap-0.5">
      {/* 1-click self mic toggle right in the top pill once joined */}
      {voiceJoined && (
        <button
          type="button"
          onClick={() => void toggleVoiceSelfMute()}
          title={
            voiceListenOnly
              ? '当前为仅收听模式（点击重试开启麦克风）'
              : voiceSelfMuted
                ? '麦克风已闭麦（点击开麦）'
                : '麦克风已开启（点击闭麦）'
          }
          aria-label={voiceSelfMuted ? '开启我的麦克风' : '关闭我的麦克风'}
          aria-pressed={!voiceSelfMuted}
          className={`relative ${
            compact ? 'w-[26px] h-[26px]' : 'w-8 h-8'
          } rounded-full inline-flex items-center justify-center cursor-pointer ${BUTTON_MOTION} ${
            voiceSelfMuted
              ? 'bg-[#8f1d32]/38 text-[#f4b8c1] hover:bg-[#8f1d32]/52'
              : isSelfSpeaking
                ? 'bg-[#1c4b35]/80 text-[#7ff0b8] shadow-[0_0_12px_rgba(82,209,149,0.42)]'
                : 'bg-[#1a392a]/65 text-[#7de5b2] hover:bg-[#224a37]/80'
          }`}
        >
          {voiceSelfMuted ? (
            <MicOff size={14} strokeWidth={1.8} absoluteStrokeWidth />
          ) : (
            <Mic size={14} strokeWidth={1.8} absoluteStrokeWidth />
          )}
        </button>
      )}

      {/* Voice channel & per-player mixer popover button (pure icon + optional active count badge) */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={
          voiceJoined
            ? '联机语音与玩家音量控制'
            : '开启联机语音或调节队友音量'
        }
        aria-label="联机语音控制"
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`relative ${
          compact ? 'h-[26px]' : 'h-8'
        } rounded-full inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${BUTTON_MOTION} ${
          activeVoiceCount > 0
            ? compact
              ? 'px-1.5'
              : 'px-2'
            : compact
              ? 'w-[26px]'
              : 'w-8'
        } ${
          open
            ? 'bg-white/[0.12] text-[#f4dfa4]'
            : voiceJoined
              ? 'text-[#9ce8c4] bg-[#1b3629]/55 hover:bg-[#224433]/75'
              : 'text-[#cfc5b2] hover:text-[#f6efe0] hover:bg-white/[0.08]'
        }`}
      >
        {voiceJoined ? (
          <Headphones size={14} strokeWidth={1.75} absoluteStrokeWidth />
        ) : (
          <Mic size={14} strokeWidth={1.7} absoluteStrokeWidth />
        )}
        {activeVoiceCount > 0 && (
          <span className="px-1 min-w-[15px] h-[15px] rounded-full bg-[#38c182]/25 border border-[#52d195]/55 text-[10px] font-bold text-[#8ef0be] inline-flex items-center justify-center tabular-nums leading-none">
            {activeVoiceCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="联机语音控制面板"
          style={{ transformOrigin: 'top right' }}
          className="absolute right-0 top-full mt-2.5 z-50 w-[296px] max-w-[calc(100vw-20px)] whitespace-normal hud-action-shadow hud-popover-enter"
        >
          <div className="relative">
            {/* 45-degree chamfered ebony-velvet & hammered antique-brass frame */}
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
              {/* Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 select-none">
                  <span
                    aria-hidden="true"
                    className={`w-[6px] h-[6px] rotate-45 border border-[#24190a] ${
                      voiceJoined ? 'bg-[#52d195]' : 'bg-[#e2c57a]'
                    }`}
                  />
                  <span className="font-display text-[13px] font-bold tracking-[0.08em] text-[#f3ead8] leading-none">
                    联机语音
                  </span>
                </div>

                {voiceJoined ? (
                  <button
                    type="button"
                    onClick={leaveVoice}
                    className={`h-[24px] px-2.5 rounded-[6px] bg-[#8f1d32]/28 hover:bg-[#8f1d32]/45 border border-[#d47482]/42 inline-flex items-center gap-1 text-[11px] font-medium text-[#f4c4cb] cursor-pointer ${BUTTON_MOTION}`}
                  >
                    <PhoneOff size={11} strokeWidth={1.85} absoluteStrokeWidth />
                    <span>退出语音</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void joinVoice()}
                    className={`h-[24px] px-2.5 rounded-[6px] bg-[#e2c57a] hover:bg-[#ecd496] border border-[#f5e4b8]/65 inline-flex items-center gap-1 text-[11px] font-bold text-[#171209] cursor-pointer ${BUTTON_MOTION}`}
                  >
                    <Mic size={11} strokeWidth={2} absoluteStrokeWidth />
                    <span>开启语音</span>
                  </button>
                )}
              </div>

              {/* Self mic control bar when joined */}
              {voiceJoined && mySeat && (
                <div className="rounded-[8px] px-2.5 py-2 bg-black/32 border border-[#d6b873]/20 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        voiceSelfMuted
                          ? 'bg-[#e07d8b]'
                          : isSelfSpeaking
                            ? 'bg-[#6bf0af] shadow-[0_0_8px_rgba(107,240,175,0.85)]'
                            : 'bg-[#52d195]/75'
                      }`}
                    />
                    <span className="text-[11.5px] font-medium text-[#efe6d4] truncate">
                      {voiceListenOnly
                        ? '仅收听'
                        : voiceSelfMuted
                          ? '已闭麦'
                          : isSelfSpeaking
                            ? '说话中'
                            : '已开麦'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleVoiceSelfMute()}
                    className={`h-[24px] px-2 rounded-[6px] border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 ${BUTTON_MOTION} ${
                      voiceSelfMuted
                        ? 'bg-[#2a1d1f] border-[#d47482]/42 text-[#f4c4cb] hover:bg-[#3a2528]'
                        : 'bg-[#1a3326] border-[#52d195]/42 text-[#9ce8c4] hover:bg-[#214232]'
                    }`}
                  >
                    {voiceSelfMuted ? (
                      <>
                        <Mic size={11} strokeWidth={1.85} absoluteStrokeWidth />
                        <span>开麦</span>
                      </>
                    ) : (
                      <>
                        <MicOff size={11} strokeWidth={1.85} absoluteStrokeWidth />
                        <span>闭麦</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {voiceJoined && voiceAudioSuspended && (
                <button
                  type="button"
                  onClick={() => void resumeVoiceAudio()}
                  className={`w-full rounded-[7px] px-2.5 py-2 bg-[#4a3414]/92 hover:bg-[#5e4219] border border-[#f0cf7b]/65 text-[11.5px] font-semibold text-[#fff1c6] text-center cursor-pointer ${BUTTON_MOTION}`}
                >
                  音频已被浏览器暂停，点击立即恢复收听与通话
                </button>
              )}

              {voiceError && (
                <div className="rounded-[7px] px-2.5 py-1.5 bg-[#332312]/80 border border-[#d6b873]/30 text-[11px] text-[#ecd69d] leading-relaxed whitespace-normal break-words">
                  {voiceError}
                </div>
              )}

              {/* Per-player volume & local mute mixer */}
              <div className="hud-tray-recess p-2.5 flex flex-col gap-3">
                {otherHumanSeats.length === 0 ? (
                  <div className="py-3.5 text-center text-[11.5px] text-[#a99e8a]">
                    暂无其他玩家
                  </div>
                ) : (
                  otherHumanSeats.map((seat) => {
                    const peerState = voicePeerStates[seat.playerId] ?? {
                      joined: seat.voiceJoined,
                      muted: seat.voiceMuted,
                    };
                    const rawPref = voicePeerPrefs[seat.playerId] ?? {
                      volume: 0.85,
                      muted: false,
                    };
                    const autoMuteReason = voiceAutoMutedIds[seat.playerId];
                    const pref = autoMuteReason
                      ? { ...rawPref, muted: true }
                      : rawPref;
                    const pct = Math.round(pref.volume * 100);
                    const displayPct = pref.muted ? 0 : pct;
                    const speaking = Boolean(voiceSpeakingIds[seat.playerId]);

                    const statusText = !seat.connected
                      ? '离线'
                      : autoMuteReason === 'same-device'
                        ? '同设备防啸叫静音'
                        : autoMuteReason === 'howling'
                          ? '防啸叫自动静音'
                          : pref.muted
                            ? '已闭麦该玩家'
                            : !peerState.joined
                              ? '未开启语音'
                              : peerState.muted
                                ? '对方已闭麦'
                                : speaking
                                  ? '正在说话'
                                  : '语音中';

                    const statusTone = !seat.connected
                      ? 'text-[#ea8e9a]'
                      : autoMuteReason
                        ? 'text-[#ecd69d]'
                        : pref.muted
                          ? 'text-[#ea8e9a]'
                          : !peerState.joined
                            ? 'text-[#8e8472]'
                            : peerState.muted
                              ? 'text-[#d6b873]'
                              : speaking
                                ? 'text-[#7ff0b8]'
                                : 'text-[#9ce8c4]';

                    return (
                      <div key={seat.playerId} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className={`rounded-full transition-shadow ${
                                speaking
                                  ? 'ring-2 ring-[#52d195] shadow-[0_0_10px_rgba(82,209,149,0.55)]'
                                  : ''
                              }`}
                            >
                              <PlayerAvatar
                                playerIndex={seat.seatIndex}
                                name={seat.name}
                                size={24}
                              />
                            </div>
                            <div className="min-w-0 flex flex-col">
                              <span className="text-[12px] font-medium text-[#efe6d4] truncate leading-tight">
                                {seat.name}
                              </span>
                              <span
                                className={`text-[10px] leading-tight ${statusTone}`}
                              >
                                {statusText}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`font-display text-[11px] font-semibold tabular-nums w-[32px] text-right select-none ${
                                pref.muted || pct === 0
                                  ? 'text-[#ea8e9a]'
                                  : 'text-[#ebd08c]'
                              }`}
                            >
                              {pref.muted ? '闭麦' : `${pct}%`}
                            </span>
                            <button
                              type="button"
                              onClick={() => togglePeerVoiceMuted(seat.playerId)}
                              title={
                                pref.muted
                                  ? `取消闭麦 ${seat.name}`
                                  : `闭麦 ${seat.name}（屏蔽其语音）`
                              }
                              aria-label={
                                pref.muted
                                  ? `取消闭麦 ${seat.name}`
                                  : `闭麦 ${seat.name}`
                              }
                              aria-pressed={pref.muted}
                              className={`w-[24px] h-[24px] rounded-[6px] border inline-flex items-center justify-center cursor-pointer ${BUTTON_MOTION} ${
                                pref.muted
                                  ? 'bg-[#8f1d32]/32 border-[#d47482]/48 text-[#f4b8c1] hover:bg-[#8f1d32]/48'
                                  : 'bg-[#241c13] border-[#d6b873]/40 text-[#edd188] hover:border-[#f0d894]/70 hover:bg-[#2f2418]'
                              }`}
                            >
                              {pref.muted ? (
                                <VolumeX
                                  size={12.5}
                                  strokeWidth={1.8}
                                  absoluteStrokeWidth
                                />
                              ) : (
                                <Volume2
                                  size={12.5}
                                  strokeWidth={1.8}
                                  absoluteStrokeWidth
                                />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Smooth antique-brass per-player volume slider */}
                        <div className="group relative h-4 flex items-center select-none">
                          <div
                            aria-hidden="true"
                            className="relative w-full h-[4.5px] rounded-full bg-[#0c0907] border border-[#c8a45d]/22 shadow-[inset_0_1px_3px_rgba(0,0,0,0.92)] overflow-hidden group-focus-within:border-[#ebd08c]/65"
                          >
                            <div
                              style={{ width: `${displayPct}%` }}
                              className={`h-full rounded-full ${
                                pref.muted
                                  ? 'bg-[#6e5d3d]/40'
                                  : 'bg-gradient-to-r from-[#8f6a27] via-[#d7b45e] to-[#f6e09e]'
                              }`}
                            />
                          </div>

                          <span
                            aria-hidden="true"
                            style={{ left: `calc(${displayPct}% - 6px)` }}
                            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 w-[12px] h-[12px] rounded-full border flex items-center justify-center ${
                              pref.muted
                                ? 'bg-[#2a2219] border-[#8b7650]/48'
                                : 'bg-gradient-to-b from-[#f6e1a2] via-[#cfa54d] to-[#7c5a1a] border-[#fff0c2]/72 shadow-[0_1px_4px_rgba(0,0,0,0.85)]'
                            }`}
                          />

                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={1}
                            value={displayPct}
                            aria-label={`${seat.name} 语音音量`}
                            aria-valuetext={pref.muted ? '已闭麦' : `${pct}%`}
                            onChange={(e) =>
                              setPeerVoiceVolume(
                                seat.playerId,
                                Number(e.target.value) / 100,
                              )
                            }
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer m-0"
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
