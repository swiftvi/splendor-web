import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Dices,
  Edit3,
  Send,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  MAX_USERNAME_LENGTH,
  validateUsername,
} from '../transport/multiplayerProtocol';
import { useGameStore } from '../store/useGameStore';
import { pickRandomNickname } from '../utils/nicknames';
import {
  formatLatencyMs,
  getLatencyDotClass,
  getLatencyToneClass,
} from './latencyFormat';

const BTN_MOTION =
  'transition-[background-color,border-color,color,transform,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

/**
 * Compact collapsed pill button for TopBar / HallTopBar / MobileTopBar.
 * Displays live online player count + optional unique username; toggles OnlineUsersPopover.
 */
export function OnlineUsersButton({
  compact = false,
  showName = false,
  showLatency = !compact,
}: {
  compact?: boolean;
  showName?: boolean;
  showLatency?: boolean;
}) {
  const onlineUsers = useGameStore((s) => s.onlineUsers);
  const wsConnected = useGameStore((s) => s.wsConnected);
  const userProfile = useGameStore((s) => s.userProfile);
  const connectionMode = useGameStore((s) => s.connectionMode);
  const room = useGameStore((s) => s.room);
  const localRttMs = useGameStore((s) => s.localRttMs);
  const showPanel = useGameStore((s) => s.showOnlineUsersPanel);
  const setShowPanel = useGameStore((s) => s.setShowOnlineUsersPanel);

  const count = onlineUsers.length;
  const hasLiveLatency =
    showLatency &&
    connectionMode === 'remote' &&
    room !== null &&
    localRttMs !== null &&
    Number.isFinite(localRttMs);

  const dotClass = hasLiveLatency
    ? `${getLatencyDotClass(localRttMs)} shadow-[0_0_8px_rgba(69,212,144,0.65)]`
    : wsConnected
      ? 'bg-[#45d490] shadow-[0_0_8px_rgba(69,212,144,0.85)]'
      : 'bg-[#948a78]';

  const titleParts: string[] = [`在线 ${count} 人`];
  if (hasLiveLatency) titleParts.push(`延迟 ${formatLatencyMs(localRttMs)}`);
  if (userProfile) titleParts.push(`ID：${userProfile.username}`);

  return (
    <button
      type="button"
      data-online-users-trigger="true"
      aria-label={`在线玩家 ${count} 人${hasLiveLatency ? `，延迟 ${formatLatencyMs(localRttMs)}` : ''}`}
      aria-expanded={showPanel}
      title={titleParts.join(' / ')}
      onClick={() => setShowPanel(!showPanel)}
      className={`inline-flex items-center gap-1.5 rounded-full border cursor-pointer select-none whitespace-nowrap ${BTN_MOTION} ${
        compact ? 'h-7 px-2 text-[10.5px]' : 'h-8 px-3 text-[11.5px]'
      } ${
        showPanel
          ? 'bg-[#2a2114]/96 border-[#e8c673]/78 text-[#fff1c6] shadow-[0_0_14px_rgba(232,198,115,0.28)]'
          : 'bg-[#1a2620]/86 hover:bg-[#22332a]/92 border-[#5ec294]/42 hover:border-[#8be0b8]/70 text-[#d8f4e5]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`}
      />
      <Users
        size={compact ? 11.5 : 13}
        strokeWidth={1.85}
        absoluteStrokeWidth
        className="shrink-0 text-[#8de5bb]"
      />
      <span className="font-semibold tabular-nums">{count}</span>
      {hasLiveLatency && (
        <>
          <span
            aria-hidden="true"
            className="w-px h-3 bg-[#e6d5b2]/22 shrink-0"
          />
          <span
            data-online-pill-latency="true"
            className={`font-semibold tabular-nums ${getLatencyToneClass(localRttMs)}`}
          >
            {formatLatencyMs(localRttMs)}
          </span>
        </>
      )}
      {showName && userProfile && (
        <>
          <span
            aria-hidden="true"
            className="w-px h-3 bg-[#e6d5b2]/25 shrink-0"
          />
          <span className="max-w-[96px] truncate font-medium text-[#f5e3b4]">
            {userProfile.username}
          </span>
        </>
      )}
    </button>
  );
}

/**
 * Floating Renaissance drawer/popover showing:
 * 1. Your persistent unique ID with live availability check & instant rename
 * 2. Real-time online players list with status & 1-click Invite / Join
 */
export function OnlineUsersPopover() {
  const open = useGameStore((s) => s.showOnlineUsersPanel);
  const setOpen = useGameStore((s) => s.setShowOnlineUsersPanel);
  const userProfile = useGameStore((s) => s.userProfile);
  const onlineUsers = useGameStore((s) => s.onlineUsers);
  const wsConnected = useGameStore((s) => s.wsConnected);
  const userError = useGameStore((s) => s.userError);
  const usernameCheck = useGameStore((s) => s.usernameCheck);
  const checkUsername = useGameStore((s) => s.checkUsername);
  const renameUser = useGameStore((s) => s.renameUser);
  const clearUserError = useGameStore((s) => s.clearUserError);
  const inviteOnlineUser = useGameStore((s) => s.inviteOnlineUser);
  const joinOnlineRoom = useGameStore((s) => s.joinOnlineRoom);
  const sentInviteCooldowns = useGameStore((s) => s.sentInviteCooldowns);
  const room = useGameStore((s) => s.room);
  const connectionMode = useGameStore((s) => s.connectionMode);

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [, setNowTick] = useState(() => Date.now());
  const panelRef = useRef<HTMLDivElement>(null);

  const isInPlayingMatch =
    connectionMode === 'remote' && room?.status === 'playing';
  const myRoomCode = connectionMode === 'remote' ? room?.roomCode ?? null : null;

  useEffect(() => {
    if (!open) {
      setEditingName(false);
      return;
    }
    if (userProfile) {
      setDraftName(userProfile.username);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, userProfile, setOpen]);

  // Close edit mode smoothly once rename succeeds
  useEffect(() => {
    if (editingName && userProfile && draftName.trim() === userProfile.username) {
      setEditingName(false);
    }
  }, [userProfile, editingName, draftName]);

  // Debounced live uniqueness check while editing
  useEffect(() => {
    if (!open || !editingName) return;
    const trimmed = draftName.trim();
    if (!trimmed || trimmed === userProfile?.username) return;
    const timer = window.setTimeout(() => {
      checkUsername(trimmed);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, editingName, draftName, userProfile?.username, checkUsername]);

  // Refresh cooldown labels smoothly while open
  useEffect(() => {
    if (!open || Object.keys(sentInviteCooldowns).length === 0) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, sentInviteCooldowns]);

  if (!open) return null;

  const trimmedDraft = draftName.trim();
  const draftValidation = validateUsername(trimmedDraft);
  const isUnchanged = Boolean(
    userProfile && trimmedDraft === userProfile.username,
  );
  const activeCheck =
    usernameCheck && usernameCheck.username.trim() === trimmedDraft
      ? usernameCheck
      : null;
  const canSaveRename =
    draftValidation.valid &&
    !isUnchanged &&
    (activeCheck ? activeCheck.available : true);

  const handleSaveRename = () => {
    if (!canSaveRename) return;
    renameUser(trimmedDraft);
  };

  const nowMs = Date.now();
  const otherUsers = onlineUsers.filter(
    (u) => u.userId !== userProfile?.userId,
  );

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-auto"
      onMouseDown={(e) => {
        if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
          setOpen(false);
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-label="在线玩家与个人名号"
        className="hud-popover-enter fixed top-[54px] right-3 sm:right-4 w-[min(352px,calc(100vw-24px))] max-h-[min(560px,calc(100dvh-80px))] guild-charter rounded-[14px] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#e6d5b2]/[0.12] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                wsConnected
                  ? 'bg-[#45d490] shadow-[0_0_8px_rgba(69,212,144,0.8)]'
                  : 'bg-[#948a78]'
              }`}
            />
            <h2 className="font-display text-[14px] font-bold tracking-[0.06em] text-[#f5ecd9] truncate">
              在线玩家
            </h2>
            <span className="px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-[#e6d5b2]/[0.12] text-[10.5px] font-semibold text-[#c9bfa9] tabular-nums shrink-0">
              {onlineUsers.length}
            </span>
          </div>
          <button
            type="button"
            aria-label="关闭在线玩家列表"
            onClick={() => setOpen(false)}
            className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[#bdb29c] hover:text-[#f5ecd9] hover:bg-white/[0.08] cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>

        {/* My Unique Profile Card */}
        {userProfile && (
          <div className="px-4 py-3 border-b border-[#e6d5b2]/[0.10] bg-black/22 shrink-0">
            {!editingName ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-bold text-[#fbecc0] truncate">
                  {userProfile.username}
                </span>
                <button
                  type="button"
                  data-online-rename-btn="true"
                  disabled={isInPlayingMatch}
                  aria-label="修改我的唯一 ID"
                  title={
                    isInPlayingMatch
                      ? '对局进行中暂无法修改 ID'
                      : '修改我的唯一 ID'
                  }
                  onClick={() => {
                    clearUserError();
                    setDraftName(userProfile.username);
                    setEditingName(true);
                  }}
                  className={`w-7 h-7 rounded-full border inline-flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${BTN_MOTION} bg-white/[0.05] hover:bg-[#e2c57a]/16 border-[#e6d5b2]/[0.16] hover:border-[#d6b873]/55 text-[#e6d5b2]`}
                >
                  <Edit3 size={12.5} strokeWidth={1.85} absoluteStrokeWidth />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="h-9 pl-2.5 pr-1 rounded-[8px] bg-black/40 border border-[#d6b873]/55 flex items-center gap-1">
                  <input
                    type="text"
                    autoFocus
                    aria-label="输入新的唯一 ID"
                    maxLength={MAX_USERNAME_LENGTH}
                    value={draftName}
                    onChange={(e) => {
                      clearUserError();
                      setDraftName(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveRename();
                      if (e.key === 'Escape') setEditingName(false);
                    }}
                    placeholder="1 至 14 字，中英文皆可"
                    className="flex-1 min-w-0 bg-transparent text-[13px] font-medium text-[#f6efe0] placeholder:text-[#7c7364] outline-none"
                  />
                  <button
                    type="button"
                    aria-label="随机生成唯一 ID"
                    title="随机生成"
                    onClick={() => {
                      clearUserError();
                      const next = pickRandomNickname([
                        draftName,
                        ...onlineUsers.map((u) => u.username),
                      ]);
                      setDraftName(next);
                      checkUsername(next);
                    }}
                    className={`w-7 h-7 rounded-[6px] inline-flex items-center justify-center text-[#d8caa8] hover:text-[#f8e4aa] hover:bg-[#e2c57a]/16 cursor-pointer shrink-0 ${BTN_MOTION}`}
                  >
                    <Dices size={13.5} strokeWidth={1.8} absoluteStrokeWidth />
                  </button>
                </div>

                {/* Live availability or error feedback */}
                {userError ? (
                  <p className="text-[11px] text-[#f3aeb8]">{userError}</p>
                ) : !isUnchanged && trimmedDraft.length > 0 && activeCheck ? (
                  <p
                    className={`text-[11px] ${
                      activeCheck.available
                        ? 'text-[#74e2aa]'
                        : 'text-[#f3aeb8]'
                    }`}
                  >
                    {activeCheck.available
                      ? '可用'
                      : activeCheck.reason ?? '已被占用'}
                  </p>
                ) : null}

                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearUserError();
                      setEditingName(false);
                    }}
                    className={`h-7 px-2.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.10] border border-[#e6d5b2]/[0.14] text-[11.5px] text-[#cfc5b2] cursor-pointer ${BTN_MOTION}`}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={!canSaveRename}
                    onClick={handleSaveRename}
                    className={`h-7 px-3 rounded-[7px] bg-[#e2c57a] hover:bg-[#ecd496] disabled:opacity-40 text-[#171209] text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed ${BTN_MOTION}`}
                  >
                    <Check size={12} strokeWidth={2.2} absoluteStrokeWidth />
                    <span>保存</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Live Online Players Roster */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1.5">
          {otherUsers.length === 0 ? (
            <div className="py-8 px-4 text-center space-y-2">
              <Users
                size={20}
                strokeWidth={1.5}
                className="mx-auto text-[#a99e8a]/50"
              />
              <p className="text-[12px] text-[#a99e8a]">暂无其他在线玩家</p>
            </div>
          ) : (
            otherUsers.map((u) => {
              const cooldownUntil = sentInviteCooldowns[u.userId] ?? 0;
              const cooldownSec =
                cooldownUntil > nowMs
                  ? Math.ceil((cooldownUntil - nowMs) / 1000)
                  : 0;
              const isInMyRoom = Boolean(
                myRoomCode && u.roomCode === myRoomCode,
              );
              const isFullLobby =
                u.status === 'lobby' &&
                u.roomSeatCount !== null &&
                u.roomMaxPlayers !== null &&
                u.roomSeatCount >= u.roomMaxPlayers;
              const canInvite =
                !isInPlayingMatch &&
                !isInMyRoom &&
                u.status !== 'playing' &&
                cooldownSec === 0 &&
                (!room ||
                  (room.status === 'lobby' &&
                    room.seats.length < room.maxPlayers));
              const canJoinTheirLobby =
                !isInPlayingMatch &&
                !isInMyRoom &&
                u.status === 'lobby' &&
                Boolean(u.roomCode) &&
                !isFullLobby;

              return (
                <div
                  key={u.userId}
                  data-online-user-id={u.userId}
                  className="px-3 py-2.5 rounded-[9px] bg-black/28 border border-[#e6d5b2]/[0.09] hover:border-[#d6b873]/30 flex items-center justify-between gap-2 transition-colors"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        u.status === 'idle' || isInMyRoom
                          ? 'bg-[#45d490] shadow-[0_0_6px_rgba(69,212,144,0.75)]'
                          : u.status === 'lobby'
                            ? 'bg-[#e6c26b] shadow-[0_0_6px_rgba(230,194,107,0.6)]'
                            : 'bg-[#8d8372]'
                      }`}
                    />
                    <span className="text-[13px] font-semibold text-[#f3ead8] truncate">
                      {u.username}
                    </span>
                    {!isInMyRoom && u.status === 'lobby' && (
                      <span className="text-[10.5px] text-[#cbb88b] tabular-nums shrink-0">
                        {u.roomSeatCount ?? 1}/{u.roomMaxPlayers ?? 4}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isInMyRoom ? (
                      <span className="px-2 py-0.5 rounded-[6px] bg-[#1b3629]/70 border border-[#5ec294]/38 text-[10.5px] font-medium text-[#9ce8c4]">
                        同房
                      </span>
                    ) : u.status === 'playing' ? (
                      <span className="px-2 py-0.5 rounded-[6px] bg-white/[0.04] border border-white/[0.08] text-[10.5px] text-[#8d8372]">
                        对局中
                      </span>
                    ) : cooldownSec > 0 ? (
                      <span className="px-2 py-0.5 rounded-[6px] bg-[#e2c57a]/14 border border-[#d6b873]/38 text-[10.5px] font-semibold text-[#edd593] tabular-nums">
                        {cooldownSec}s
                      </span>
                    ) : (
                      <>
                        {canJoinTheirLobby && u.roomCode && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              joinOnlineRoom(
                                u.roomCode!,
                                userProfile?.username ?? '玩家',
                              );
                            }}
                            className={`h-7 px-2 rounded-[7px] bg-white/[0.07] hover:bg-white/[0.14] border border-[#e6d5b2]/[0.18] text-[11px] font-medium text-[#ece2ce] inline-flex items-center gap-1 cursor-pointer ${BTN_MOTION}`}
                          >
                            <UserPlus size={11} strokeWidth={1.9} />
                            <span>加入</span>
                          </button>
                        )}
                        {canInvite && (
                          <button
                            type="button"
                            data-invite-user={u.userId}
                            onClick={() => inviteOnlineUser(u.userId)}
                            className={`h-7 px-2.5 rounded-[7px] bg-[#e2c57a] hover:bg-[#ecd496] border border-[#f5e3b2]/60 text-[#171209] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${BTN_MOTION}`}
                          >
                            <Send size={10.5} strokeWidth={2.1} />
                            <span>邀请</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
