import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  ChevronRight,
  Crown,
  Dices,
  Edit3,
  Feather,
  Gem,
  Globe,
  Users,
} from 'lucide-react';
import {
  MAX_USERNAME_LENGTH,
  validateUsername,
} from '../transport/multiplayerProtocol';
import { useGameStore } from '../store/useGameStore';
import { useDeviceLayout } from '../utils/device';
import { pickRandomNickname } from '../utils/nicknames';
import { AudioControllerButton } from './AudioController';
import { OnlineUsersButton } from './OnlineUsersPopover';
import { QualityControllerButton } from './QualityController';

const HALL_BTN_MOTION =
  'transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.98] [-webkit-tap-highlight-color:transparent]';

/**
 * First-time visitor welcome card ("确立名号") shown strictly once until the user picks
 * their persistent unique ID (Chinese, English, digits, etc.).
 */
function WelcomeNameCard() {
  const onlineUsers = useGameStore((s) => s.onlineUsers);
  const userError = useGameStore((s) => s.userError);
  const usernameCheck = useGameStore((s) => s.usernameCheck);
  const registerUser = useGameStore((s) => s.registerUser);
  const checkUsername = useGameStore((s) => s.checkUsername);
  const clearUserError = useGameStore((s) => s.clearUserError);
  const pendingInviteCode = useGameStore((s) => s.pendingInviteCode);

  const [inputName, setInputName] = useState('');

  useEffect(() => {
    const trimmed = inputName.trim();
    if (!trimmed) return;
    const timer = window.setTimeout(() => {
      checkUsername(trimmed);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [inputName, checkUsername]);

  const trimmed = inputName.trim();
  const validation = validateUsername(trimmed);
  const activeCheck =
    usernameCheck && usernameCheck.username.trim() === trimmed
      ? usernameCheck
      : null;
  const canSubmit =
    validation.valid && (activeCheck ? activeCheck.available : true);

  const handleSubmit = () => {
    if (!canSubmit) return;
    registerUser(trimmed);
  };

  const handlePickRandom = () => {
    clearUserError();
    const candidate = pickRandomNickname([
      inputName,
      ...onlineUsers.map((u) => u.username),
    ]);
    setInputName(candidate);
    checkUsername(candidate);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="确立你的唯一 ID"
      className="relative w-full max-w-[420px] guild-charter rounded-[18px] px-6 py-6 sm:px-7 sm:py-7 shadow-[0_24px_64px_rgba(0,0,0,0.82)]"
    >
      {/* Subtle 4-corner engraved brass brackets */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2.5 left-2.5 w-3 h-3 border-t border-l border-[#d6b873]/48"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2.5 right-2.5 w-3 h-3 border-t border-r border-[#d6b873]/48"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2.5 left-2.5 w-3 h-3 border-b border-l border-[#d6b873]/48"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2.5 right-2.5 w-3 h-3 border-b border-r border-[#d6b873]/48"
      />

      <div className="text-center mb-5">
        <div className="inline-flex items-center justify-center w-11 h-11 rounded-[12px] bg-gradient-to-b from-[#3f2f16] to-[#1f170b] border border-[#e6c473]/65 shadow-[0_6px_18px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,244,206,0.35)] mb-3">
          <Crown
            size={20}
            strokeWidth={1.85}
            absoluteStrokeWidth
            className="text-[#f5d88b]"
          />
        </div>
        <div className="font-display text-[11px] font-semibold tracking-[0.26em] text-[#d6b873]/85 uppercase">
          SPLENDOR
        </div>
        <h2 className="mt-1 font-display text-[20px] font-bold tracking-[0.06em] text-[#f8f0dc]">
          确立你的商会名号
        </h2>
        <p className="mt-1.5 text-[12px] text-[#bdb29c] leading-relaxed">
          {pendingInviteCode
            ? `已收到房间 ${pendingInviteCode} 的邀请，起个唯一 ID 后将直接为你入座`
            : '中英文、数字皆可，全服唯一保留，进入后随时可以修改'}
        </p>
      </div>

      <div className="space-y-3">
        <div className="h-11 pl-3.5 pr-1.5 rounded-[10px] bg-black/40 border border-[#e6d5b2]/[0.20] focus-within:border-[#e6c473] flex items-center gap-2 transition-colors">
          <input
            type="text"
            autoFocus
            data-welcome-name-input="true"
            aria-label="输入你的唯一 ID"
            maxLength={MAX_USERNAME_LENGTH}
            value={inputName}
            placeholder="输入中英文 ID（1 至 14 字）"
            onChange={(e) => {
              clearUserError();
              setInputName(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSubmit();
            }}
            className="flex-1 min-w-0 bg-transparent text-[14px] font-medium text-[#f8f1e2] placeholder:text-[#7c7364] outline-none"
          />
          <button
            type="button"
            data-welcome-random-btn="true"
            onClick={handlePickRandom}
            title="随机生成一个不重名的名号"
            className={`h-8 px-2.5 rounded-[7px] bg-white/[0.06] hover:bg-[#e2c57a]/18 border border-[#e6d5b2]/[0.14] hover:border-[#d6b873]/50 text-[11.5px] font-medium text-[#e0d2b6] hover:text-[#fae6b0] inline-flex items-center gap-1 cursor-pointer shrink-0 ${HALL_BTN_MOTION}`}
          >
            <Dices size={13.5} strokeWidth={1.8} absoluteStrokeWidth />
            <span>随机</span>
          </button>
        </div>

        {/* Live availability / validation feedback */}
        <div className="min-h-[18px] px-0.5 text-[11.5px]">
          {userError ? (
            <span className="text-[#f3aeb8]">{userError}</span>
          ) : trimmed.length > 0 && activeCheck ? (
            <span
              className={
                activeCheck.available ? 'text-[#74e2aa]' : 'text-[#f3aeb8]'
              }
            >
              {activeCheck.available
                ? '该 ID 当前可用'
                : activeCheck.reason ?? '该 ID 已被其他玩家占用'}
            </span>
          ) : (
            <span className="text-[#8d8372]">
              {onlineUsers.length > 0
                ? `当前已有 ${onlineUsers.length} 位玩家在线，可直接一键邀请开局`
                : '起完名号即可邀请好友或挑战 AI 商匠'}
            </span>
          )}
        </div>

        <button
          type="button"
          data-welcome-submit-btn="true"
          disabled={!canSubmit}
          onClick={handleSubmit}
          style={{
            boxShadow:
              'inset 0 1px 0 rgba(255, 250, 232, 0.52), 0 8px 22px rgba(0, 0, 0, 0.5)',
          }}
          className={`w-full py-2.5 rounded-[11px] bg-[#e2c57a] hover:bg-[#ecd496] disabled:opacity-40 border border-[#f5e3b2]/65 text-[#171209] text-[13.5px] font-bold tracking-[0.08em] inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed ${HALL_BTN_MOTION}`}
        >
          <Gem size={14.5} strokeWidth={1.9} absoluteStrokeWidth />
          <span>
            {pendingInviteCode ? '确立名号并进入房间' : '确立名号，步入会堂'}
          </span>
        </button>
      </div>
    </div>
  );
}

/**
 * Serene Renaissance Entry Hall displayed over the live 3D board before starting a match.
 * Eliminates dropping players into an unwanted pre-started AI game on initial visit.
 */
export function MainHall() {
  const { isMobilePortrait } = useDeviceLayout();
  const appScreen = useGameStore((s) => s.appScreen);
  const authStatus = useGameStore((s) => s.authStatus);
  const userProfile = useGameStore((s) => s.userProfile);
  const onlineUsers = useGameStore((s) => s.onlineUsers);
  const showSetupModal = useGameStore((s) => s.showSetupModal);
  const openSetupForMode = useGameStore((s) => s.openSetupForMode);
  const setShowRulesModal = useGameStore((s) => s.setShowRulesModal);
  const setShowOnlineUsersPanel = useGameStore(
    (s) => s.setShowOnlineUsersPanel,
  );

  if (appScreen !== 'hall') return null;

  const needsName = authStatus === 'needs_name' || !userProfile;
  const otherOnlineUsers = onlineUsers.filter(
    (u) => u.userId !== userProfile?.userId,
  );
  const idleOthers = otherOnlineUsers.filter((u) => u.status === 'idle');

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col">
      {/* Soft warm atmospheric vignette framing the live 3D tabletop behind */}
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 68% 68% at 50% 50%, rgba(12, 9, 6, 0.24) 0%, rgba(10, 8, 6, 0.62) 100%)',
        }}
      />

      {/* Minimalist Top Bar: Brand + Collapsed Online Users Pill + Controls */}
      <header className="relative z-30 pointer-events-none px-3.5 sm:px-5 pt-2.5 pb-3 flex items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-2.5 select-none">
          <h1 className="font-display text-[16px] sm:text-[17px] font-semibold tracking-[0.22em] text-[#f4ecdc] leading-none [text-shadow:0_2px_12px_rgba(0,0,0,0.85)]">
            SPLENDOR
          </h1>
          <span className="hidden sm:inline text-[11px] tracking-[0.14em] text-[#d6b873]/75">
            璀璨宝石
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          {!needsName && (
            <OnlineUsersButton
              compact={isMobilePortrait}
              showName={!isMobilePortrait}
            />
          )}

          <nav
            aria-label="主厅控制"
            className={`hud-glass rounded-full flex items-center gap-0.5 ${
              isMobilePortrait ? 'p-0.5' : 'p-1'
            }`}
          >
            <QualityControllerButton compact={isMobilePortrait} />
            <AudioControllerButton />
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              title="规则手册"
              aria-label="规则手册"
              className={`${
                isMobilePortrait ? 'w-7 h-7' : 'w-8 h-8'
              } rounded-full inline-flex items-center justify-center text-[#cfc5b2] hover:text-[#f6efe0] hover:bg-white/[0.08] cursor-pointer ${HALL_BTN_MOTION}`}
            >
              <BookOpen
                size={isMobilePortrait ? 13.5 : 14}
                strokeWidth={1.65}
                absoluteStrokeWidth
                className="shrink-0"
              />
            </button>
          </nav>
        </div>
      </header>

      {/* Center Stage: Welcome Naming Card (first visit) OR Main Hall Launcher */}
      <div className="relative z-20 flex-1 flex items-center justify-center px-4 pb-6">
        {needsName ? (
          <div className="pointer-events-auto w-full flex justify-center">
            <WelcomeNameCard />
          </div>
        ) : !showSetupModal ? (
          <div
            data-main-hall-card="true"
            className="pointer-events-auto relative w-full max-w-[436px] guild-charter rounded-[18px] px-5 py-6 sm:px-6 sm:py-6 shadow-[0_24px_64px_rgba(0,0,0,0.8)]"
          >
            {/* Subtle 4-corner engraved brass brackets */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-2.5 left-2.5 w-3 h-3 border-t border-l border-[#d6b873]/48"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-2.5 right-2.5 w-3 h-3 border-t border-r border-[#d6b873]/48"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2.5 left-2.5 w-3 h-3 border-b border-l border-[#d6b873]/48"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2.5 right-2.5 w-3 h-3 border-b border-r border-[#d6b873]/48"
            />

            {/* Header & Personalized Greeting */}
            <div className="text-center mb-5">
              <div className="font-display text-[26px] sm:text-[28px] font-bold tracking-[0.2em] text-[#f8efd9] leading-none [text-shadow:0_2px_14px_rgba(228,197,126,0.3)]">
                SPLENDOR
              </div>
              <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[12.5px] text-[#d6cbb7]">
                <span>欢迎归来，</span>
                <button
                  type="button"
                  onClick={() => setShowOnlineUsersPanel(true)}
                  title="点击查看在线玩家或修改唯一 ID"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[#e2c57a]/14 hover:bg-[#e2c57a]/22 border border-[#d6b873]/40 text-[#fae7b2] font-semibold cursor-pointer transition-colors"
                >
                  <span className="max-w-[160px] truncate">
                    {userProfile.username}
                  </span>
                  <Edit3 size={10.5} strokeWidth={1.85} absoluteStrokeWidth />
                </button>
              </div>
            </div>

            {/* Live Online Players Quick Strip (opens collapsed OnlineUsersPopover) */}
            <button
              type="button"
              data-hall-online-strip="true"
              onClick={() => setShowOnlineUsersPanel(true)}
              className={`w-full mb-4 px-3.5 py-2.5 rounded-[11px] bg-[#16241d]/82 hover:bg-[#1c2f26]/90 border border-[#5ec294]/36 hover:border-[#8be0b8]/60 flex items-center justify-between gap-2 text-left cursor-pointer ${HALL_BTN_MOTION}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#45d490] shadow-[0_0_8px_rgba(69,212,144,0.85)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-[#d9f5e6] truncate">
                    {idleOthers.length > 0
                      ? `当前 ${onlineUsers.length} 位玩家在线（${idleOthers.length} 位空闲可邀）`
                      : `当前 ${Math.max(1, onlineUsers.length)} 位玩家在线`}
                  </div>
                  <div className="text-[10.5px] text-[#9ecab5] truncate">
                    {otherOnlineUsers.length > 0
                      ? otherOnlineUsers
                          .slice(0, 3)
                          .map((u) => u.username)
                          .join('、') +
                        (otherOnlineUsers.length > 3 ? ' 等' : '')
                      : '点击查看在线玩家或修改你的唯一 ID'}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#9be7c2] shrink-0">
                <Users size={12} strokeWidth={1.9} />
                <span>{idleOthers.length > 0 ? '去邀请' : '查看'}</span>
                <ChevronRight size={13} />
              </span>
            </button>

            {/* Primary Mode Launchers */}
            <div className="space-y-2.5">
              <button
                type="button"
                data-hall-mode-online="true"
                onClick={() => openSetupForMode('online')}
                style={{
                  boxShadow:
                    'inset 0 1px 0 rgba(255, 250, 232, 0.52), 0 8px 22px rgba(0, 0, 0, 0.48)',
                }}
                className={`w-full px-4 py-3 rounded-[12px] bg-[#e2c57a] hover:bg-[#ecd496] border border-[#f5e3b2]/70 text-[#171209] flex items-center justify-between gap-3 cursor-pointer ${HALL_BTN_MOTION}`}
              >
                <div className="flex items-center gap-3 min-w-0 text-left">
                  <span className="w-9 h-9 rounded-[9px] bg-[#171209]/12 inline-flex items-center justify-center shrink-0">
                    <Globe size={17} strokeWidth={2} absoluteStrokeWidth />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold tracking-wide leading-tight">
                      在线联机对战
                    </div>
                    <div className="text-[11px] text-[#3a2c12] mt-0.5 truncate">
                      一键邀请在线好友、创建房间或输入房间号加入
                    </div>
                  </div>
                </div>
                <ChevronRight size={17} strokeWidth={2.2} className="shrink-0" />
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-hall-mode-solo="true"
                  onClick={() => openSetupForMode('local', 'solo')}
                  className={`px-3.5 py-3 rounded-[12px] bg-black/32 hover:bg-white/[0.08] border border-[#e6d5b2]/[0.16] hover:border-[#d6b873]/52 text-left cursor-pointer ${HALL_BTN_MOTION}`}
                >
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#f4ecdc]">
                    <Feather
                      size={14}
                      strokeWidth={1.85}
                      absoluteStrokeWidth
                      className="text-[#e2c57a] shrink-0"
                    />
                    <span>人机对弈</span>
                  </div>
                  <div className="text-[10.5px] text-[#a99e8a] mt-1 leading-snug">
                    挑战 1 至 3 位 AI 商匠
                  </div>
                </button>

                <button
                  type="button"
                  data-hall-mode-pass="true"
                  onClick={() => openSetupForMode('local', 'pass')}
                  className={`px-3.5 py-3 rounded-[12px] bg-black/32 hover:bg-white/[0.08] border border-[#e6d5b2]/[0.16] hover:border-[#d6b873]/52 text-left cursor-pointer ${HALL_BTN_MOTION}`}
                >
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#f4ecdc]">
                    <ArrowLeftRight
                      size={14}
                      strokeWidth={1.85}
                      absoluteStrokeWidth
                      className="text-[#e2c57a] shrink-0"
                    />
                    <span>同机轮换</span>
                  </div>
                  <div className="text-[10.5px] text-[#a99e8a] mt-1 leading-snug">
                    2 至 4 人共用一台设备
                  </div>
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
