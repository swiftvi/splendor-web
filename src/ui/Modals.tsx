import { ReactNode, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Clock,
  Copy,
  Crown,
  Dices,
  Edit3,
  Feather,
  Gem,
  Globe,
  LogOut,
  Mic,
  MicOff,
  Minus,
  Plus,
  Send,
  User,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  MAX_RESERVED_CARDS,
  MAX_TOKENS,
  MAX_WINNING_POINTS,
  MIN_WINNING_POINTS,
  PlayerConfig,
  PlayerType,
  WINNING_POINTS,
  WINNING_POINTS_PRESETS,
  clampWinningPoints,
  getPlayerPoints,
  getTotalTokens,
} from '../game-core';
import { DEFAULT_PLAYERS, useGameStore } from '../store/useGameStore';
import { useDeviceLayout } from '../utils/device';
import { pickRandomNickname } from '../utils/nicknames';
import {
  DEFAULT_TURN_TIME_LIMIT_SEC,
  MAX_ROOM_PLAYERS,
  MAX_TURN_TIME_LIMIT_SEC,
  MIN_ROOM_PLAYERS,
  MIN_TURN_TIME_LIMIT_SEC,
  TURN_TIME_PRESETS,
  clampTurnTimeLimitSec,
  normalizeRoomCode,
} from '../transport/multiplayerProtocol';
import {
  formatLatencyMs,
  getLatencyDotClass,
  getLatencyToneClass,
} from './latencyFormat';
import { PlayerAvatar } from './PlayerAvatar';
import { VictoryCoronationModal } from './VictoryCoronationModal';

const AI_NAMES = ['美第奇商匠', '威尼斯珠宝商', '安特卫普行家', '佛罗伦萨大师'];
const HUMAN_DEFAULT_NAMES = ['玩家一', '玩家二', '玩家三', '玩家四'];

const SEAT_LABELS_BY_COUNT: Record<number, readonly string[]> = {
  2: ['下席', '上席'],
  3: ['下席', '左席', '右席'],
  4: ['下席', '左席', '上席', '右席'],
};

const MODAL_BUTTON_MOTION =
  'transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

/** Shared Renaissance Smoked-Obsidian Guild Charter frame with engraved antique-brass corner filigree */
function GuildCharter({
  title,
  onClose,
  maxWidth = 'max-w-[464px]',
  children,
}: {
  title: string;
  onClose?: () => void;
  maxWidth?: string;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[4px] p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className={`relative w-full ${maxWidth} max-h-[88dvh] overflow-y-auto guild-charter rounded-[14px] p-4 sm:p-7 text-[#f2ead9] overscroll-contain`}
      >
        {/* Engraved antique-brass corner filigree brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-3 left-3 w-3 h-3 border-t border-l border-[#d6b873]/50 rounded-tl-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-3 right-3 w-3 h-3 border-t border-r border-[#d6b873]/50 rounded-tr-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 left-3 w-3 h-3 border-b border-l border-[#d6b873]/50 rounded-bl-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 right-3 w-3 h-3 border-b border-r border-[#d6b873]/50 rounded-br-[2px]"
        />

        <div className="flex items-center justify-between pb-4 border-b border-[#e6d5b2]/[0.12]">
          <h2 className="font-display text-[19px] font-bold tracking-[0.08em] text-[#f2ead9]">
            {title}
          </h2>
          {onClose && (
            <button
              type="button"
              aria-label="关闭窗口"
              onClick={onClose}
              className={`w-8 h-8 rounded-full inline-flex items-center justify-center border border-transparent text-[#cfc5b2]/60 hover:text-[#f6efe0] hover:bg-white/[0.08] cursor-pointer ${MODAL_BUTTON_MOTION}`}
            >
              <X size={15} strokeWidth={1.75} absoluteStrokeWidth />
            </button>
          )}
        </div>

        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}

/** Compact antique-brass victory target selector (presets 10/15/20/25 + stepper 5..30) */
function WinningPointsSelector({
  value,
  onChange,
  disabled = false,
  label = '胜利目标',
  hint,
}: {
  value: number;
  onChange?: (next: number) => void;
  disabled?: boolean;
  label?: string;
  hint?: string;
}) {
  const step = (delta: number) => {
    if (disabled || !onChange) return;
    onChange(clampWinningPoints(value + delta));
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
      <div className="flex items-center gap-1.5">
        <Crown
          size={13}
          strokeWidth={1.8}
          absoluteStrokeWidth
          className="text-[#e2c57a] shrink-0"
        />
        <span className="text-[12px] text-[#bdb29c]">{label}</span>
        {hint && (
          <span className="text-[10.5px] text-[#8d8372]">{hint}</span>
        )}
      </div>

      {disabled || !onChange ? (
        <span className="px-2.5 py-1 rounded-[8px] bg-[#e2c57a]/14 border border-[#d6b873]/38 font-display text-[12.5px] font-bold text-[#f2db99] tabular-nums">
          {value} 声望
        </span>
      ) : (
        <div className="flex items-center gap-1.5">
          <div className="flex p-[2.5px] gap-0.5 bg-black/30 border border-[#e6d5b2]/[0.14] rounded-[9px]">
            {WINNING_POINTS_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChange(preset)}
                className={`px-2 py-0.5 rounded-[6.5px] text-[11.5px] font-semibold tabular-nums cursor-pointer ${MODAL_BUTTON_MOTION} ${
                  value === preset
                    ? 'bg-[#e2c57a] text-[#171209] shadow-[inset_0_1px_0_rgba(255,250,235,0.45)]'
                    : 'bg-transparent text-[#bdb29c] hover:text-[#f2ead9] hover:bg-white/[0.06]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-[9px] bg-black/30 border border-[#e6d5b2]/[0.14] p-[2.5px]">
            <button
              type="button"
              aria-label="减少胜利目标分数"
              disabled={value <= MIN_WINNING_POINTS}
              onClick={() => step(-1)}
              className={`w-6 h-6 rounded-[6px] inline-flex items-center justify-center text-[#d8ceb8] hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed ${MODAL_BUTTON_MOTION}`}
            >
              <Minus size={11.5} strokeWidth={2} absoluteStrokeWidth />
            </button>
            <span
              aria-label="当前胜利目标分数"
              className="min-w-[38px] text-center font-display text-[12px] font-bold text-[#f2db99] tabular-nums"
            >
              {value}分
            </span>
            <button
              type="button"
              aria-label="增加胜利目标分数"
              disabled={value >= MAX_WINNING_POINTS}
              onClick={() => step(1)}
              className={`w-6 h-6 rounded-[6px] inline-flex items-center justify-center text-[#d8ceb8] hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed ${MODAL_BUTTON_MOTION}`}
            >
              <Plus size={11.5} strokeWidth={2} absoluteStrokeWidth />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TurnTimeSelector({
  value,
  onChange,
  disabled = false,
  label = '思考时间',
  hint,
}: {
  value: number | null;
  onChange?: (next: number | null) => void;
  disabled?: boolean;
  label?: string;
  hint?: string;
}) {
  const [rememberedSec, setRememberedSec] = useState<number>(
    value ?? DEFAULT_TURN_TIME_LIMIT_SEC,
  );

  useEffect(() => {
    if (value !== null) {
      setRememberedSec(value);
    }
  }, [value]);

  const enabled = value !== null;
  const activeSec = value ?? rememberedSec;

  const toggleEnabled = () => {
    if (disabled || !onChange) return;
    onChange(enabled ? null : rememberedSec);
  };

  const step = (delta: number) => {
    if (disabled || !onChange || !enabled) return;
    onChange(clampTurnTimeLimitSec(activeSec + delta));
  };

  return (
    <div className="py-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Clock
            size={13}
            strokeWidth={1.8}
            absoluteStrokeWidth
            className={enabled ? 'text-[#e2c57a] shrink-0' : 'text-[#8d8372] shrink-0'}
          />
          <span className="text-[12px] text-[#bdb29c]">{label}</span>
          {hint && (
            <span className="text-[10.5px] text-[#8d8372]">{hint}</span>
          )}
        </div>

        {disabled || !onChange ? (
          <span
            className={`px-2.5 py-1 rounded-[8px] border font-display text-[12px] font-bold tabular-nums ${
              enabled
                ? 'bg-[#e2c57a]/14 border-[#d6b873]/38 text-[#f2db99]'
                : 'bg-white/[0.04] border-[#e6d5b2]/[0.14] text-[#a99e8a]'
            }`}
          >
            {enabled ? `${activeSec} 秒 / 回合` : '不限时'}
          </span>
        ) : (
          <button
            type="button"
            role="switch"
            aria-label={`开关${label}`}
            aria-checked={enabled}
            onClick={toggleEnabled}
            className="inline-flex items-center gap-2 cursor-pointer group"
          >
            <span
              className={`text-[11.5px] font-semibold tabular-nums transition-colors ${
                enabled ? 'text-[#f2db99]' : 'text-[#8d8372] group-hover:text-[#cfc5b2]'
              }`}
            >
              {enabled ? `每回合 ${activeSec} 秒` : '不限时'}
            </span>
            <span
              className={`inline-flex items-center w-9 h-5 p-0.5 rounded-full shrink-0 transition-colors duration-150 ${
                enabled
                  ? 'bg-[#e2c57a] shadow-[inset_0_0_0_1px_rgba(255,248,224,0.45)]'
                  : 'bg-white/[0.12] shadow-[inset_0_0_0_1px_rgba(230,213,178,0.22)]'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.5)] transition-[transform,background-color] duration-150 ${
                  enabled
                    ? 'translate-x-4 bg-[#171209]'
                    : 'translate-x-0 bg-[#d8ceb8]'
                }`}
              />
            </span>
          </button>
        )}
      </div>

      {!disabled && onChange && enabled && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
          <div className="flex p-[2.5px] gap-0.5 bg-black/30 border border-[#e6d5b2]/[0.14] rounded-[9px]">
            {TURN_TIME_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChange(preset)}
                className={`px-2 py-0.5 rounded-[6.5px] text-[11.5px] font-semibold tabular-nums cursor-pointer ${MODAL_BUTTON_MOTION} ${
                  activeSec === preset
                    ? 'bg-[#e2c57a] text-[#171209] shadow-[inset_0_1px_0_rgba(255,250,235,0.45)]'
                    : 'bg-transparent text-[#bdb29c] hover:text-[#f2ead9] hover:bg-white/[0.06]'
                }`}
              >
                {preset}s
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-[9px] bg-black/30 border border-[#e6d5b2]/[0.14] p-[2.5px]">
            <button
              type="button"
              aria-label="减少思考时间"
              disabled={activeSec <= MIN_TURN_TIME_LIMIT_SEC}
              onClick={() => step(-5)}
              className={`w-6 h-6 rounded-[6px] inline-flex items-center justify-center text-[#d8ceb8] hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed ${MODAL_BUTTON_MOTION}`}
            >
              <Minus size={11.5} strokeWidth={2} absoluteStrokeWidth />
            </button>
            <span
              aria-label="当前思考时间"
              className="min-w-[44px] text-center font-display text-[12px] font-bold text-[#f2db99] tabular-nums"
            >
              {activeSec}秒
            </span>
            <button
              type="button"
              aria-label="增加思考时间"
              disabled={activeSec >= MAX_TURN_TIME_LIMIT_SEC}
              onClick={() => step(5)}
              className={`w-6 h-6 rounded-[6px] inline-flex items-center justify-center text-[#d8ceb8] hover:bg-white/[0.08] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed ${MODAL_BUTTON_MOTION}`}
            >
              <Plus size={11.5} strokeWidth={2} absoluteStrokeWidth />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function SetupModal() {
  const show = useGameStore((s) => s.showSetupModal);
  const setupModalTab = useGameStore((s) => s.setupModalTab);
  const localSetupSubMode = useGameStore((s) => s.localSetupSubMode);
  const setShow = useGameStore((s) => s.setShowSetupModal);
  const startNewGame = useGameStore((s) => s.startNewGame);
  const userProfile = useGameStore((s) => s.userProfile);
  const onlineUsers = useGameStore((s) => s.onlineUsers);
  const sentInviteCooldowns = useGameStore((s) => s.sentInviteCooldowns);
  const inviteOnlineUser = useGameStore((s) => s.inviteOnlineUser);
  const setShowOnlineUsersPanel = useGameStore((s) => s.setShowOnlineUsersPanel);
  const currentWinningPoints = useGameStore((s) => s.game.winningPoints);
  const localPassHandoffEnabled = useGameStore(
    (s) => s.localPassHandoffEnabled,
  );
  const currentLocalTurnTimeLimitSec = useGameStore(
    (s) => s.localTurnTimeLimitSec,
  );

  const connectionMode = useGameStore((s) => s.connectionMode);
  const onlineStatus = useGameStore((s) => s.onlineStatus);
  const onlineError = useGameStore((s) => s.onlineError);
  const room = useGameStore((s) => s.room);
  const roomLatencies = useGameStore((s) => s.roomLatencies);
  const voiceJoined = useGameStore((s) => s.voiceJoined);
  const voicePeerStates = useGameStore((s) => s.voicePeerStates);
  const joinVoice = useGameStore((s) => s.joinVoice);
  const leaveVoice = useGameStore((s) => s.leaveVoice);
  const localSeatIndex = useGameStore((s) => s.localSeatIndex);
  const pendingInviteCode = useGameStore((s) => s.pendingInviteCode);
  const createOnlineRoom = useGameStore((s) => s.createOnlineRoom);
  const joinOnlineRoom = useGameStore((s) => s.joinOnlineRoom);
  const updateOnlineRoomSettings = useGameStore(
    (s) => s.updateOnlineRoomSettings,
  );
  const renameOnlineSeat = useGameStore((s) => s.renameOnlineSeat);
  const addOnlineAiSeat = useGameStore((s) => s.addOnlineAiSeat);
  const removeOnlineSeat = useGameStore((s) => s.removeOnlineSeat);
  const startOnlineGame = useGameStore((s) => s.startOnlineGame);
  const rematchOnlineGame = useGameStore((s) => s.rematchOnlineGame);
  const leaveOnlineRoom = useGameStore((s) => s.leaveOnlineRoom);
  const clearOnlineError = useGameStore((s) => s.clearOnlineError);
  const showToast = useGameStore((s) => s.showToast);

  const [players, setPlayers] = useState<PlayerConfig[]>(DEFAULT_PLAYERS);
  const [localSubMode, setLocalSubMode] = useState<'solo' | 'pass'>('solo');
  const [localWinningPoints, setLocalWinningPoints] = useState<number>(
    currentWinningPoints || WINNING_POINTS,
  );
  const [localTurnTimeDraft, setLocalTurnTimeDraft] = useState<number | null>(
    currentLocalTurnTimeLimitSec,
  );
  const [passHandoffDraft, setPassHandoffDraft] = useState<boolean>(
    localPassHandoffEnabled,
  );
  const [onlineWinningPoints, setOnlineWinningPoints] =
    useState<number>(WINNING_POINTS);
  const [onlineTurnTimeLimitSec, setOnlineTurnTimeLimitSec] = useState<
    number | null
  >(DEFAULT_TURN_TIME_LIMIT_SEC);
  const [activeTab, setActiveTab] = useState<'local' | 'online'>(setupModalTab);
  const [nickname, setNickname] = useState(
    () => userProfile?.username || pickRandomNickname(),
  );
  const [lobbySelfName, setLobbySelfName] = useState('');
  const [joinCode, setJoinCode] = useState(pendingInviteCode ?? '');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (userProfile?.username) {
      setNickname(userProfile.username);
    }
  }, [userProfile?.username]);

  const myLobbySeatName =
    room && localSeatIndex !== null ? room.seats[localSeatIndex]?.name ?? '' : '';

  useEffect(() => {
    if (myLobbySeatName) {
      setLobbySelfName(myLobbySeatName);
    }
  }, [myLobbySeatName]);

  useEffect(() => {
    if (show) {
      setActiveTab(setupModalTab);
      setLocalSubMode(localSetupSubMode);
      setPassHandoffDraft(localPassHandoffEnabled);
      setLocalTurnTimeDraft(currentLocalTurnTimeLimitSec);
      setPlayers((prev) => {
        const next = buildSeatsForMode(localSetupSubMode, prev.length, prev);
        if (
          userProfile?.username &&
          next[0] &&
          next[0].type === 'human' &&
          (next[0].name === '你' || next[0].name === '玩家一')
        ) {
          next[0] = { ...next[0], name: userProfile.username };
        }
        return next;
      });
    }
  }, [
    show,
    setupModalTab,
    localSetupSubMode,
    localPassHandoffEnabled,
    currentLocalTurnTimeLimitSec,
    userProfile?.username,
  ]);

  useEffect(() => {
    if (pendingInviteCode) {
      setJoinCode(pendingInviteCode);
      setActiveTab('online');
    }
  }, [pendingInviteCode]);

  if (!show) return null;

  const isInRoom = connectionMode === 'remote' && room !== null;
  const isHost = isInRoom && localSeatIndex === room.hostSeatIndex;
  const isConnecting = onlineStatus === 'connecting';

  const handleCopyInvite = async () => {
    if (!room) return;
    const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      showToast(`已复制房间 ${room.roomCode} 邀请链接`, 'gold');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      showToast(`邀请链接：${inviteUrl}`, 'info');
    }
  };

  const buildSeatsForMode = (
    mode: 'solo' | 'pass',
    count: number,
    prev: PlayerConfig[],
  ): PlayerConfig[] => {
    const next: PlayerConfig[] = [];
    for (let idx = 0; idx < count; idx++) {
      const existing = prev[idx];
      const desiredType: PlayerType =
        mode === 'pass' ? 'human' : idx === 0 ? 'human' : 'ai';

      // Preserve user-customized nickname if seat type matches; otherwise assign crisp default
      const isDefaultAi = existing && AI_NAMES.includes(existing.name);
      const isDefaultHuman =
        existing &&
        (existing.name === '你' || HUMAN_DEFAULT_NAMES.includes(existing.name));

      let name: string;
      if (existing && existing.type === desiredType && existing.name.trim()) {
        name = existing.name;
      } else if (desiredType === 'human') {
        if (existing && !isDefaultAi && !isDefaultHuman && existing.name.trim()) {
          name = existing.name;
        } else {
          name = mode === 'pass' ? HUMAN_DEFAULT_NAMES[idx] : idx === 0 ? '你' : HUMAN_DEFAULT_NAMES[idx];
        }
      } else {
        name = AI_NAMES[(idx - 1 + AI_NAMES.length) % AI_NAMES.length];
      }

      next.push({
        id: existing?.id ?? `p-${idx + 1}`,
        name,
        type: desiredType,
      });
    }
    return next;
  };

  const switchLocalSubMode = (mode: 'solo' | 'pass') => {
    setLocalSubMode(mode);
    if (mode === 'pass') {
      setPassHandoffDraft(true);
    }
    setPlayers((prev) => buildSeatsForMode(mode, prev.length, prev));
  };

  const setCount = (count: number) => {
    setPlayers((prev) => buildSeatsForMode(localSubMode, count, prev));
  };

  const toggleType = (idx: number) => {
    setPlayers((prev) => {
      const updated = prev.map((p, i) => {
        if (i !== idx) return p;
        const nextType: PlayerType = p.type === 'human' ? 'ai' : 'human';
        return {
          ...p,
          type: nextType,
          name:
            nextType === 'human'
              ? HUMAN_DEFAULT_NAMES[idx] ?? `玩家 ${idx + 1}`
              : AI_NAMES[idx % AI_NAMES.length],
        };
      });
      const humans = updated.filter((p) => p.type === 'human').length;
      if (humans >= 2) {
        setLocalSubMode('pass');
      } else {
        setLocalSubMode('solo');
      }
      return updated;
    });
  };

  const handleStartLocalGame = () => {
    const cleaned = players.map((p, idx) => ({
      ...p,
      name:
        p.name.trim() ||
        (p.type === 'human'
          ? HUMAN_DEFAULT_NAMES[idx] ?? `玩家 ${idx + 1}`
          : AI_NAMES[idx % AI_NAMES.length]),
    }));
    startNewGame(cleaned, {
      winningPoints: localWinningPoints,
      passHandoff: passHandoffDraft,
      turnTimeLimitSec: localTurnTimeDraft,
    });
  };

  return (
    <GuildCharter
      title={activeTab === 'online' ? '在线联机商会' : '新对局'}
      onClose={() => setShow(false)}
    >
      {/* Mode switcher: Local vs Online */}
      <div className="grid grid-cols-2 p-1 gap-1 bg-black/35 border border-[#e6d5b2]/[0.14] rounded-[11px] mb-5">
        <button
          type="button"
          onClick={() => setActiveTab('local')}
          className={`py-1.5 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${MODAL_BUTTON_MOTION} ${
            activeTab === 'local'
              ? 'bg-[#e2c57a] text-[#171209] shadow-[inset_0_1px_0_rgba(255,250,235,0.45)]'
              : 'text-[#bdb29c] hover:text-[#f2ead9] hover:bg-white/[0.05]'
          }`}
        >
          <Users size={13.5} strokeWidth={1.8} absoluteStrokeWidth />
          <span>本地对局</span>
        </button>
        <button
          type="button"
          onClick={() => {
            clearOnlineError();
            setActiveTab('online');
          }}
          className={`py-1.5 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${MODAL_BUTTON_MOTION} ${
            activeTab === 'online'
              ? 'bg-[#e2c57a] text-[#171209] shadow-[inset_0_1px_0_rgba(255,250,235,0.45)]'
              : 'text-[#bdb29c] hover:text-[#f2ead9] hover:bg-white/[0.05]'
          }`}
        >
          <Globe size={13.5} strokeWidth={1.8} absoluteStrokeWidth />
          <span>在线联机</span>
          {isInRoom && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#38c182] shrink-0" />
          )}
        </button>
      </div>

      {activeTab === 'local' ? (
        <>
          {/* Local Gameplay Mode: Solo vs AI OR 2-4 Player Pass-and-Play */}
          <div className="grid grid-cols-2 gap-2 mb-4">
            <button
              type="button"
              onClick={() => switchLocalSubMode('solo')}
              className={`px-3 py-2.5 rounded-[10px] border text-left cursor-pointer ${MODAL_BUTTON_MOTION} ${
                localSubMode === 'solo'
                  ? 'bg-[#e2c57a]/16 border-[#d6b873]/60 text-[#faf3e2]'
                  : 'bg-white/[0.04] border-[#e6d5b2]/[0.12] hover:bg-white/[0.08] text-[#cfc5b2]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                <Feather size={13} className="text-[#e2c57a] shrink-0" />
                <span>人机对弈</span>
              </div>
              <div className="text-[10.5px] text-[#a79c88] mt-0.5">
                单人挑战 1 至 3 位 AI 名家
              </div>
            </button>

            <button
              type="button"
              onClick={() => switchLocalSubMode('pass')}
              className={`px-3 py-2.5 rounded-[10px] border text-left cursor-pointer ${MODAL_BUTTON_MOTION} ${
                localSubMode === 'pass'
                  ? 'bg-[#e2c57a]/16 border-[#d6b873]/60 text-[#faf3e2]'
                  : 'bg-white/[0.04] border-[#e6d5b2]/[0.12] hover:bg-white/[0.08] text-[#cfc5b2]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                <ArrowLeftRight size={13} className="text-[#e2c57a] shrink-0" />
                <span>同机多人轮换</span>
              </div>
              <div className="text-[10.5px] text-[#a79c88] mt-0.5">
                2 至 4 位真人共玩一台设备
              </div>
            </button>
          </div>

          {/* Seat count (2 / 3 / 4 players) + Winning Points */}
          <div className="divide-y divide-[#e6d5b2]/[0.09] border-y border-[#e6d5b2]/[0.10]">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[12px] text-[#bdb29c]">
                {localSubMode === 'pass' ? '轮换人数' : '对局席位'}
              </span>
              <div className="flex p-[3px] gap-0.5 bg-black/30 border border-[#e6d5b2]/[0.14] rounded-[10px]">
                {[2, 3, 4].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCount(n)}
                    className={`px-3 py-1 rounded-[7px] text-[12px] font-semibold cursor-pointer ${MODAL_BUTTON_MOTION} ${
                      players.length === n
                        ? 'bg-[#e2c57a] text-[#171209] shadow-[inset_0_1px_0_rgba(255,250,235,0.45)]'
                        : 'bg-transparent text-[#bdb29c] hover:text-[#f2ead9] hover:bg-white/[0.06]'
                    }`}
                  >
                    {n} 人
                  </button>
                ))}
              </div>
            </div>

            <WinningPointsSelector
              value={localWinningPoints}
              onChange={setLocalWinningPoints}
            />

            <TurnTimeSelector
              value={localTurnTimeDraft}
              onChange={setLocalTurnTimeDraft}
              label="思考时间"
            />
          </div>

          {/* Player ledger rows with clearly styled editable nickname inputs */}
          <div className="divide-y divide-[#e6d5b2]/[0.09] mb-4">
            {players.map((p, idx) => {
              const seatLabel = SEAT_LABELS_BY_COUNT[players.length]?.[idx] ?? '';
              return (
                <div key={p.id} className="flex items-center gap-2 py-2.5">
                  <PlayerAvatar playerIndex={idx} name={p.name} size={32} />
                  <span className="text-[10.5px] font-medium tracking-wider px-1.5 py-0.5 rounded-[5px] bg-[#e6d5b2]/[0.08] border border-[#e6d5b2]/[0.14] text-[#cbb789] shrink-0">
                    {seatLabel}
                  </span>
                  <div className="flex-1 min-w-0 h-8 pl-2.5 pr-1 rounded-[7px] bg-black/32 border border-[#e6d5b2]/[0.14] focus-within:border-[#d6b873] flex items-center gap-1 transition-colors">
                    <input
                      type="text"
                      aria-label={`第 ${idx + 1} 位玩家昵称`}
                      placeholder={`输入昵称`}
                      value={p.name}
                      maxLength={14}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPlayers((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, name: val } : item,
                          ),
                        );
                      }}
                      className="flex-1 min-w-0 bg-transparent text-[13px] font-medium text-[#f2ead9] placeholder:text-[#7c7262] outline-none"
                    />
                    <button
                      type="button"
                      aria-label={`为第 ${idx + 1} 位随机生成昵称`}
                      title="随机生成昵称"
                      onClick={() => {
                        setPlayers((prev) => {
                          const nextName = pickRandomNickname(
                            prev.map((item) => item.name),
                          );
                          return prev.map((item, i) =>
                            i === idx ? { ...item, name: nextName } : item,
                          );
                        });
                      }}
                      className={`w-6 h-6 rounded-[5px] inline-flex items-center justify-center text-[#c9b998]/75 hover:text-[#f5dfa0] hover:bg-[#e2c57a]/14 cursor-pointer shrink-0 ${MODAL_BUTTON_MOTION}`}
                    >
                      <Dices
                        size={13.5}
                        strokeWidth={1.75}
                        absoluteStrokeWidth
                      />
                    </button>
                  </div>
                  <button
                    type="button"
                    title="点击切换真人玩家或 AI 名家"
                    onClick={() => toggleType(idx)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-[#e6d5b2]/[0.14] hover:bg-white/[0.10] hover:border-[#d6b873]/45 text-[11px] font-medium text-[#e8dfd0] cursor-pointer shrink-0 ${MODAL_BUTTON_MOTION}`}
                  >
                    {p.type === 'human' ? (
                      <>
                        <User
                          size={12}
                          strokeWidth={1.7}
                          absoluteStrokeWidth
                          className="text-[#e2c57a]"
                        />
                        <span>玩家</span>
                      </>
                    ) : (
                      <>
                        <Feather
                          size={12}
                          strokeWidth={1.7}
                          absoluteStrokeWidth
                          className="text-[#c8a45d]"
                        />
                        <span>AI 名家</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Local pass-and-play handoff toggle (shown when 2-4 humans play on one device) */}
          {players.filter((p) => p.type === 'human').length >= 2 && (
            <button
              type="button"
              role="switch"
              aria-checked={passHandoffDraft}
              onClick={() => setPassHandoffDraft((v) => !v)}
              className="w-full mb-4 px-3 py-2.5 rounded-[10px] bg-black/28 border border-[#d6b873]/28 hover:border-[#d6b873]/50 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#f2ead9]">
                  <ArrowLeftRight
                    size={13}
                    strokeWidth={1.8}
                    absoluteStrokeWidth
                    className="text-[#e2c57a] shrink-0"
                  />
                  <span>同机轮换交接确认</span>
                </div>
                <p className="text-[11px] text-[#a99e8a] mt-0.5 leading-snug">
                  轮到下一位真人玩家时弹出交接遮罩，防止误操作与看到对方预留卡
                </p>
              </div>
              <span
                className={`inline-flex items-center w-9 h-5 p-0.5 rounded-full shrink-0 transition-colors duration-150 ${
                  passHandoffDraft
                    ? 'bg-[#e2c57a] shadow-[inset_0_0_0_1px_rgba(255,248,224,0.45)]'
                    : 'bg-white/[0.12] shadow-[inset_0_0_0_1px_rgba(230,213,178,0.22)]'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.5)] transition-[transform,background-color] duration-150 ${
                    passHandoffDraft
                      ? 'translate-x-4 bg-[#171209]'
                      : 'translate-x-0 bg-[#d8ceb8]'
                  }`}
                />
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handleStartLocalGame}
            style={{
              boxShadow:
                'inset 0 1px 0 rgba(255, 250, 232, 0.5), 0 6px 18px rgba(0, 0, 0, 0.45)',
            }}
            className={`w-full py-2.5 rounded-[10px] bg-[#e2c57a] hover:bg-[#ecd496] border border-[#f2e2b6]/65 text-[#171209] text-[13px] font-bold tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer ${MODAL_BUTTON_MOTION}`}
          >
            <Gem size={14} strokeWidth={1.8} absoluteStrokeWidth />
            <span>开局发牌</span>
          </button>
        </>
      ) : !isInRoom ? (
        /* Online Entry: Create or Join Room */
        <div className="space-y-4">
          {userProfile ? (
            <div className="px-3.5 py-2.5 rounded-[10px] bg-black/28 border border-[#e6d5b2]/[0.14] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10.5px] text-[#9e937f]">当前唯一 ID</div>
                <div className="font-display text-[14px] font-bold text-[#fae8b8] truncate">
                  {userProfile.username}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShow(false);
                  setShowOnlineUsersPanel(true);
                }}
                className={`h-7 px-2.5 rounded-[7px] bg-white/[0.06] hover:bg-[#e2c57a]/16 border border-[#e6d5b2]/[0.16] hover:border-[#d6b873]/55 text-[11px] font-medium text-[#e6d5b2] inline-flex items-center gap-1 cursor-pointer shrink-0 ${MODAL_BUTTON_MOTION}`}
              >
                <Edit3 size={11} strokeWidth={1.85} absoluteStrokeWidth />
                <span>改名 / 在线玩家</span>
              </button>
            </div>
          ) : (
            <div>
              <label
                htmlFor="online-nickname"
                className="block text-[11.5px] text-[#bdb29c] mb-1.5"
              >
                你的昵称
              </label>
              <div className="w-full h-10 pl-3 pr-1.5 rounded-[9px] bg-black/35 border border-[#e6d5b2]/[0.16] focus-within:border-[#d6b873] flex items-center gap-2 transition-colors">
                <input
                  id="online-nickname"
                  type="text"
                  value={nickname}
                  maxLength={14}
                  placeholder="输入昵称"
                  onChange={(e) => setNickname(e.target.value)}
                  className="flex-1 min-w-0 bg-transparent text-[13.5px] text-[#f4ede0] placeholder:text-[#7c7364] outline-none"
                />
                <button
                  type="button"
                  aria-label="随机生成联机昵称"
                  title="随机生成昵称"
                  onClick={() => setNickname((curr) => pickRandomNickname([curr]))}
                  className={`h-7 px-2 rounded-[6.5px] inline-flex items-center gap-1 bg-white/[0.05] hover:bg-[#e2c57a]/16 border border-[#e6d5b2]/[0.12] hover:border-[#d6b873]/48 text-[11px] font-medium text-[#d8caa8] hover:text-[#f7e4ac] cursor-pointer shrink-0 ${MODAL_BUTTON_MOTION}`}
                >
                  <Dices size={13.5} strokeWidth={1.75} absoluteStrokeWidth />
                  <span>随机</span>
                </button>
              </div>
            </div>
          )}

          <div className="rounded-[10px] px-3 bg-black/22 border border-[#e6d5b2]/[0.10] divide-y divide-[#e6d5b2]/[0.09]">
            <WinningPointsSelector
              value={onlineWinningPoints}
              onChange={setOnlineWinningPoints}
              label="房主胜分"
            />
            <TurnTimeSelector
              value={onlineTurnTimeLimitSec}
              onChange={setOnlineTurnTimeLimitSec}
              label="思考时间"
            />
          </div>

          <button
            type="button"
            disabled={isConnecting}
            onClick={() =>
              createOnlineRoom(
                nickname,
                onlineWinningPoints,
                onlineTurnTimeLimitSec,
              )
            }
            style={{
              boxShadow:
                'inset 0 1px 0 rgba(255, 250, 232, 0.5), 0 6px 18px rgba(0, 0, 0, 0.45)',
            }}
            className={`w-full py-2.5 rounded-[10px] bg-[#e2c57a] hover:bg-[#ecd496] disabled:opacity-60 border border-[#f2e2b6]/65 text-[#171209] text-[13px] font-bold tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer ${MODAL_BUTTON_MOTION}`}
          >
            <Globe size={14.5} strokeWidth={1.9} absoluteStrokeWidth />
            <span>{isConnecting ? '正在连接房间...' : '创建联机房间'}</span>
          </button>

          <div className="relative flex items-center justify-center py-0.5">
            <span className="h-px w-full bg-[#e6d5b2]/[0.12]" />
            <span className="absolute px-2.5 bg-[#19140f] text-[11px] text-[#8f8574]">
              或输入房间号加入
            </span>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              aria-label="房间号"
              value={joinCode}
              maxLength={6}
              placeholder="输入 4 位房间号"
              onChange={(e) =>
                setJoinCode(normalizeRoomCode(e.target.value))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' && joinCode.length >= 4 && !isConnecting) {
                  joinOnlineRoom(joinCode, nickname);
                }
              }}
              className="flex-1 h-10 px-3 rounded-[9px] bg-black/35 border border-[#e6d5b2]/[0.16] focus:border-[#d6b873] font-display text-[14px] font-bold tracking-[0.22em] uppercase text-[#f4ede0] placeholder:tracking-normal placeholder:font-sans placeholder:font-normal placeholder:text-[#7c7364] outline-none"
            />
            <button
              type="button"
              disabled={isConnecting || joinCode.length < 4}
              onClick={() => joinOnlineRoom(joinCode, nickname)}
              className={`px-4 h-10 rounded-[9px] bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 border border-[#d6b873]/40 text-[12.5px] font-semibold text-[#f3e8d0] cursor-pointer disabled:cursor-not-allowed shrink-0 ${MODAL_BUTTON_MOTION}`}
            >
              加入房间
            </button>
          </div>

          {onlineError && (
            <div className="rounded-[9px] px-3 py-2 bg-[#8f1d32]/22 border border-[#d47482]/45 text-[12px] text-[#f3c2c9]">
              {onlineError}
            </div>
          )}
        </div>
      ) : (
        /* Active Online Room Lobby / Match Controls */
        <div className="space-y-4">
          <div className="rounded-[11px] px-3.5 py-3 bg-black/35 border border-[#d6b873]/30 flex items-center justify-between gap-3">
            <div>
              <div className="text-[10.5px] text-[#a99e8a] tracking-wider">
                房间号
              </div>
              <div className="font-display text-[24px] font-bold tracking-[0.22em] text-[#f2db99] leading-tight tabular-nums">
                {room.roomCode}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyInvite}
              className={`h-9 px-3 rounded-[9px] bg-white/[0.06] hover:bg-white/[0.12] border border-[#d6b873]/38 text-[12px] font-medium text-[#f2ead9] inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${MODAL_BUTTON_MOTION}`}
            >
              {copiedLink ? (
                <>
                  <Check size={13.5} className="text-[#6be0a6]" />
                  <span>已复制链接</span>
                </>
              ) : (
                <>
                  <Copy size={13.5} className="text-[#e2c57a]" />
                  <span>复制邀请链接</span>
                </>
              )}
            </button>
          </div>

          {/* Host-configurable Victory Target Score & Thinking Timer (synced live to all room players) */}
          <div className="rounded-[10px] px-3 bg-black/25 border border-[#e6d5b2]/[0.12] divide-y divide-[#e6d5b2]/[0.09]">
            <WinningPointsSelector
              value={room.winningPoints}
              onChange={
                isHost && room.status === 'lobby'
                  ? (next) => updateOnlineRoomSettings({ winningPoints: next })
                  : undefined
              }
              disabled={!isHost || room.status !== 'lobby'}
              label="胜利目标"
              hint={
                room.status === 'lobby'
                  ? isHost
                    ? '房主可调'
                    : '房主设定'
                  : '本局规则'
              }
            />
            <TurnTimeSelector
              value={room.turnTimeLimitSec}
              onChange={
                isHost && room.status === 'lobby'
                  ? (next) =>
                      updateOnlineRoomSettings({ turnTimeLimitSec: next })
                  : undefined
              }
              disabled={!isHost || room.status !== 'lobby'}
              label="思考时间"
              hint={
                room.status === 'lobby'
                  ? isHost
                    ? '房主可调'
                    : '房主设定'
                  : '本局规则'
              }
            />
          </div>

          {/* Seat roster with live per-player RTT latency */}
          <div>
            <div className="flex items-center justify-between text-[11.5px] text-[#bdb29c] mb-2">
              <span>
                房间席位（{room.seats.length}/{MAX_ROOM_PLAYERS}）
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => (voiceJoined ? leaveVoice() : void joinVoice())}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium cursor-pointer transition-colors ${
                    voiceJoined
                      ? 'bg-[#1a3326] border-[#52d195]/48 text-[#9ce8c4] hover:bg-[#234533]'
                      : 'bg-white/[0.04] border-[#e6d5b2]/[0.16] text-[#d6cbb7] hover:text-[#f8f0dc] hover:border-[#d6b873]/45'
                  }`}
                >
                  {voiceJoined ? (
                    <>
                      <Mic size={10.5} strokeWidth={1.9} absoluteStrokeWidth />
                      <span>语音已开</span>
                    </>
                  ) : (
                    <>
                      <MicOff size={10.5} strokeWidth={1.8} absoluteStrokeWidth />
                      <span>开启语音</span>
                    </>
                  )}
                </button>
                <span className="text-[#9de4be]">
                  {room.status === 'playing' ? '对局进行中' : '等待房主开局'}
                </span>
              </div>
            </div>

            <div className="divide-y divide-[#e6d5b2]/[0.09] rounded-[10px] border border-[#e6d5b2]/[0.10] bg-black/20 px-3">
              {room.seats.map((seat) => {
                const isSelf = seat.seatIndex === localSeatIndex;
                const liveLatency =
                  seat.type === 'human'
                    ? (roomLatencies[seat.playerId] ?? seat.latencyMs)
                    : null;
                const vState = voicePeerStates[seat.playerId] ?? {
                  joined: seat.voiceJoined,
                  muted: seat.voiceMuted,
                };
                return (
                  <div
                    key={seat.playerId}
                    className="flex items-center gap-2.5 py-2.5"
                  >
                    <PlayerAvatar
                      playerIndex={seat.seatIndex}
                      name={seat.name}
                      active={isSelf}
                      size={30}
                    />
                    <div className="flex-1 min-w-0 flex items-center gap-1.5">
                      {room.status === 'playing' && (
                        <span
                          className={`px-1.5 py-0.5 rounded-[4px] border text-[10px] font-bold tabular-nums shrink-0 ${
                            seat.seatIndex === 0
                              ? 'bg-[#e2c57a]/22 border-[#ecc974]/55 text-[#fce9b5]'
                              : 'bg-white/[0.04] border-[#e6d5b2]/[0.14] text-[#bdb29c]'
                          }`}
                        >
                          {seat.seatIndex === 0 ? '先手' : `${seat.seatIndex + 1}号`}
                        </span>
                      )}
                      {isSelf && room.status === 'lobby' ? (
                        <div className="flex-1 min-w-0 max-w-[162px] h-7 pl-2 pr-0.5 rounded-[6px] bg-black/35 border border-[#e6d5b2]/[0.18] focus-within:border-[#d6b873] flex items-center gap-1">
                          <input
                            type="text"
                            aria-label="修改我的联机昵称"
                            value={lobbySelfName}
                            maxLength={14}
                            onChange={(e) => setLobbySelfName(e.target.value)}
                            onBlur={() => {
                              const trimmed = lobbySelfName.trim();
                              if (trimmed && trimmed !== seat.name) {
                                renameOnlineSeat(trimmed);
                              } else {
                                setLobbySelfName(seat.name);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                (e.target as HTMLInputElement).blur();
                              }
                            }}
                            className="flex-1 min-w-0 bg-transparent text-[12.5px] font-medium text-[#f2ead9] outline-none"
                          />
                          <button
                            type="button"
                            aria-label="随机更换联机大厅昵称"
                            title="随机生成昵称"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              const nextName = pickRandomNickname([
                                lobbySelfName,
                                ...room.seats.map((s) => s.name),
                              ]);
                              setLobbySelfName(nextName);
                              setNickname(nextName);
                              renameOnlineSeat(nextName);
                            }}
                            className={`w-6 h-6 rounded-[4.5px] inline-flex items-center justify-center text-[#c9b998]/80 hover:text-[#f5dfa0] hover:bg-[#e2c57a]/16 cursor-pointer shrink-0 ${MODAL_BUTTON_MOTION}`}
                          >
                            <Dices
                              size={12.5}
                              strokeWidth={1.8}
                              absoluteStrokeWidth
                            />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[13px] font-medium text-[#f2ead9] truncate">
                          {seat.name}
                        </span>
                      )}
                      {seat.isHost && (
                        <span className="px-1.5 py-0.5 rounded-[4px] bg-[#e2c57a]/18 border border-[#e2c57a]/40 text-[10px] font-semibold text-[#f0d894] shrink-0">
                          房主
                        </span>
                      )}
                      {isSelf && (
                        <span className="px-1.5 py-0.5 rounded-[4px] bg-white/[0.08] text-[10px] text-[#ddd3c0] shrink-0">
                          你
                        </span>
                      )}
                      {seat.type === 'human' && vState.joined && (
                        <span
                          title={vState.muted ? '语音中（已闭麦）' : '语音已开启'}
                          className={`inline-flex items-center shrink-0 ${
                            vState.muted ? 'text-[#d6b873]' : 'text-[#6be0a6]'
                          }`}
                        >
                          {vState.muted ? (
                            <MicOff size={11} strokeWidth={1.9} absoluteStrokeWidth />
                          ) : (
                            <Mic size={11} strokeWidth={1.9} absoluteStrokeWidth />
                          )}
                        </span>
                      )}
                    </div>

                    {seat.type === 'ai' ? (
                      <span className="text-[11px] font-medium text-[#c8a45d] shrink-0">
                        AI 商匠
                      </span>
                    ) : seat.connected ? (
                      <span
                        title={`实时网络延迟 ${formatLatencyMs(liveLatency)}`}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-[11px] font-semibold tabular-nums shrink-0 ${getLatencyToneClass(liveLatency)}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${getLatencyDotClass(liveLatency)}`}
                        />
                        <Wifi size={10.5} strokeWidth={1.85} absoluteStrokeWidth />
                        <span>{formatLatencyMs(liveLatency)}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#ea8e9a] shrink-0">
                        <WifiOff size={11} strokeWidth={1.85} absoluteStrokeWidth />
                        <span>离线</span>
                      </span>
                    )}

                    {isHost &&
                      room.status === 'lobby' &&
                      !seat.isHost && (
                        <button
                          type="button"
                          aria-label={`移除 ${seat.name}`}
                          onClick={() => removeOnlineSeat(seat.seatIndex)}
                          className="w-6 h-6 rounded-full inline-flex items-center justify-center text-[#bdb29c]/70 hover:text-[#f5c0c8] hover:bg-white/[0.08] cursor-pointer"
                        >
                          <X size={12.5} />
                        </button>
                      )}
                  </div>
                );
              })}
            </div>
            {room.status === 'lobby' && (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#bdb29c]/80">
                <Dices
                  size={11.5}
                  strokeWidth={1.8}
                  absoluteStrokeWidth
                  className="text-[#d6b873] shrink-0"
                />
                <span>开局时将自动随机打乱所有玩家席位与先后手顺序</span>
              </p>
            )}

            {/* Quick 1-click invite bar for currently online idle players */}
            {room.status === 'lobby' &&
              room.seats.length < MAX_ROOM_PLAYERS && (() => {
                const seatedUserIds = new Set(
                  room.seats
                    .map((s) => s.userId)
                    .filter((id): id is string => Boolean(id)),
                );
                const invitable = onlineUsers.filter(
                  (u) =>
                    u.userId !== userProfile?.userId &&
                    !seatedUserIds.has(u.userId) &&
                    u.status !== 'playing',
                );
                if (invitable.length === 0) return null;
                const nowMs = Date.now();
                return (
                  <div className="mt-3 rounded-[10px] px-3 py-2.5 bg-[#15231c]/72 border border-[#5ec294]/30">
                    <div className="text-[11px] font-semibold text-[#9be7c2] mb-2 flex items-center gap-1.5">
                      <Users size={11.5} strokeWidth={1.9} />
                      <span>邀请在线玩家加入（{invitable.length} 人可邀）</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {invitable.map((u) => {
                        const cdUntil = sentInviteCooldowns[u.userId] ?? 0;
                        const onCooldown = cdUntil > nowMs;
                        return (
                          <button
                            key={u.userId}
                            type="button"
                            disabled={onCooldown}
                            onClick={() => inviteOnlineUser(u.userId)}
                            className={`h-7 px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${MODAL_BUTTON_MOTION} ${
                              onCooldown
                                ? 'bg-[#e2c57a]/12 border-[#d6b873]/38 text-[#edd593]'
                                : 'bg-black/32 hover:bg-[#e2c57a]/20 border-[#e6d5b2]/[0.18] hover:border-[#e2c57a]/65 text-[#f2ead9]'
                            }`}
                          >
                            <span className="max-w-[96px] truncate">
                              {u.username}
                            </span>
                            {onCooldown ? (
                              <span className="text-[10px] text-[#e2c57a]">
                                已邀
                              </span>
                            ) : (
                              <Send size={10} className="text-[#e2c57a]" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
          </div>

          {onlineError && (
            <div className="rounded-[9px] px-3 py-2 bg-[#8f1d32]/22 border border-[#d47482]/45 text-[12px] text-[#f3c2c9]">
              {onlineError}
            </div>
          )}

          {/* Lobby / Playing controls */}
          {room.status === 'lobby' ? (
            <div className="space-y-2.5 pt-1">
              {isHost ? (
                <>
                  {room.seats.length < MAX_ROOM_PLAYERS && (
                    <button
                      type="button"
                      onClick={addOnlineAiSeat}
                      className={`w-full py-2 rounded-[9px] bg-white/[0.05] hover:bg-white/[0.10] border border-[#e6d5b2]/[0.16] text-[12px] font-medium text-[#e8dfd0] inline-flex items-center justify-center gap-1.5 cursor-pointer ${MODAL_BUTTON_MOTION}`}
                    >
                      <Plus size={13.5} />
                      <span>添加一位 AI 商匠补位</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={room.seats.length < MIN_ROOM_PLAYERS}
                    onClick={startOnlineGame}
                    style={{
                      boxShadow:
                        'inset 0 1px 0 rgba(255, 250, 232, 0.5), 0 6px 18px rgba(0, 0, 0, 0.45)',
                    }}
                    className={`w-full py-2.5 rounded-[10px] bg-[#e2c57a] hover:bg-[#ecd496] disabled:opacity-45 border border-[#f2e2b6]/65 text-[#171209] text-[13px] font-bold tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed ${MODAL_BUTTON_MOTION}`}
                  >
                    <Gem size={14} strokeWidth={1.8} absoluteStrokeWidth />
                    <span>
                      {room.seats.length < MIN_ROOM_PLAYERS
                        ? '至少需要 2 位玩家才能开局'
                        : '开始联机对局'}
                    </span>
                  </button>
                </>
              ) : (
                <div className="rounded-[9px] py-2.5 px-3 bg-white/[0.04] border border-[#e6d5b2]/[0.12] text-center text-[12.5px] text-[#d6cbb7]">
                  已就座，等待房主点击开始对局
                </div>
              )}

              <button
                type="button"
                onClick={leaveOnlineRoom}
                className={`w-full py-2 rounded-[9px] bg-transparent hover:bg-[#8f1d32]/20 border border-[#e6d5b2]/[0.12] hover:border-[#d47482]/40 text-[12px] text-[#bdb29c] hover:text-[#f2c4ca] inline-flex items-center justify-center gap-1.5 cursor-pointer ${MODAL_BUTTON_MOTION}`}
              >
                <LogOut size={13} />
                <span>退出房间</span>
              </button>
            </div>
          ) : (
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShow(false)}
                className={`flex-1 py-2.5 rounded-[10px] bg-[#e2c57a] hover:bg-[#ecd496] text-[#171209] text-[13px] font-bold cursor-pointer ${MODAL_BUTTON_MOTION}`}
              >
                返回牌桌
              </button>
              {isHost && (
                <button
                  type="button"
                  onClick={rematchOnlineGame}
                  className={`px-3.5 py-2.5 rounded-[10px] bg-white/[0.06] hover:bg-white/[0.12] border border-[#e6d5b2]/[0.16] text-[12.5px] font-medium text-[#efe7d6] cursor-pointer ${MODAL_BUTTON_MOTION}`}
                >
                  重新发牌
                </button>
              )}
              <button
                type="button"
                onClick={leaveOnlineRoom}
                className={`px-3.5 py-2.5 rounded-[10px] bg-[#8f1d32]/20 hover:bg-[#8f1d32]/35 border border-[#d47482]/40 text-[12.5px] font-medium text-[#f4c6cd] cursor-pointer ${MODAL_BUTTON_MOTION}`}
              >
                退出
              </button>
            </div>
          )}
        </div>
      )}
    </GuildCharter>
  );
}

export function LocalHandoffModal() {
  const pendingIdx = useGameStore((s) => s.pendingHandoffPlayerIndex);
  const game = useGameStore((s) => s.game);
  const confirmLocalHandoff = useGameStore((s) => s.confirmLocalHandoff);
  const setLocalPassHandoffEnabled = useGameStore(
    (s) => s.setLocalPassHandoffEnabled,
  );

  useEffect(() => {
    if (pendingIdx === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        confirmLocalHandoff();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingIdx, confirmLocalHandoff]);

  if (pendingIdx === null || game.phase === 'GAME_OVER') return null;

  const nextPlayer = game.players[pendingIdx];
  if (!nextPlayer) return null;

  const points = getPlayerPoints(nextPlayer);
  const tokens = getTotalTokens(nextPlayer.tokens);
  const seatLabel =
    SEAT_LABELS_BY_COUNT[game.players.length]?.[pendingIdx] ?? `第 ${pendingIdx + 1} 席`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0907]/88 backdrop-blur-[10px] p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`轮换至 ${nextPlayer.name}`}
        className="relative w-full max-w-[420px] guild-charter rounded-[16px] p-6 sm:p-7 text-[#f2ead9] text-center"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-3 left-3 w-3.5 h-3.5 border-t border-l border-[#d6b873]/55 rounded-tl-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-3 right-3 w-3.5 h-3.5 border-t border-r border-[#d6b873]/55 rounded-tr-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 left-3 w-3.5 h-3.5 border-b border-l border-[#d6b873]/55 rounded-bl-[2px]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 right-3 w-3.5 h-3.5 border-b border-r border-[#d6b873]/55 rounded-br-[2px]"
        />

        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#e2c57a]/12 border border-[#d6b873]/38 text-[11px] font-medium tracking-[0.14em] text-[#e8cf8e]">
          <ArrowLeftRight size={11.5} strokeWidth={1.85} absoluteStrokeWidth />
          <span>同机轮换交接</span>
        </div>

        <p className="mt-4 text-[12.5px] text-[#bdb29c]">
          第 {game.round} 轮，请将设备交接给下一位玩家
        </p>

        <div className="mt-4 flex flex-col items-center">
          <PlayerAvatar
            playerIndex={pendingIdx}
            name={nextPlayer.name}
            active
            size={64}
          />
          <div className="mt-3 flex items-center gap-2">
            <span className="font-display text-[22px] font-bold tracking-wide text-[#f8f0dc]">
              {nextPlayer.name}
            </span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#e6d5b2]/[0.09] border border-[#e6d5b2]/[0.18] text-[11px] font-medium text-[#d4bc84]">
              {seatLabel}
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-[10px] bg-black/30 border border-[#e6d5b2]/[0.10] p-2.5 tabular-nums">
          <div>
            <div className="text-[10.5px] text-[#9b907d]">声望</div>
            <div className="font-display text-[15px] font-bold text-[#f2db99] mt-0.5">
              {points}/{game.winningPoints}
            </div>
          </div>
          <div className="border-x border-[#e6d5b2]/[0.10]">
            <div className="text-[10.5px] text-[#9b907d]">筹码</div>
            <div className="font-display text-[15px] font-bold text-[#f2ead9] mt-0.5">
              {tokens}/{MAX_TOKENS}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-[#9b907d]">预留卡</div>
            <div className="font-display text-[15px] font-bold text-[#f2ead9] mt-0.5">
              {nextPlayer.reserved.length}/{MAX_RESERVED_CARDS}
            </div>
          </div>
        </div>

        <button
          type="button"
          autoFocus
          onClick={confirmLocalHandoff}
          style={{
            boxShadow:
              'inset 0 1px 0 rgba(255, 250, 232, 0.55), 0 8px 22px rgba(0, 0, 0, 0.52)',
          }}
          className={`mt-5 w-full py-3 rounded-[11px] bg-[#e2c57a] hover:bg-[#ecd496] border border-[#f2e2b6]/70 text-[#171209] text-[14px] font-bold tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer ${MODAL_BUTTON_MOTION}`}
        >
          <Gem size={15} strokeWidth={1.85} absoluteStrokeWidth />
          <span>我已就座，开始回合</span>
        </button>

        <button
          type="button"
          onClick={() => setLocalPassHandoffEnabled(false)}
          className="mt-3 text-[11.5px] text-[#9c917d] hover:text-[#e6dac4] underline-offset-4 hover:underline cursor-pointer transition-colors"
        >
          本局关闭交接遮罩（直接切换）
        </button>
      </div>
    </div>
  );
}

export function RulesModal() {
  const show = useGameStore((s) => s.showRulesModal);
  const setShow = useGameStore((s) => s.setShowRulesModal);
  const winningPoints = useGameStore((s) => s.game.winningPoints);
  if (!show) return null;

  return (
    <GuildCharter
      title="宝石商行规则"
      onClose={() => setShow(false)}
      maxWidth="max-w-[540px]"
    >
      <div className="max-h-[68vh] overflow-y-auto overscroll-contain pr-1.5 space-y-5 text-[13px] leading-relaxed text-[#bdb29c]">
        <section>
          <h3 className="font-display text-[14px] font-bold text-[#e2c57a] mb-2">
            每回合执行四项行动之一
          </h3>
          <ul className="space-y-1.5">
            <li>
              <strong className="text-[#f2ead9]">拿取 3 枚异色宝石</strong>：依次点选右侧筹码堆并确认。
            </li>
            <li>
              <strong className="text-[#f2ead9]">拿取 2 枚同色宝石</strong>：当该颜色银行余量不少于 4 枚时，连点两下即可双拿。
            </li>
            <li>
              <strong className="text-[#f2ead9]">预留 1 张发展卡</strong>：点击桌面明牌或牌库盲抽（上限 3 张），并获赠 1 枚万能黄金。桌面明牌预留为公开信息，牌库盲抽仅本人可见（对手仅知晓阶数）。
            </li>
            <li>
              <strong className="text-[#f2ead9]">购买 1 张发展卡</strong>：桌面泛起翠玉外圈光晕表示可直接购买，泛起流金辉光表示需消耗万能黄金抵扣；已购卡牌提供永久宝石折扣。
            </li>
          </ul>
        </section>

        <div className="h-px bg-[#e6d5b2]/[0.12]" />

        <section>
          <h3 className="font-display text-[14px] font-bold text-[#e2c57a] mb-2">
            贵族与终局判定
          </h3>
          <ul className="space-y-1.5">
            <li>
              <strong className="text-[#f2ead9]">筹码上限 10 枚</strong>：拿取后若超出 10 枚，需归还多余筹码。
            </li>
            <li>
              <strong className="text-[#f2ead9]">贵族拜访（+3 声望）</strong>：当你的永久卡牌红利满足顶部贵族条件时自动来访（单回合限 1 位）。
            </li>
            <li>
              <strong className="text-[#f2ead9]">{winningPoints} 声望终局</strong>：任意玩家达到 {winningPoints} 声望触发终局轮（建房或开局时可自定义 5 至 30 分），补齐全员行动次数后声望高者胜；同分时所购发展卡更少者胜。
            </li>
          </ul>
        </section>

        <div className="h-px bg-[#e6d5b2]/[0.12]" />

        <p className="text-[12px] text-[#8d8372]">
          操作提示：拖拽桌面可微调观察视角，滚轮缩放，右上角可切换视角、光影与沙龙乐曲。
        </p>
      </div>
    </GuildCharter>
  );
}

export function VictoryModal() {
  return <VictoryCoronationModal />;
}

export function ToastBanner() {
  const toast = useGameStore((s) => s.toast);
  const { isMobilePortrait, isMobileLandscape } = useDeviceLayout();
  if (!toast) return null;

  const toneStyle =
    toast.tone === 'error'
      ? 'border-[#d47482]/48 text-[#f2c4ca]'
      : toast.tone === 'gold'
        ? 'border-[#d9be78]/52 text-[#f0dca8]'
        : 'border-[#e6d5b2]/18 text-[#f2ead9]';

  const topClass = isMobilePortrait
    ? 'top-[108px]'
    : isMobileLandscape
      ? 'top-[48px]'
      : 'top-[74px]';

  return (
    <div
      className={`fixed ${topClass} left-1/2 -translate-x-1/2 z-40 pointer-events-none max-w-[92vw]`}
    >
      <div
        className={`hud-glass-elevated px-4 py-2 rounded-full text-[12px] font-medium tracking-wide whitespace-nowrap truncate ${toneStyle}`}
      >
        {toast.text}
      </div>
    </div>
  );
}

export function PortraitOrientationHint() {
  // Mobile portrait now has a dedicated, full-width playable layout; no intrusive overlay needed.
  return null;
}
