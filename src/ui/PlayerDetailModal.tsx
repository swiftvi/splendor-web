import { useEffect } from 'react';
import {
  Bookmark,
  Crown,
  Feather,
  Globe,
  Lock,
  Mic,
  MicOff,
  User,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CardTier,
  GEM_COLORS,
  GEM_META,
  GemColor,
  MAX_RESERVED_CARDS,
  MAX_TOKENS,
  TokenColor,
  getPlayerBonuses,
  getPlayerPoints,
  getTotalTokens,
  isReservedCardBlind,
} from '../game-core';
import { getNobleArtUrl } from '../scene/textures/artCatalog';
import { selectPrimaryPlayerIndex, useGameStore } from '../store/useGameStore';
import {
  GemCutIcon,
  TABLETOP_CARD_ENAMEL,
  TabletopCardPlaque,
} from './GemBadge';
import { formatLatencyMs, getLatencyToneClass } from './latencyFormat';
import { PlayerAvatar } from './PlayerAvatar';

const SEAT_LABELS_BY_COUNT: Record<number, readonly string[]> = {
  2: ['下席', '上席'],
  3: ['下席', '左席', '右席'],
  4: ['下席', '左席', '上席', '右席'],
};

const BLIND_TIER_BACK: Record<CardTier, string> = {
  1: 'linear-gradient(160deg, #16543c 0%, #0a261b 100%)',
  2: 'linear-gradient(160deg, #7c5321 0%, #36210a 100%)',
  3: 'linear-gradient(160deg, #223c73 0%, #0e1a36 100%)',
};

const BUTTON_MOTION =
  'transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.96] [-webkit-tap-highlight-color:transparent]';

/** Matching Venetian sculpted porcelain & gold bullion chip palette (1:1 with PlayerDock & 3D TokenBank) */
const DETAIL_CHIP_STYLE: Record<
  TokenColor,
  {
    rimPattern: string;
    coreBg: string;
    innerBorder: string;
    text: string;
    textShadow: string;
  }
> = {
  white: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #ece6d9 0deg 22deg, #67768a 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #f1f3f6 0%, #dde4ec 56%, #9aa7b8 100%)',
    innerBorder: 'rgba(85, 100, 120, 0.52)',
    text: '#18202c',
    textShadow: '0 1px 0 rgba(255, 255, 255, 0.55)',
  },
  blue: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #e6decb 0deg 22deg, #16346d 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #3c69b8 0%, #234c96 54%, #142f63 100%)',
    innerBorder: 'rgba(140, 180, 235, 0.42)',
    text: '#f6f2e8',
    textShadow: '0 1px 2px rgba(4, 12, 32, 0.9)',
  },
  green: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #e6decb 0deg 22deg, #0c4730 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #22825c 0%, #146b49 54%, #0a3f2b 100%)',
    innerBorder: 'rgba(126, 201, 166, 0.42)',
    text: '#f6f2e8',
    textShadow: '0 1px 2px rgba(3, 20, 12, 0.9)',
  },
  red: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #e6decb 0deg 22deg, #5c111f 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #ab2c42 0%, #8f1d32 54%, #520e1b 100%)',
    innerBorder: 'rgba(224, 154, 166, 0.42)',
    text: '#f6f2e8',
    textShadow: '0 1px 2px rgba(34, 4, 10, 0.9)',
  },
  black: {
    rimPattern:
      'repeating-conic-gradient(from 15deg, #ded6c8 0deg 22deg, #1d1825 22deg 60deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #4d455c 0%, #362f42 54%, #1a1622 100%)',
    innerBorder: 'rgba(180, 170, 196, 0.36)',
    text: '#f4eee2',
    textShadow: '0 1px 2px rgba(0, 0, 0, 0.95)',
  },
  gold: {
    rimPattern:
      'repeating-conic-gradient(from 0deg, #ebd192 0deg 16deg, #7d5a1a 16deg 36deg)',
    coreBg:
      'radial-gradient(circle at 34% 28%, #e2be6c 0%, #c99c42 54%, #7d5a1a 100%)',
    innerBorder: 'rgba(235, 209, 146, 0.58)',
    text: '#1c1406',
    textShadow: '0 1px 0 rgba(255, 240, 200, 0.42)',
  },
};

function SculptedVenetianChip({
  color,
  count,
  sizeClass,
  textClass = 'text-[11px]',
  title,
}: {
  color: TokenColor;
  count: number;
  sizeClass: string;
  textClass?: string;
  title?: string;
}) {
  const chip = DETAIL_CHIP_STYLE[color];
  return (
    <span
      title={title}
      style={{
        background: chip.rimPattern,
        boxShadow:
          '0 1.5px 0 rgba(0, 0, 0, 0.82), 0 3px 6px rgba(0, 0, 0, 0.62), inset 0 0.5px 0.5px rgba(255, 250, 238, 0.34)',
      }}
      className={`${sizeClass} rounded-full p-[2px] inline-flex items-center justify-center shrink-0`}
    >
      <span
        style={{
          background: chip.coreBg,
          borderColor: chip.innerBorder,
          color: chip.text,
          textShadow: chip.textShadow,
        }}
        className={`w-full h-full rounded-full border inline-flex items-center justify-center font-extrabold leading-none tabular-nums ${textClass}`}
      >
        {count}
      </span>
    </span>
  );
}

/** Sculpted vertical Renaissance brass pillar divider matching PlayerDock */
function BrassLedgerDivider() {
  return (
    <div
      aria-hidden="true"
      className="relative flex flex-col items-center justify-center h-8 w-[5px] shrink-0"
    >
      <span className="w-px h-full bg-gradient-to-b from-transparent via-[#c8a45d]/42 to-transparent" />
      <span className="absolute w-[4px] h-[4px] rotate-45 bg-[#d6b365]/75 border border-[#14100a]" />
    </div>
  );
}

/**
 * Physical tabletop Splendor pair inside PlayerDetailModal (exact sibling of PlayerDock's
 * GemPieceCluster): tactile enameled permanent gem card tile + anchored ceramic poker chip.
 */
function DetailGemPieceStation({
  color,
  bonus,
  tokens,
}: {
  color: GemColor;
  bonus: number;
  tokens: number;
}) {
  const meta = GEM_META[color];
  const enamel = TABLETOP_CARD_ENAMEL[color];

  return (
    <div
      title={`${meta.label}：永久宝石卡 ${bonus} 张，持有筹码 ${tokens} 枚`}
      aria-label={`${meta.label}：永久宝石卡 ${bonus} 张，持有筹码 ${tokens} 枚`}
      className="relative w-[52px] h-[54px] shrink-0 select-none"
    >
      {/* Physical stacked card thickness peeking behind when 2+ or 4+ cards are owned */}
      {bonus >= 4 && (
        <div
          aria-hidden="true"
          style={{
            background: enamel.stackB,
            borderColor: 'rgba(214, 184, 115, 0.28)',
          }}
          className="absolute -top-[4.5px] -right-[4.5px] w-[52px] h-[54px] rounded-[4.5px] border hud-card-stack-edge"
        />
      )}
      {bonus >= 2 && (
        <div
          aria-hidden="true"
          style={{
            background: enamel.stackA,
            borderColor: 'rgba(214, 184, 115, 0.46)',
          }}
          className="absolute -top-[2px] -right-[2px] w-[52px] h-[54px] rounded-[4.5px] border hud-card-stack-edge"
        />
      )}

      {/* Permanent Collected Gem Card Tile or Recessed Empty Pocket */}
      {bonus === 0 ? (
        <div className="relative w-[52px] h-[54px] rounded-[4.5px] hud-card-slot-empty overflow-hidden flex flex-col justify-between">
          <span
            aria-hidden="true"
            className="absolute top-[3px] left-[3px] w-[4px] h-[4px] border-t border-l border-[#c8a45d]/24"
          />
          <span
            aria-hidden="true"
            className="absolute top-[3px] right-[3px] w-[4px] h-[4px] border-t border-r border-[#c8a45d]/24"
          />
          <span
            aria-hidden="true"
            className="absolute bottom-[3px] left-[3px] w-[4px] h-[4px] border-b border-l border-[#c8a45d]/20"
          />
          <div className="w-full h-[25px] px-[5.5px] border-b border-[#c8a45d]/12 bg-white/[0.02] flex items-center justify-between leading-none">
            <span className="font-display text-[15px] font-bold leading-none tabular-nums text-[#70695b]">
              0
            </span>
            <GemCutIcon color={color} size={15} className="opacity-58" />
          </div>
          <div className="flex-1 px-[6px] pb-[5px] flex items-end justify-start">
            <span
              aria-hidden="true"
              className="w-[4.5px] h-[4.5px] rotate-45 border border-[#c8a45d]/18"
            />
          </div>
        </div>
      ) : (
        <div
          style={{
            background: enamel.body,
            borderColor: 'rgba(222, 194, 126, 0.68)',
          }}
          className="relative w-[52px] h-[54px] rounded-[4.5px] border hud-card-tile overflow-hidden flex flex-col justify-between"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-[2px] rounded-[2.5px] border border-[#f5e1a8]/22"
          />
          <div
            style={{ backgroundColor: enamel.header }}
            className="relative z-10 w-full h-[26px] px-[5.5px] border-b border-[#dfc074]/48 flex items-center justify-between leading-none"
          >
            <span
              className={`font-display font-extrabold leading-none tabular-nums text-[#f8f1e2] [text-shadow:0_1px_3px_rgba(0,0,0,0.92)] ${
                bonus >= 10 ? 'text-[14px] tracking-tight' : 'text-[16.5px]'
              }`}
            >
              {bonus}
            </span>
            <GemCutIcon
              color={color}
              size={16}
              className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.88)]"
            />
          </div>
          <div className="relative z-10 flex-1 px-[6px] pb-[5px] flex items-end justify-start">
            <span
              aria-hidden="true"
              className="w-[5px] h-[5px] rotate-45 border border-[#e5c982]/48 bg-[#e5c982]/14"
            />
          </div>
        </div>
      )}

      {/* Lower-Right Anchored Spendable Sculpted Venetian Ceramic Chip */}
      {tokens === 0 ? (
        <div className="absolute -bottom-2 -right-2 z-10 w-[26px] h-[26px] rounded-full hud-poker-chip-empty flex items-center justify-center">
          <span className="text-[10.5px] font-semibold tabular-nums leading-none text-[#6c6658]">
            0
          </span>
        </div>
      ) : (
        <div className="absolute -bottom-2 -right-2 z-10">
          <SculptedVenetianChip
            color={color}
            count={tokens}
            sizeClass="w-[26px] h-[26px]"
            textClass="text-[12px]"
          />
        </div>
      )}
    </div>
  );
}

/**
 * Ceremonial Renaissance Opponent Detail Card triggered by clicking any other player's
 * plaque or side console on the tabletop. Displays complete physical tabletop pieces,
 * reserved cards, visited nobles, live latency, and inline voice controls in online rooms.
 */
export function PlayerDetailModal() {
  const inspectedPlayerId = useGameStore((s) => s.inspectedPlayerId);
  const inspectPlayer = useGameStore((s) => s.inspectPlayer);
  const inspectTarget = useGameStore((s) => s.inspectTarget);
  const game = useGameStore((s) => s.game);
  const connectionMode = useGameStore((s) => s.connectionMode);
  const room = useGameStore((s) => s.room);
  const localSeatIndex = useGameStore((s) => s.localSeatIndex);
  const roomLatencies = useGameStore((s) => s.roomLatencies);
  const voicePeerStates = useGameStore((s) => s.voicePeerStates);
  const voicePeerPrefs = useGameStore((s) => s.voicePeerPrefs);
  const voiceAutoMutedIds = useGameStore((s) => s.voiceAutoMutedIds);
  const voiceSpeakingIds = useGameStore((s) => s.voiceSpeakingIds);
  const setPeerVoiceVolume = useGameStore((s) => s.setPeerVoiceVolume);
  const togglePeerVoiceMuted = useGameStore((s) => s.togglePeerVoiceMuted);
  const primaryPlayerIndex = useGameStore(selectPrimaryPlayerIndex);

  useEffect(() => {
    if (!inspectedPlayerId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') inspectPlayer(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedPlayerId, inspectPlayer]);

  if (!inspectedPlayerId) return null;

  const playerIndex = game.players.findIndex((p) => p.id === inspectedPlayerId);
  if (playerIndex < 0) return null;

  const player = game.players[playerIndex];
  const isCurrent = game.currentPlayerIndex === playerIndex && game.phase !== 'GAME_OVER';
  const points = getPlayerPoints(player);
  const bonuses = getPlayerBonuses(player);
  const totalTokens = getTotalTokens(player.tokens);

  const visualOffset =
    (playerIndex - primaryPlayerIndex + game.players.length) % game.players.length;
  const seatLabel =
    SEAT_LABELS_BY_COUNT[game.players.length]?.[visualOffset] ?? `第 ${playerIndex + 1} 席`;

  const onlineSeat =
    connectionMode === 'remote' && room
      ? room.seats.find((s) => s.playerId === player.id)
      : undefined;
  const isRemoteHumanOpponent = Boolean(
    onlineSeat &&
      onlineSeat.type === 'human' &&
      onlineSeat.seatIndex !== localSeatIndex,
  );
  const latencyMs = onlineSeat
    ? (roomLatencies[player.id] ?? onlineSeat.latencyMs)
    : null;
  const voiceState = voicePeerStates[player.id] ?? {
    joined: onlineSeat?.voiceJoined ?? false,
    muted: onlineSeat?.voiceMuted ?? false,
  };
  const rawVoicePref = voicePeerPrefs[player.id] ?? { volume: 0.85, muted: false };
  const autoMuteReason = voiceAutoMutedIds[player.id];
  const voicePref = autoMuteReason
    ? { ...rawVoicePref, muted: true }
    : rawVoicePref;
  const speaking = Boolean(voiceSpeakingIds[player.id]);
  const volPct = Math.round(voicePref.volume * 100);
  const displayVolPct = voicePref.muted ? 0 : volPct;

  const roleLabel =
    player.type === 'ai'
      ? '商会名家'
      : connectionMode === 'remote'
        ? onlineSeat?.isHost
          ? '联机房主'
          : '联机玩家'
        : '本地玩家';

  return (
    <div
      onClick={() => inspectPlayer(null)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 backdrop-blur-[5px] p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`玩家详情 ${player.name}`}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[536px] max-h-[86vh] overflow-y-auto guild-charter rounded-[16px] p-5 sm:p-6 text-[#f2ead9] overscroll-contain"
      >
        {/* Antique-brass corner filigree */}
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

        {/* Header: Portrait, Identity, Role, Seat & Online Ping */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#e6d5b2]/[0.12]">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`rounded-full shrink-0 ${
                speaking
                  ? 'ring-2 ring-[#52d195] shadow-[0_0_14px_rgba(82,209,149,0.55)]'
                  : ''
              }`}
            >
              <PlayerAvatar
                playerIndex={playerIndex}
                name={player.name}
                active={isCurrent}
                size={54}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-[20px] font-bold tracking-wide text-[#fbf3e1] truncate leading-tight">
                  {player.name}
                </h2>
                <span className="px-1.5 py-0.5 rounded-[5px] bg-[#e6d5b2]/[0.09] border border-[#e6d5b2]/[0.18] text-[10.5px] font-medium text-[#d4bc84] shrink-0">
                  {seatLabel}
                </span>
                {isCurrent && (
                  <span className="px-2 py-0.5 rounded-full bg-[#e2c57a]/18 border border-[#e2c57a]/48 text-[10.5px] font-semibold text-[#f3dca0] shrink-0">
                    当前行动
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex items-center gap-2.5 flex-wrap text-[11.5px] text-[#bdb29c]">
                <span className="inline-flex items-center gap-1">
                  {player.type === 'ai' ? (
                    <Feather size={11.5} className="text-[#c8a45d]" />
                  ) : connectionMode === 'remote' ? (
                    <Globe size={11.5} className="text-[#78dca9]" />
                  ) : (
                    <User size={11.5} className="text-[#e2c57a]" />
                  )}
                  <span>{roleLabel}</span>
                </span>

                {onlineSeat && onlineSeat.type === 'human' && (
                  onlineSeat.connected ? (
                    <span
                      className={`inline-flex items-center gap-1 font-semibold tabular-nums ${getLatencyToneClass(latencyMs)}`}
                    >
                      <Wifi size={11} strokeWidth={1.9} absoluteStrokeWidth />
                      <span>{formatLatencyMs(latencyMs)}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#ea8e9a]">
                      <WifiOff size={11} strokeWidth={1.9} absoluteStrokeWidth />
                      <span>离线</span>
                    </span>
                  )
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="关闭玩家详情"
            onClick={() => inspectPlayer(null)}
            className={`w-8 h-8 rounded-full inline-flex items-center justify-center text-[#cfc5b2]/65 hover:text-[#f6efe0] hover:bg-white/[0.08] cursor-pointer shrink-0 ${BUTTON_MOTION}`}
          >
            <X size={15} strokeWidth={1.8} absoluteStrokeWidth />
          </button>
        </div>

        {/* Unified Engraved Antique-Brass Merchant Balance Ledger */}
        <div className="mt-4 hud-tray-recess px-3 py-2.5 flex items-center justify-between gap-1.5 tabular-nums">
          <div className="flex-1 text-center">
            <div className="text-[10px] tracking-wider text-[#a09580]">声望</div>
            <div className="mt-0.5 font-display text-[18px] font-bold text-[#f2db99] inline-flex items-baseline justify-center gap-0.5 leading-none">
              <span>{points}</span>
              <span className="text-[11px] font-medium text-[#9b907b]">
                /{game.winningPoints}
              </span>
            </div>
          </div>

          <BrassLedgerDivider />

          <div className="flex-1 text-center">
            <div className="text-[10px] tracking-wider text-[#a09580]">筹码</div>
            <div className="mt-0.5 font-display text-[18px] font-bold text-[#f2ead9] inline-flex items-baseline justify-center gap-0.5 leading-none">
              <span>{totalTokens}</span>
              <span className="text-[11px] font-medium text-[#9b907b]">
                /{MAX_TOKENS}
              </span>
            </div>
          </div>

          <BrassLedgerDivider />

          <div className="flex-1 text-center">
            <div className="text-[10px] tracking-wider text-[#a09580]">发展卡</div>
            <div className="mt-0.5 font-display text-[18px] font-bold text-[#f2ead9] leading-none">
              {player.cards.length}
            </div>
          </div>

          <BrassLedgerDivider />

          <div className="flex-1 text-center">
            <div className="text-[10px] tracking-wider text-[#a09580]">贵族</div>
            <div className="mt-0.5 font-display text-[18px] font-bold text-[#efd690] inline-flex items-center justify-center gap-1 leading-none">
              <Crown
                size={13}
                strokeWidth={1.9}
                absoluteStrokeWidth
                className="text-[#e2c57a] shrink-0"
              />
              <span>{player.nobles.length}</span>
            </div>
          </div>
        </div>

        {/* Inline Voice Volume & Mute Controls for Online Human Opponents */}
        {isRemoteHumanOpponent && (
          <div className="mt-3.5 rounded-[11px] bg-black/32 border border-[#d6b873]/22 px-3.5 py-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[12px]">
                {voicePref.muted ? (
                  <VolumeX size={13} className="text-[#ea8e9a]" />
                ) : voiceState.joined ? (
                  voiceState.muted ? (
                    <MicOff size={13} className="text-[#d6b873]" />
                  ) : (
                    <Mic size={13} className="text-[#6be0a6]" />
                  )
                ) : (
                  <MicOff size={13} className="text-[#8e8472]" />
                )}
                <span className="font-medium text-[#efe6d4]">语音音量</span>
                <span className="text-[11px] text-[#a99e8a]">
                  {autoMuteReason === 'same-device'
                    ? '同设备防啸叫静音'
                    : autoMuteReason === 'howling'
                      ? '防啸叫自动静音'
                      : voicePref.muted
                        ? '已闭麦该玩家'
                        : !voiceState.joined
                          ? '对方未开语音'
                          : voiceState.muted
                            ? '对方已闭麦'
                            : speaking
                              ? '正在说话'
                              : '语音中'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-display text-[11.5px] font-semibold tabular-nums text-[#ebd08c]">
                  {voicePref.muted ? '闭麦' : `${volPct}%`}
                </span>
                <button
                  type="button"
                  onClick={() => togglePeerVoiceMuted(player.id)}
                  aria-label={
                    voicePref.muted
                      ? `取消闭麦 ${player.name}`
                      : `闭麦 ${player.name}`
                  }
                  className={`h-[25px] px-2.5 rounded-[6px] border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${BUTTON_MOTION} ${
                    voicePref.muted
                      ? 'bg-[#8f1d32]/34 border-[#d47482]/48 text-[#f4b8c1] hover:bg-[#8f1d32]/50'
                      : 'bg-[#241c13] border-[#d6b873]/40 text-[#edd188] hover:border-[#f0d894]/70 hover:bg-[#2f2418]'
                  }`}
                >
                  {voicePref.muted ? (
                    <>
                      <VolumeX size={11.5} />
                      <span>已闭麦</span>
                    </>
                  ) : (
                    <>
                      <Volume2 size={11.5} />
                      <span>闭麦TA</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="group relative h-4 flex items-center select-none">
              <div
                aria-hidden="true"
                className="relative w-full h-[4.5px] rounded-full bg-[#0c0907] border border-[#c8a45d]/22 overflow-hidden"
              >
                <div
                  style={{ width: `${displayVolPct}%` }}
                  className={`h-full rounded-full ${
                    voicePref.muted
                      ? 'bg-[#6e5d3d]/40'
                      : 'bg-gradient-to-r from-[#8f6a27] via-[#d7b45e] to-[#f6e09e]'
                  }`}
                />
              </div>
              <span
                aria-hidden="true"
                style={{ left: `calc(${displayVolPct}% - 6px)` }}
                className={`pointer-events-none absolute top-1/2 -translate-y-1/2 w-[12px] h-[12px] rounded-full border ${
                  voicePref.muted
                    ? 'bg-[#2a2219] border-[#8b7650]/48'
                    : 'bg-gradient-to-b from-[#f6e1a2] via-[#cfa54d] to-[#7c5a1a] border-[#fff0c2]/72'
                }`}
              />
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={displayVolPct}
                aria-label={`${player.name} 详情音量`}
                onChange={(e) =>
                  setPeerVoiceVolume(player.id, Number(e.target.value) / 100)
                }
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer m-0"
              />
            </div>
          </div>
        )}

        {/* Physical Tabletop Piece Tray: 5 Sculpted Card+Chip Stations + 24k Gold Bullion Well */}
        <div className="mt-3.5">
          <div className="hud-tray-recess px-3.5 pt-3 pb-4 flex flex-wrap items-center justify-between gap-y-4">
            <div className="flex items-center gap-3.5 pr-1">
              {GEM_COLORS.map((color) => (
                <DetailGemPieceStation
                  key={color}
                  color={color}
                  bonus={bonuses[color]}
                  tokens={player.tokens[color]}
                />
              ))}
            </div>

            <span
              aria-hidden="true"
              className="hidden sm:block h-[44px] w-px bg-gradient-to-b from-transparent via-[#c8a45d]/45 to-transparent shrink-0"
            />

            {/* Circular 24k Venetian Gold Bullion Coin Well (matches PlayerDock) */}
            <div
              title={`万能黄金筹码 ${player.tokens.gold} 枚`}
              aria-label={`万能黄金筹码 ${player.tokens.gold} 枚`}
              className="w-[48px] h-[48px] rounded-full hud-gold-well flex items-center justify-center shrink-0 select-none"
            >
              {player.tokens.gold === 0 ? (
                <div className="w-[42px] h-[42px] rounded-full hud-gold-medallion-empty flex flex-col items-center justify-center">
                  <GemCutIcon color="gold" size={15} className="opacity-52" />
                  <span className="text-[10px] font-semibold tabular-nums leading-none text-[#6c6658] mt-0.5">
                    0
                  </span>
                </div>
              ) : (
                <div className="w-[42px] h-[42px] rounded-full p-[3px] hud-gold-medallion-active flex items-center justify-center">
                  <div
                    style={{
                      background:
                        'radial-gradient(circle at 36% 24%, #3c2b10 0%, #1b1307 72%, #100b04 100%)',
                    }}
                    className="w-full h-full rounded-full border border-[#ebd192]/48 flex flex-col items-center justify-center"
                  >
                    <GemCutIcon color="gold" size={16} />
                    <span className="font-display text-[12.5px] font-extrabold leading-none tabular-nums text-[#ebd192] mt-[1px]">
                      {player.tokens.gold}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Reserved Cards */}
        <div className="mt-4">
          <div className="flex items-center justify-between text-[11.5px] text-[#bdb29c] mb-2">
            <span className="inline-flex items-center gap-1.5">
              <Bookmark size={12} className="text-[#e2c57a]" />
              <span>预留卡牌</span>
            </span>
            <span className="tabular-nums text-[#e2c57a] font-semibold">
              {player.reserved.length}/{MAX_RESERVED_CARDS}
            </span>
          </div>

          {player.reserved.length === 0 ? (
            <div className="hud-tray-recess py-2.5 text-center text-[11.5px] text-[#8d8372]">
              暂无
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {player.reserved.map((card) => {
                const isViewerOwner = playerIndex === primaryPlayerIndex;
                const isBlind = isReservedCardBlind(player, card.id);
                if (!isViewerOwner && isBlind) {
                  return (
                    <div
                      key={card.id}
                      aria-label={`${card.tier} 阶暗抽预留卡（仅本人可见）`}
                      className="w-full hud-tray-recess px-2.5 py-2 flex items-center justify-between gap-2 select-none"
                    >
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          aria-hidden="true"
                          style={{
                            background: BLIND_TIER_BACK[card.tier],
                            boxShadow:
                              'inset 0 1px 0 rgba(255, 248, 230, 0.22), 0 2px 5px rgba(0, 0, 0, 0.62)',
                          }}
                          className="w-[34px] h-[44px] rounded-[5px] border border-[#d9be78]/60 flex flex-col items-center justify-center gap-1"
                        >
                          <span className="font-display text-[11px] font-bold text-[#f4e4bd] tracking-wider leading-none">
                            {'I'.repeat(card.tier)}
                          </span>
                          <Lock size={10} strokeWidth={2} className="text-[#e2c57a]/85" />
                        </span>
                        <div>
                          <div className="text-[12.5px] font-medium text-[#e6dac4] leading-tight">
                            {card.tier} 阶牌库暗抽
                          </div>
                          <div className="text-[10.5px] text-[#9b907d] mt-0.5 leading-none">
                            仅持有者本人可见
                          </div>
                        </div>
                      </div>
                      <Lock
                        size={13}
                        strokeWidth={1.8}
                        absoluteStrokeWidth
                        className="text-[#a89a82]/65 shrink-0"
                      />
                    </div>
                  );
                }

                const costs = GEM_COLORS.map(
                  (c) => [c, card.cost[c]] as const,
                ).filter(([, amt]) => amt > 0);
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() =>
                      inspectTarget({
                        kind: 'reserved',
                        playerIndex,
                        card,
                      })
                    }
                    title={`点击展开查看 ${'I'.repeat(card.tier)} 阶${GEM_META[card.bonus].label}预留卡详情`}
                    className={`w-full hud-tray-recess px-2.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer border border-transparent hover:border-[#e2c278]/45 hover:bg-white/[0.04] ${BUTTON_MOTION}`}
                  >
                    <div className="flex items-center gap-2.5 shrink-0">
                      <TabletopCardPlaque
                        color={card.bonus}
                        tier={card.tier}
                        points={card.points}
                        variant="reserved-crest"
                      />
                      <span
                        className={`font-display text-[13px] font-bold tabular-nums ${
                          card.points > 0 ? 'text-[#f2db99]' : 'text-[#8d8372]'
                        }`}
                      >
                        {card.points > 0 ? `+${card.points} 分` : '0 分'}
                      </span>
                      {isViewerOwner && isBlind && (
                        <span className="px-1.5 py-0.5 rounded-[4px] bg-[#e6d5b2]/[0.09] border border-[#e6d5b2]/[0.18] text-[10px] text-[#d9c28a]">
                          暗抽
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap justify-end tabular-nums">
                      {costs.map(([c, amt]) => (
                        <SculptedVenetianChip
                          key={c}
                          color={c}
                          count={amt}
                          sizeClass="w-[22px] h-[22px]"
                          textClass="text-[11px]"
                          title={`${GEM_META[c].label} ${amt}`}
                        />
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Visited Nobles */}
        {player.nobles.length > 0 && (
          <div className="mt-4">
            <div className="flex items-center justify-between text-[11.5px] text-[#bdb29c] mb-2">
              <span className="inline-flex items-center gap-1.5">
                <Crown size={12} className="text-[#e2c57a]" />
                <span>已拜访贵族</span>
              </span>
              <span className="tabular-nums text-[#e2c57a] font-semibold">
                {player.nobles.length} 位
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {player.nobles.map((noble) => (
                <div
                  key={noble.id}
                  className="hud-tray-recess p-2 flex items-center gap-2.5"
                >
                  <img
                    src={getNobleArtUrl(noble.id)}
                    alt={noble.name}
                    className="w-9 h-10 rounded-[5px] object-cover object-top border border-[#d6b873]/45 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-semibold text-[#f6eedd] truncate">
                      {noble.name}
                    </div>
                    <div className="text-[10.5px] font-bold text-[#e8cf8e] tabular-nums">
                      +{noble.points} 声望
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
