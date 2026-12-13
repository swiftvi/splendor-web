import {
  ArrowLeftRight,
  Bookmark,
  BookOpen,
  Compass,
  Crown,
  Globe,
  Home,
  RotateCcw,
  Wifi,
} from 'lucide-react';
import {
  DevelopmentCard,
  GEM_COLORS,
  GEM_META,
  GemColor,
  MAX_RESERVED_CARDS,
  MAX_TOKENS,
  PlayerState,
  calculateCardPayment,
  getPlayerBonuses,
  getPlayerPoints,
  getTotalTokens,
} from '../game-core';
import {
  selectCanLocalHumanAct,
  selectIsLocalPassAndPlay,
  useGameStore,
} from '../store/useGameStore';
import { useDeviceLayout } from '../utils/device';
import { AudioControllerButton } from './AudioController';
import {
  AcquiredNoblesMiniStrip,
  NobleSeatArrivalCallout,
  useActiveDockImpacts,
} from './CelebrationOverlay';
import { QualityControllerButton } from './QualityController';
import { GemCutIcon, TABLETOP_CARD_ENAMEL, TabletopGemChip } from './GemBadge';
import { OnlineUsersButton } from './OnlineUsersPopover';
import { PlayerAvatar } from './PlayerAvatar';
import { TurnTimerBadge, TurnTimerProgressBar } from './TurnTimer';
import { VoiceControllerButton } from './VoiceController';
import {
  formatLatencyMs,
  getLatencyDotClass,
  getLatencyToneClass,
} from './latencyFormat';

const MOBILE_BTN_MOTION =
  'transition-[background-color,color,transform,border-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.93] [-webkit-tap-highlight-color:transparent]';

const CAMERA_SHORT_LABELS = {
  classic: '经典',
  top: '俯视',
  dramatic: '低角',
} as const;

const GEM_CHIP_COLORS: Record<
  GemColor,
  {
    rimA: string;
    rimB: string;
    core: string;
    text: string;
    cardBg: string;
    cardBorder: string;
    dot: string;
  }
> = {
  white: {
    rimA: '#f7f2e4',
    rimB: '#b9ad95',
    core: 'radial-gradient(circle at 32% 28%, #ffffff 0%, #eae3d2 62%, #c7bea9 100%)',
    text: '#1b1610',
    cardBg: 'linear-gradient(180deg, #3c3a35 0%, #24221e 100%)',
    cardBorder: 'rgba(232, 224, 206, 0.52)',
    dot: '#f0ece1',
  },
  blue: {
    rimA: '#548ae8',
    rimB: '#152e66',
    core: 'radial-gradient(circle at 32% 28%, #2e66c8 0%, #15367e 62%, #09183e 100%)',
    text: '#eef5ff',
    cardBg: 'linear-gradient(180deg, #1b3668 0%, #0e1d3b 100%)',
    cardBorder: 'rgba(118, 166, 245, 0.54)',
    dot: '#4f8ff0',
  },
  green: {
    rimA: '#2ca974',
    rimB: '#0c3c28',
    core: 'radial-gradient(circle at 32% 28%, #1e885b 0%, #0e5235 62%, #052618 100%)',
    text: '#e9fff4',
    cardBg: 'linear-gradient(180deg, #114c34 0%, #09291b 100%)',
    cardBorder: 'rgba(84, 198, 148, 0.52)',
    dot: '#2cb67d',
  },
  red: {
    rimA: '#d9485d',
    rimB: '#4c101a',
    core: 'radial-gradient(circle at 32% 28%, #bf2c42 0%, #7d1526 62%, #3a0811 100%)',
    text: '#fff0f2',
    cardBg: 'linear-gradient(180deg, #641724 0%, #370b13 100%)',
    cardBorder: 'rgba(234, 108, 126, 0.54)',
    dot: '#e0485e',
  },
  black: {
    rimA: '#6b6575',
    rimB: '#18161d',
    core: 'radial-gradient(circle at 32% 28%, #3c3844 0%, #1d1a23 62%, #0c0a10 100%)',
    text: '#ece9f2',
    cardBg: 'linear-gradient(180deg, #322f39 0%, #18161e 100%)',
    cardBorder: 'rgba(166, 158, 182, 0.5)',
    dot: '#9890a8',
  },
};

function MobileCameraButton({ compact = false }: { compact?: boolean }) {
  const cameraPreset = useGameStore((s) => s.cameraPreset);
  const cycleCameraPreset = useGameStore((s) => s.cycleCameraPreset);
  return (
    <button
      type="button"
      onClick={cycleCameraPreset}
      title={`切换视角（当前：${CAMERA_SHORT_LABELS[cameraPreset]}）`}
      aria-label={`切换视角，当前${CAMERA_SHORT_LABELS[cameraPreset]}`}
      className={`${
        compact ? 'w-7 h-7' : 'w-8 h-8'
      } rounded-full inline-flex items-center justify-center text-[#cfc5b2] active:text-[#f6efe0] active:bg-white/[0.12] cursor-pointer ${MOBILE_BTN_MOTION}`}
    >
      <Compass size={compact ? 13.5 : 14.5} strokeWidth={1.7} absoluteStrokeWidth />
    </button>
  );
}

interface MobileOpponentCardProps {
  player: PlayerState;
  playerIndex: number;
  winningPoints: number;
  isCurrent: boolean;
  landscape?: boolean;
  latencyMs?: number | null;
  onInspect: () => void;
}

function MobileOpponentCard({
  player,
  playerIndex,
  winningPoints,
  isCurrent,
  landscape = false,
  latencyMs,
  onInspect,
}: MobileOpponentCardProps) {
  const points = getPlayerPoints(player);
  const bonuses = getPlayerBonuses(player);
  const totalTokens = getTotalTokens(player.tokens);
  const activeImpacts = useActiveDockImpacts(player.id);
  const latestPrestigeImpact =
    [...activeImpacts]
      .reverse()
      .find((item) => item.kind === 'noble' || item.points > 0) ?? null;
  const latestNobleImpact =
    [...activeImpacts].reverse().find((item) => item.kind === 'noble') ?? null;

  if (landscape) {
    return (
      <button
        type="button"
        data-player-seat={player.id}
        data-player-noble-target={player.id}
        data-seat-edge="top"
        onClick={onInspect}
        aria-label={`查看玩家 ${player.name} 详情`}
        className={`pointer-events-auto relative h-[32px] px-2 rounded-full border flex items-center gap-1.5 min-w-0 max-w-[190px] cursor-pointer ${MOBILE_BTN_MOTION} ${
          isCurrent
            ? 'bg-[#2a2014]/96 border-[#e2c27a]/70 shadow-[0_0_12px_rgba(226,194,118,0.22)]'
            : 'bg-[#17130f]/94 border-[#d6b873]/25'
        }`}
      >
        {latestNobleImpact && (
          <span
            key={`mob-land-flash-${latestNobleImpact.id}`}
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[2px] rounded-full border border-[#f5dc92]/90 hud-noble-seat-flash"
          />
        )}
        {latestNobleImpact && (
          <NobleSeatArrivalCallout
            impact={latestNobleImpact}
            positionClass="top-full mt-1.5 left-1/2 -translate-x-1/2"
          />
        )}
        <PlayerAvatar
          playerIndex={playerIndex}
          name={player.name}
          active={isCurrent}
          size={22}
        />
        <TurnTimerProgressBar
          seatIndex={playerIndex}
          className="bottom-0 left-3 right-3 h-[2px] rounded-full z-10"
        />
        <div className="min-w-0 flex flex-col items-start leading-none">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-[10.5px] font-semibold text-[#f2ead9] truncate max-w-[60px]">
              {player.name}
            </span>
            {isCurrent && <TurnTimerBadge seatIndex={playerIndex} size="xs" />}
          </div>
          <div className="flex items-center gap-1 mt-[2px] tabular-nums">
            <span className="text-[9.5px] text-[#b8ae9b]">
              {totalTokens}/{MAX_TOKENS}
            </span>
            {player.nobles.length > 0 && (
              <AcquiredNoblesMiniStrip nobles={player.nobles} size={13} />
            )}
            <div className="flex items-center gap-[2px]">
              {GEM_COLORS.map((c) => {
                const b = bonuses[c];
                if (b <= 0) return null;
                return (
                  <span
                    key={c}
                    style={{ backgroundColor: GEM_CHIP_COLORS[c].dot }}
                    className="w-[6px] h-[6px] rounded-[1.5px] inline-block"
                  />
                );
              })}
            </div>
          </div>
        </div>
        <span
          key={latestPrestigeImpact ? `ml-pt-${latestPrestigeImpact.id}` : 'ml-pt'}
          className={`ml-auto font-display text-[13px] font-extrabold text-[#f7e3ab] tabular-nums leading-none shrink-0 ${
            latestPrestigeImpact ? 'hud-crest-pulse' : ''
          }`}
        >
          {points}
          <span className="text-[9px] font-normal text-[#b5a994]">/{winningPoints}</span>
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-player-seat={player.id}
      data-player-noble-target={player.id}
      data-seat-edge="top"
      onClick={onInspect}
      aria-label={`查看玩家 ${player.name} 详情`}
      className={`pointer-events-auto relative rounded-[10px] px-2 py-1.5 border flex flex-col gap-1 min-w-0 text-left cursor-pointer ${MOBILE_BTN_MOTION} ${
        isCurrent
          ? 'bg-gradient-to-b from-[#302417]/96 to-[#1a140d]/97 border-[#e5c47a]/72 shadow-[0_2px_12px_rgba(0,0,0,0.45),0_0_14px_rgba(226,194,118,0.18)]'
          : 'bg-gradient-to-b from-[#211a14]/94 to-[#14100c]/96 border-[#d6b873]/24 shadow-[0_2px_8px_rgba(0,0,0,0.4)]'
      }`}
    >
      {latestNobleImpact && (
        <span
          key={`mob-port-flash-${latestNobleImpact.id}`}
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[2px] rounded-[11px] border border-[#f5dc92]/90 hud-noble-seat-flash"
        />
      )}
      {latestNobleImpact && (
        <NobleSeatArrivalCallout
          impact={latestNobleImpact}
          positionClass="top-full mt-1.5 left-1/2 -translate-x-1/2"
        />
      )}
      <TurnTimerProgressBar
        seatIndex={playerIndex}
        className="bottom-0 left-2 right-2 h-[2px] rounded-full z-10"
      />
      {/* Top line: Avatar + Name + Prestige Score */}
      <div className="flex items-center gap-1.5 min-w-0 w-full">
        <PlayerAvatar
          playerIndex={playerIndex}
          name={player.name}
          active={isCurrent}
          size={24}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 leading-none">
            <span
              className={`text-[11px] font-semibold truncate ${
                isCurrent ? 'text-[#fbf2df]' : 'text-[#d8cebc]'
              }`}
            >
              {player.name}
            </span>
            {isCurrent && <TurnTimerBadge seatIndex={playerIndex} size="xs" />}
          </div>
          <div className="flex items-center gap-1.5 mt-[2px] text-[9.5px] text-[#a59b88] tabular-nums leading-none">
            <span>筹 {totalTokens}/{MAX_TOKENS}</span>
            {player.nobles.length > 0 && (
              <AcquiredNoblesMiniStrip nobles={player.nobles} size={13} />
            )}
            {player.reserved.length > 0 && (
              <span className="text-[#d9bd78]">预 {player.reserved.length}</span>
            )}
            {latencyMs != null && (
              <span className={getLatencyToneClass(latencyMs)}>
                {formatLatencyMs(latencyMs)}
              </span>
            )}
          </div>
        </div>
        <div
          key={latestPrestigeImpact ? `mp-pt-${latestPrestigeImpact.id}` : 'mp-pt'}
          className={`shrink-0 flex flex-col items-end leading-none tabular-nums ${
            latestPrestigeImpact ? 'hud-crest-pulse' : ''
          }`}
        >
          <span className="font-display text-[15px] font-extrabold text-[#fae6b2]">
            {points}
          </span>
          <span className="text-[8.5px] text-[#9b907e]">/{winningPoints}</span>
        </div>
      </div>

      {/* Bottom line: Compact 5-gem bonus + token readout */}
      <div className="grid grid-cols-5 gap-1 w-full pt-0.5 border-t border-[#d6b873]/12">
        {GEM_COLORS.map((c) => {
          const b = bonuses[c];
          const t = player.tokens[c];
          const hasAny = b > 0 || t > 0;
          return (
            <div
              key={c}
              className={`h-[16px] rounded-[4px] px-0.5 flex items-center justify-center gap-[2px] text-[9.5px] tabular-nums leading-none ${
                hasAny ? 'bg-white/[0.06]' : 'bg-black/25 opacity-45'
              }`}
            >
              <span
                style={{ backgroundColor: GEM_CHIP_COLORS[c].dot }}
                className="w-[5.5px] h-[5.5px] rounded-full shrink-0"
              />
              <span className={b > 0 ? 'font-bold text-[#f7ebd1]' : 'text-[#877e6f]'}>
                {b}
              </span>
              {t > 0 && (
                <span className="text-[8.5px] text-[#d9bd78] font-semibold">+{t}</span>
              )}
            </div>
          );
        })}
      </div>
    </button>
  );
}

/**
 * Purpose-built Mobile TopBar for both Portrait (2-tier: compact royal bar + opponent strip)
 * and Landscape (single ultra-slim 40px unobstructed header).
 */
export function MobileTopBar({ primaryPlayerIndex }: { primaryPlayerIndex: number }) {
  const { isMobileLandscape } = useDeviceLayout();
  const game = useGameStore((s) => s.game);
  const connectionMode = useGameStore((s) => s.connectionMode);
  const room = useGameStore((s) => s.room);
  const localRttMs = useGameStore((s) => s.localRttMs);
  const roomLatencies = useGameStore((s) => s.roomLatencies);
  const isLocalPassAndPlay = useGameStore(selectIsLocalPassAndPlay);
  const localPassHandoffEnabled = useGameStore((s) => s.localPassHandoffEnabled);
  const setLocalPassHandoffEnabled = useGameStore(
    (s) => s.setLocalPassHandoffEnabled,
  );
  const setShowSetupModal = useGameStore((s) => s.setShowSetupModal);
  const setShowRulesModal = useGameStore((s) => s.setShowRulesModal);
  const returnToMainHall = useGameStore((s) => s.returnToMainHall);
  const inspectPlayer = useGameStore((s) => s.inspectPlayer);

  const n = game.players.length;
  const opponents: { player: PlayerState; index: number }[] = [];
  for (let offset = 1; offset < n; offset++) {
    const idx = (primaryPlayerIndex + offset) % n;
    opponents.push({ player: game.players[idx], index: idx });
  }

  const getPlayerLatency = (playerId: string): number | null => {
    if (connectionMode !== 'remote' || !room) return null;
    const seat = room.seats.find((st) => st.playerId === playerId);
    if (!seat || seat.type !== 'human') return null;
    return roomLatencies[playerId] ?? seat.latencyMs ?? null;
  };

  if (isMobileLandscape) {
    return (
      <header
        style={{
          paddingTop: 'max(4px, env(safe-area-inset-top))',
          paddingLeft: 'max(10px, env(safe-area-inset-left))',
          paddingRight: 'max(10px, env(safe-area-inset-right))',
        }}
        className="fixed top-0 left-0 right-0 z-20 pointer-events-none flex items-center justify-between gap-2 pb-1"
      >
        {/* Left: Compact goal crown pill + round */}
        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          <span
            aria-label={`目标 ${game.winningPoints} 分`}
            className={`inline-flex items-center gap-1 h-[28px] px-2.5 rounded-full border tabular-nums leading-none ${
              game.finalRound
                ? 'bg-[#42121b]/95 border-[#eb93a0]/75 text-[#ffe6ea]'
                : 'bg-[#2a1f10]/96 border-[#ebc978]/72 text-[#f7e5b0]'
            }`}
          >
            <Crown size={12} strokeWidth={2} absoluteStrokeWidth className="text-[#f4d47c] shrink-0" />
            <span className="font-display text-[14px] font-extrabold text-[#fff4c9]">
              {game.winningPoints}
            </span>
            <span className="text-[10px] text-[#e9cf8d]">分</span>
          </span>
          <span className="text-[10.5px] font-medium text-[#d6cbb7]/75 tabular-nums">
            第{game.round}轮
          </span>
          {connectionMode === 'remote' && room && (
            <button
              type="button"
              onClick={() => setShowSetupModal(true, 'online')}
              className="inline-flex items-center gap-1 h-[24px] px-2 rounded-full bg-[#1a2b22]/90 border border-[#5ec294]/45 text-[10px] text-[#b7efd3] tabular-nums cursor-pointer"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${getLatencyDotClass(localRttMs)}`} />
              <span>{room.roomCode}</span>
            </button>
          )}
        </div>

        {/* Center: Compact single-row opponent pills */}
        <div className="flex items-center justify-center gap-1.5 min-w-0 flex-1 overflow-visible">
          {opponents.map(({ player, index }) => (
            <MobileOpponentCard
              key={player.id}
              player={player}
              playerIndex={index}
              winningPoints={game.winningPoints}
              isCurrent={game.currentPlayerIndex === index}
              landscape
              latencyMs={getPlayerLatency(player.id)}
              onInspect={() => inspectPlayer(player.id)}
            />
          ))}
        </div>

        {/* Right: Ultra-slim icon pill */}
        <div className="pointer-events-auto relative shrink-0 flex items-center gap-1">
          <OnlineUsersButton compact />
          <nav
            aria-label="桌面控制"
            className="hud-glass rounded-full p-0.5 flex items-center gap-0.5"
          >
            <MobileCameraButton compact />
            <QualityControllerButton compact />
            <AudioControllerButton />
            <VoiceControllerButton />
            <button
              type="button"
              onClick={() => setShowSetupModal(true, 'online')}
              aria-label="在线联机"
              className={`w-7 h-7 rounded-full inline-flex items-center justify-center cursor-pointer ${MOBILE_BTN_MOTION} ${
                connectionMode === 'remote'
                  ? 'text-[#9ce8c4] bg-[#1b3629]/60'
                  : 'text-[#cfc5b2]'
              }`}
            >
              <Globe size={13.5} strokeWidth={1.7} absoluteStrokeWidth />
            </button>
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              aria-label="规则手册"
              className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-[#cfc5b2] cursor-pointer ${MOBILE_BTN_MOTION}`}
            >
              <BookOpen size={13.5} strokeWidth={1.7} absoluteStrokeWidth />
            </button>
            <button
              type="button"
              onClick={() => setShowSetupModal(true, 'local')}
              aria-label="开始新局"
              className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-[#e2c57a] cursor-pointer ${MOBILE_BTN_MOTION}`}
            >
              <RotateCcw size={13.5} strokeWidth={1.7} absoluteStrokeWidth />
            </button>
            <button
              type="button"
              onClick={returnToMainHall}
              aria-label="返回主厅"
              className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-[#cfc5b2] cursor-pointer ${MOBILE_BTN_MOTION}`}
            >
              <Home size={13.5} strokeWidth={1.7} absoluteStrokeWidth />
            </button>
          </nav>
        </div>
      </header>
    );
  }

  // Mobile Portrait: 2-tier clean royal top header + equal-width opponent strip
  return (
    <header
      style={{
        paddingTop: 'max(6px, env(safe-area-inset-top))',
        paddingLeft: 'max(10px, env(safe-area-inset-left))',
        paddingRight: 'max(10px, env(safe-area-inset-right))',
      }}
      className="fixed top-0 left-0 right-0 z-20 pointer-events-none flex flex-col gap-1.5"
    >
      {/* Row 1: Brand + Goal + Compact Controls */}
      <div className="flex items-center justify-between gap-2 w-full">
        <div className="pointer-events-auto flex items-center gap-1.5 min-w-0">
          <h1 className="font-display text-[13px] font-bold tracking-[0.14em] text-[#f2ead9] leading-none shrink-0">
            SPLENDOR
          </h1>
          <span
            aria-label={`目标 ${game.winningPoints} 分`}
            className={`inline-flex items-center gap-1 h-[24px] px-2 rounded-full border tabular-nums leading-none shrink-0 ${
              game.finalRound
                ? 'bg-[#4a141e]/95 border-[#eb93a0]/75 text-[#ffe6ea]'
                : 'bg-[#2e2212]/96 border-[#ebc978]/72 text-[#f7e5b0]'
            }`}
          >
            <Crown size={11} strokeWidth={2} absoluteStrokeWidth className="text-[#f4d47c] shrink-0" />
            <span className="font-display text-[13px] font-extrabold text-[#fff4c9]">
              {game.winningPoints}
            </span>
            <span className="text-[9.5px] text-[#e9cf8d]">分</span>
          </span>
          <span className="text-[10.5px] font-medium text-[#d6cbb7]/72 tabular-nums shrink-0">
            第{game.round}轮
          </span>
          {connectionMode === 'remote' && room && (
            <button
              type="button"
              onClick={() => setShowSetupModal(true, 'online')}
              className="inline-flex items-center gap-1 h-[22px] px-1.5 rounded-full bg-[#1a2b22]/90 border border-[#5ec294]/45 text-[9.5px] text-[#b7efd3] tabular-nums cursor-pointer shrink-0"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${getLatencyDotClass(localRttMs)}`} />
              <span>{room.roomCode}</span>
            </button>
          )}
          {isLocalPassAndPlay && (
            <button
              type="button"
              onClick={() => setLocalPassHandoffEnabled(!localPassHandoffEnabled)}
              aria-label="切换同机轮换交接"
              className="w-6 h-6 rounded-full inline-flex items-center justify-center bg-[#e2c57a]/15 border border-[#d6b873]/40 text-[#f0dca8] cursor-pointer shrink-0"
            >
              <ArrowLeftRight size={11} strokeWidth={1.85} absoluteStrokeWidth />
            </button>
          )}
        </div>

        <div className="pointer-events-auto relative shrink-0 flex items-center gap-1">
          <OnlineUsersButton compact />
          <nav
            aria-label="桌面控制"
            className="hud-glass rounded-full p-0.5 flex items-center gap-0.5"
          >
            <MobileCameraButton compact />
            <QualityControllerButton compact />
            <AudioControllerButton />
            <VoiceControllerButton />
            <button
              type="button"
              onClick={() => setShowSetupModal(true, 'online')}
              aria-label="在线联机"
              className={`w-7 h-7 rounded-full inline-flex items-center justify-center cursor-pointer ${MOBILE_BTN_MOTION} ${
                connectionMode === 'remote'
                  ? 'text-[#9ce8c4] bg-[#1b3629]/60'
                  : 'text-[#cfc5b2]'
              }`}
            >
              <Globe size={13.5} strokeWidth={1.7} absoluteStrokeWidth />
            </button>
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              aria-label="规则手册"
              className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-[#cfc5b2] cursor-pointer ${MOBILE_BTN_MOTION}`}
            >
              <BookOpen size={13.5} strokeWidth={1.7} absoluteStrokeWidth />
            </button>
            <button
              type="button"
              onClick={() => setShowSetupModal(true, 'local')}
              aria-label="开始新局"
              className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-[#e2c57a] cursor-pointer ${MOBILE_BTN_MOTION}`}
            >
              <RotateCcw size={13.5} strokeWidth={1.7} absoluteStrokeWidth />
            </button>
            <button
              type="button"
              onClick={returnToMainHall}
              aria-label="返回主厅"
              className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-[#cfc5b2] cursor-pointer ${MOBILE_BTN_MOTION}`}
            >
              <Home size={13.5} strokeWidth={1.7} absoluteStrokeWidth />
            </button>
          </nav>
        </div>
      </div>

      {/* Row 2: Clean equal-width Opponent Strip (1/2/3 opponents never overflow!) */}
      <div
        className={`grid gap-1.5 w-full ${
          opponents.length === 1
            ? 'grid-cols-1 max-w-[260px] mx-auto'
            : opponents.length === 2
              ? 'grid-cols-2'
              : 'grid-cols-3'
        }`}
      >
        {opponents.map(({ player, index }) => (
          <MobileOpponentCard
            key={player.id}
            player={player}
            playerIndex={index}
            winningPoints={game.winningPoints}
            isCurrent={game.currentPlayerIndex === index}
            latencyMs={getPlayerLatency(player.id)}
            onInspect={() => inspectPlayer(player.id)}
          />
        ))}
      </div>
    </header>
  );
}

function MobileReserveMiniPocket({
  card,
  affordMode,
  isSelected,
  onSelect,
}: {
  card?: DevelopmentCard;
  affordMode: 'none' | 'direct' | 'gold';
  isSelected: boolean;
  onSelect?: () => void;
}) {
  if (!card) {
    return (
      <div
        aria-label="空预留位"
        className="w-[24px] h-[30px] rounded-[4px] border border-[#c8a45d]/18 bg-black/35 flex items-center justify-center shrink-0"
      >
        <Bookmark size={10} strokeWidth={1.6} className="text-[#7e7462]/45" />
      </div>
    );
  }

  const enamel = TABLETOP_CARD_ENAMEL[card.bonus];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={`查看预留卡 ${GEM_META[card.bonus].label}`}
      style={{
        background: enamel.body,
        borderColor: isSelected
          ? '#f6dfa0'
          : affordMode === 'direct'
            ? '#52d6a0'
            : affordMode === 'gold'
              ? '#ecc86c'
              : 'rgba(218, 186, 114, 0.58)',
      }}
      className={`relative w-[26px] h-[32px] rounded-[4px] border flex flex-col items-center justify-between py-[2px] cursor-pointer shrink-0 ${MOBILE_BTN_MOTION} ${
        affordMode !== 'none' || isSelected
          ? 'shadow-[0_0_10px_rgba(232,198,118,0.36)]'
          : ''
      }`}
    >
      <span className="font-display text-[10px] font-extrabold text-[#fff8e6] leading-none">
        {card.points > 0 ? card.points : ''}
      </span>
      <GemCutIcon color={card.bonus} size={11} />
    </button>
  );
}

/**
 * Tactile Quick-Chip Bank Bar exclusively for Mobile Portrait so players can effortlessly
 * tap 42px sculpted chips with one thumb without squinting at the right edge of the 3D board.
 */
function MobileQuickChipBankBar() {
  const game = useGameStore((s) => s.game);
  const stagedTokens = useGameStore((s) => s.stagedTokens);
  const toggleStageToken = useGameStore((s) => s.toggleStageToken);
  const canLocalAct = useGameStore(selectCanLocalHumanAct);
  const inspected = useGameStore((s) => s.inspected);

  // Hide cleanly while player is discarding over-limit chips or viewing a modal
  if (game.phase === 'DISCARD_TOKENS' || game.phase === 'GAME_OVER') return null;
  if (inspected?.kind === 'noble' || inspected?.kind === 'reserved') return null;

  const canTapChips = canLocalAct && game.phase === 'MAIN_ACTION';

  return (
    <div
      aria-label="快捷筹码银行"
      className="pointer-events-auto w-full max-w-[436px] rounded-[12px] px-2 py-1.5 border border-[#d6b873]/30 bg-gradient-to-b from-[#231b14]/96 to-[#14100c]/98 shadow-[0_6px_20px_rgba(0,0,0,0.58)] flex items-center justify-between gap-1"
    >
      {GEM_COLORS.map((color) => {
        const bankCount = game.bank[color];
        const staged = stagedTokens[color] ?? 0;
        const remaining = Math.max(0, bankCount - staged);
        const disabled = !canTapChips || (remaining === 0 && staged === 0);

        return (
          <button
            key={color}
            type="button"
            disabled={disabled}
            onClick={() => toggleStageToken(color)}
            aria-label={`拿取${GEM_META[color].label}筹码（剩余${remaining}）`}
            className={`relative flex-1 h-[44px] rounded-[9px] flex items-center justify-center gap-1 border cursor-pointer disabled:opacity-40 disabled:cursor-default ${MOBILE_BTN_MOTION} ${
              staged > 0
                ? 'bg-[#382a16]/90 border-[#f0cf7d]/80 shadow-[0_0_12px_rgba(232,196,112,0.28)]'
                : 'bg-black/28 border-[#d6b873]/14 active:bg-white/[0.08]'
            }`}
          >
            <TabletopGemChip color={color} size={30} />
            <span
              className={`font-display text-[12px] font-extrabold tabular-nums leading-none ${
                staged > 0
                  ? 'text-[#ffe69f]'
                  : remaining === 0
                    ? 'text-[#736a5b]'
                    : 'text-[#efe6d2]'
              }`}
            >
              {staged > 0 ? `+${staged}` : remaining}
            </span>
          </button>
        );
      })}

      {/* Gold wild supply indicator (acquired via reserving cards) */}
      <div
        aria-label={`黄金库存 ${game.bank.gold} 枚`}
        title={`黄金库存 ${game.bank.gold} 枚（预留卡牌获赠）`}
        className="w-[50px] h-[44px] rounded-[9px] border border-[#d6b873]/22 bg-[#1c160e]/85 flex items-center justify-center gap-1 shrink-0 opacity-85"
      >
        <TabletopGemChip color="gold" size={26} />
        <span className="font-display text-[11.5px] font-bold tabular-nums text-[#ebd18c]">
          {game.bank.gold}
        </span>
      </div>
    </div>
  );
}

/**
 * Purpose-built Mobile PlayerDock:
 * - Portrait: Quick-Chip Bank Bar + 2-tier full-width velvet player console (zero cutoff!)
 * - Landscape: Ultra-slim 50px single-row gilded bar leaving 77% height open for 3D board!
 */
export function MobilePlayerDock({
  primaryPlayerIndex,
}: {
  primaryPlayerIndex: number;
}) {
  const { isMobileLandscape } = useDeviceLayout();
  const game = useGameStore((s) => s.game);
  const connectionMode = useGameStore((s) => s.connectionMode);
  const localRttMs = useGameStore((s) => s.localRttMs);
  const roomLatencies = useGameStore((s) => s.roomLatencies);
  const pendingHandoffPlayerIndex = useGameStore(
    (s) => s.pendingHandoffPlayerIndex,
  );
  const inspected = useGameStore((s) => s.inspected);
  const inspectTarget = useGameStore((s) => s.inspectTarget);
  const turnCueSeq = useGameStore((s) => s.turnCueSeq);
  const canLocalAct = useGameStore(selectCanLocalHumanAct);

  const player = game.players[primaryPlayerIndex];
  const activePlayer = game.players[game.currentPlayerIndex];
  const isMyTurn =
    game.currentPlayerIndex === primaryPlayerIndex && canLocalAct;
  const mobileTurnBadge = isMyTurn
    ? game.phase === 'DISCARD_TOKENS'
      ? {
          label: '弃置筹码',
          shortLabel: '弃置',
          className:
            'bg-[#4a1d24]/92 border-[#e48c98]/68 text-[#ffd7dc] shadow-[0_0_8px_rgba(228,140,152,0.28)]',
          dotClass: 'bg-[#f49ca8]',
        }
      : game.phase === 'CHOOSE_NOBLE'
        ? {
            label: '选择贵族',
            shortLabel: '选贵族',
            className:
              'bg-[#423012]/94 border-[#f8de8f]/82 text-[#fff4ce] shadow-[0_0_10px_rgba(248,222,143,0.34)]',
            dotClass: 'bg-[#fff2be]',
          }
        : {
            label: '你的回合',
            shortLabel: '你的回合',
            className:
              'bg-gradient-to-b from-[#453315]/95 to-[#2c1f0c]/95 border-[#ecc974]/78 text-[#fce9b5] shadow-[0_0_8px_rgba(236,201,116,0.28)]',
            dotClass: 'bg-[#ffe9a6]',
          }
    : null;
  const hideReservesForHandoff = pendingHandoffPlayerIndex !== null;
  const myLatencyMs =
    connectionMode === 'remote'
      ? (roomLatencies[player.id] ?? localRttMs)
      : null;

  const points = getPlayerPoints(player);
  const bonuses = getPlayerBonuses(player);
  const totalTokens = getTotalTokens(player.tokens);
  const isTokenOver = totalTokens > MAX_TOKENS;
  const isTokenWarn = !isTokenOver && totalTokens >= 9;
  const activeImpacts = useActiveDockImpacts(player.id);
  const latestPrestigeImpact =
    [...activeImpacts]
      .reverse()
      .find((item) => item.kind === 'noble' || item.points > 0) ?? null;
  const latestNobleImpact =
    [...activeImpacts].reverse().find((item) => item.kind === 'noble') ?? null;

  const renderReserveSlots = () =>
    Array.from({ length: MAX_RESERVED_CARDS }, (_, idx) => {
      const card = hideReservesForHandoff ? undefined : player.reserved[idx];
      if (!card) {
        return (
          <MobileReserveMiniPocket
            key={`empty-${idx}`}
            affordMode="none"
            isSelected={false}
          />
        );
      }
      const payment = isMyTurn ? calculateCardPayment(player, card) : null;
      const affordMode: 'none' | 'direct' | 'gold' =
        payment && payment.canAfford
          ? payment.goldNeeded > 0
            ? 'gold'
            : 'direct'
          : 'none';
      const isSelected =
        inspected?.kind === 'reserved' && inspected.card.id === card.id;
      return (
        <MobileReserveMiniPocket
          key={card.id}
          card={card}
          affordMode={affordMode}
          isSelected={isSelected}
          onSelect={() =>
            inspectTarget({
              kind: 'reserved',
              playerIndex: primaryPlayerIndex,
              card,
            })
          }
        />
      );
    });

  // Mobile Landscape: Ultra-slim 50px single-row console
  if (isMobileLandscape) {
    return (
      <footer
        style={{
          paddingBottom: 'max(4px, env(safe-area-inset-bottom))',
          paddingLeft: 'max(8px, env(safe-area-inset-left))',
          paddingRight: 'max(8px, env(safe-area-inset-right))',
        }}
        className="fixed bottom-0 left-0 right-0 z-20 pointer-events-none flex justify-center"
      >
        <div
          data-player-seat={player.id}
          data-seat-edge="bottom"
          className={`pointer-events-auto relative h-[46px] max-w-[780px] w-full rounded-[12px] px-2.5 border flex items-center justify-between gap-2 transition-[border-color,box-shadow] duration-200 ${
            isMyTurn
              ? 'bg-gradient-to-b from-[#302417]/97 to-[#15110c]/98 border-[#f0cf7d]/88 shadow-[0_0_24px_rgba(240,207,125,0.28),0_8px_24px_rgba(0,0,0,0.68)]'
              : 'bg-gradient-to-b from-[#1e1813]/96 to-[#110e0b]/98 border-[#d6b873]/28 shadow-[0_8px_24px_rgba(0,0,0,0.68)]'
          }`}
        >
          <TurnTimerProgressBar
            seatIndex={primaryPlayerIndex}
            className="top-0 left-3 right-3 h-[2px] rounded-full z-20"
          />
          {isMyTurn && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -top-[10px] left-[12%] right-[12%] h-[12px] hud-turn-ambient-halo"
              style={{
                background:
                  'radial-gradient(ellipse 68% 100% at 50% 100%, rgba(246, 214, 128, 0.46) 0%, transparent 82%)',
              }}
            />
          )}
          {isMyTurn && turnCueSeq > 0 && (
            <>
              <span
                key={`mob-land-sheen-${turnCueSeq}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[12px] overflow-hidden"
              >
                <span className="hud-turn-sheen-sweep" />
              </span>
              <span
                key={`mob-land-turn-flash-${turnCueSeq}`}
                aria-hidden="true"
                className="pointer-events-none absolute -inset-[2px] rounded-[13px] border border-[#f8df96]/92 hud-turn-dock-flash"
              />
            </>
          )}
          {latestNobleImpact && (
            <span
              key={`mob-dock-land-flash-${latestNobleImpact.id}`}
              aria-hidden="true"
              className="pointer-events-none absolute -inset-[2px] rounded-[13px] border border-[#f5dc92]/90 hud-noble-seat-flash"
            />
          )}
          {latestNobleImpact && (
            <NobleSeatArrivalCallout
              impact={latestNobleImpact}
              positionClass="-top-9 left-3"
            />
          )}
          {/* Left: Prestige + Avatar + Name + Token Cap */}
          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <div
              key={latestPrestigeImpact ? `mdl-pt-${latestPrestigeImpact.id}` : 'mdl-pt'}
              data-player-noble-target={player.id}
              data-seat-edge="bottom"
              className={`w-[34px] h-[34px] rounded-full border border-[#e2c27a]/65 bg-[#1b150e] flex flex-col items-center justify-center leading-none tabular-nums shrink-0 ${
                latestPrestigeImpact ? 'hud-crest-pulse' : ''
              }`}
            >
              <span className="font-display text-[14px] font-extrabold text-[#fff2c8]">
                {points}
              </span>
              <span className="text-[7.5px] text-[#baa986]">/{game.winningPoints}</span>
            </div>
            <PlayerAvatar
              playerIndex={primaryPlayerIndex}
              name={player.name}
              active={isMyTurn}
              size={28}
            />
            <div className="flex flex-col leading-none min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-display text-[12px] font-bold text-[#f6eedb] truncate max-w-[74px]">
                  {player.name}
                </span>
                {mobileTurnBadge && (
                  <>
                    <span
                      data-turn-badge="active"
                      className={`shrink-0 inline-flex items-center gap-0.5 px-1 py-[1.5px] rounded-[4px] border text-[9px] font-bold leading-none ${mobileTurnBadge.className}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-[3.5px] h-[3.5px] rotate-45 shrink-0 hud-turn-ambient-halo ${mobileTurnBadge.dotClass}`}
                      />
                      {mobileTurnBadge.shortLabel}
                    </span>
                    <TurnTimerBadge seatIndex={primaryPlayerIndex} size="xs" />
                  </>
                )}
              </div>
              <span
                className={`text-[10px] font-semibold mt-[2px] tabular-nums ${
                  isTokenOver
                    ? 'text-[#e48c98]'
                    : isTokenWarn
                      ? 'text-[#e2c57a]'
                      : 'text-[#bdb29c]'
                }`}
              >
                筹 {totalTokens}/{MAX_TOKENS}
              </span>
            </div>
          </div>

          {/* Center: 5 Compact Gem Bonus+Chip Stations + Wild Gold */}
          <div className="flex items-center gap-1.5 shrink-0">
            {GEM_COLORS.map((color) => {
              const pal = GEM_CHIP_COLORS[color];
              const bonus = bonuses[color];
              const tokens = player.tokens[color];
              return (
                <div
                  key={color}
                  style={{
                    background: bonus > 0 ? pal.cardBg : 'rgba(18, 15, 12, 0.78)',
                    borderColor: bonus > 0 ? pal.cardBorder : 'rgba(214, 184, 115, 0.18)',
                  }}
                  className="h-[34px] px-1.5 rounded-[7px] border flex items-center gap-1 tabular-nums"
                >
                  <GemCutIcon color={color} size={13} />
                  <span
                    className={`font-display text-[12.5px] font-extrabold leading-none ${
                      bonus > 0 ? 'text-[#fbf3e1]' : 'text-[#70685a]'
                    }`}
                  >
                    {bonus}
                  </span>
                  <span
                    style={
                      tokens > 0
                        ? { background: pal.core, color: pal.text }
                        : undefined
                    }
                    className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-extrabold inline-flex items-center justify-center leading-none border ${
                      tokens > 0
                        ? 'border-[#e6c878]/55'
                        : 'border-[#7a7162]/30 bg-black/40 text-[#726a5c]'
                    }`}
                  >
                    {tokens}
                  </span>
                </div>
              );
            })}

            {/* Gold Wild */}
            <div className="h-[34px] px-2 rounded-full border border-[#d6b873]/40 bg-[#241b0f]/92 flex items-center gap-1 tabular-nums">
              <GemCutIcon color="gold" size={13} />
              <span className="font-display text-[12px] font-extrabold text-[#f5dc93]">
                {player.tokens.gold}
              </span>
            </div>
          </div>

          {/* Right: 3 Compact Reserve Pockets */}
          <div className="flex items-center gap-1 shrink-0">{renderReserveSlots()}</div>
        </div>
      </footer>
    );
  }

  // Mobile Portrait: Quick-Chip Bank Bar + 2-tier Full-Width Velvet Console
  return (
    <footer
      style={{
        paddingBottom: 'max(8px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(8px, env(safe-area-inset-left))',
        paddingRight: 'max(8px, env(safe-area-inset-right))',
      }}
      className="fixed bottom-0 left-0 right-0 z-20 pointer-events-none flex flex-col items-center gap-1.5"
    >
      <MobileQuickChipBankBar />

      <div
        data-player-seat={player.id}
        data-seat-edge="bottom"
        className={`pointer-events-auto relative w-full max-w-[436px] rounded-[14px] px-2.5 py-2 border flex flex-col gap-2 transition-[border-color,box-shadow] duration-200 ${
          isMyTurn
            ? 'bg-gradient-to-b from-[#312517]/97 to-[#15110c]/98 border-[#f0cf7d]/90 shadow-[0_0_26px_rgba(240,207,125,0.32),0_10px_28px_rgba(0,0,0,0.74)]'
            : 'bg-gradient-to-b from-[#1e1813]/96 to-[#110e0b]/98 border-[#d6b873]/30 shadow-[0_10px_28px_rgba(0,0,0,0.72)]'
        }`}
      >
        <TurnTimerProgressBar
          seatIndex={primaryPlayerIndex}
          className="top-0 left-3.5 right-3.5 h-[2.5px] rounded-full z-20"
        />
        {isMyTurn && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-[9px] left-[12%] right-[12%] h-[11px] hud-turn-ambient-halo"
            style={{
              background:
                'radial-gradient(ellipse 68% 100% at 50% 100%, rgba(246, 214, 128, 0.46) 0%, transparent 82%)',
            }}
          />
        )}
        {isMyTurn && turnCueSeq > 0 && (
          <>
            <span
              key={`mob-port-sheen-${turnCueSeq}`}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[14px] overflow-hidden"
            >
              <span className="hud-turn-sheen-sweep" />
            </span>
            <span
              key={`mob-port-turn-flash-${turnCueSeq}`}
              aria-hidden="true"
              className="pointer-events-none absolute -inset-[2px] rounded-[15px] border border-[#f8df96]/92 hud-turn-dock-flash"
            />
          </>
        )}
        {latestNobleImpact && (
          <span
            key={`mob-dock-port-flash-${latestNobleImpact.id}`}
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[2px] rounded-[15px] border border-[#f5dc92]/90 hud-noble-seat-flash"
          />
        )}
        {latestNobleImpact && (
          <NobleSeatArrivalCallout
            impact={latestNobleImpact}
            positionClass="-top-9 left-3"
          />
        )}
        {/* Row 1: Prestige Crest + Avatar + Identity + 3 Interactive Reserve Pockets */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {/* Prestige Medallion */}
            <div
              key={latestPrestigeImpact ? `mdp-pt-${latestPrestigeImpact.id}` : 'mdp-pt'}
              data-player-noble-target={player.id}
              data-seat-edge="bottom"
              className={`w-[36px] h-[36px] rounded-full border flex flex-col items-center justify-center leading-none tabular-nums shrink-0 ${
                isMyTurn
                  ? 'border-[#f0cf7d]/80 bg-gradient-to-b from-[#3d2d16] to-[#1d150a]'
                  : 'border-[#c8a45d]/45 bg-[#19140f]'
              } ${latestPrestigeImpact ? 'hud-crest-pulse' : ''}`}
            >
              <span className="font-display text-[15px] font-extrabold text-[#fff4ce]">
                {points}
              </span>
              <span className="text-[8px] text-[#baa986]">/{game.winningPoints}</span>
            </div>

            <PlayerAvatar
              playerIndex={primaryPlayerIndex}
              name={player.name}
              active={isMyTurn}
              size={30}
            />

            <div className="flex flex-col min-w-0 leading-none">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-display text-[13px] font-bold text-[#f8f0dc] truncate">
                  {player.name}
                </span>
                {mobileTurnBadge ? (
                  <>
                    <span
                      data-turn-badge="active"
                      className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-[2px] rounded-[4px] border text-[9.5px] font-bold tracking-[0.04em] leading-none ${mobileTurnBadge.className}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-[4px] h-[4px] rotate-45 shrink-0 hud-turn-ambient-halo ${mobileTurnBadge.dotClass}`}
                      />
                      {mobileTurnBadge.label}
                    </span>
                    <TurnTimerBadge seatIndex={primaryPlayerIndex} size="xs" />
                  </>
                ) : !isMyTurn &&
                  game.phase !== 'GAME_OVER' &&
                  activePlayer.id !== player.id ? (
                    <span className="text-[10px] text-[#a99e8a] truncate">
                      等待 {activePlayer.name}
                    </span>
                  ) : null}
              </div>
              <div className="flex items-center gap-2 mt-[4px] text-[10.5px] tabular-nums leading-none">
                <span
                  className={
                    isTokenOver
                      ? 'text-[#e48c98] font-bold'
                      : isTokenWarn
                        ? 'text-[#e2c57a] font-semibold'
                        : 'text-[#cfc5b2]'
                  }
                >
                  筹码 {totalTokens}/{MAX_TOKENS}
                </span>
                {player.nobles.length > 0 && (
                  <AcquiredNoblesMiniStrip nobles={player.nobles} size={15} />
                )}
                {connectionMode === 'remote' && myLatencyMs != null && (
                  <span
                    className={`inline-flex items-center gap-0.5 ${getLatencyToneClass(myLatencyMs)}`}
                  >
                    <Wifi size={10} />
                    {formatLatencyMs(myLatencyMs)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 3 Reserve Card Mini-Pockets */}
          <div className="flex items-center gap-1 shrink-0">{renderReserveSlots()}</div>
        </div>

        {/* Row 2: Even 6-column Gem Bonus Card + Spendable Chip Tray + Wild Gold */}
        <div className="grid grid-cols-6 gap-1.5 w-full">
          {GEM_COLORS.map((color) => {
            const pal = GEM_CHIP_COLORS[color];
            const bonus = bonuses[color];
            const tokens = player.tokens[color];
            return (
              <div
                key={color}
                style={{
                  background: bonus > 0 ? pal.cardBg : 'rgba(15, 12, 10, 0.72)',
                  borderColor: bonus > 0 ? pal.cardBorder : 'rgba(214, 184, 115, 0.16)',
                }}
                className="relative h-[44px] rounded-[7px] border flex flex-col justify-between px-1.5 py-1 overflow-visible"
              >
                <div className="flex items-center justify-between leading-none">
                  <span
                    className={`font-display text-[13.5px] font-extrabold tabular-nums ${
                      bonus > 0 ? 'text-[#fbf3e1]' : 'text-[#6c6558]'
                    }`}
                  >
                    {bonus}
                  </span>
                  <GemCutIcon
                    color={color}
                    size={13}
                    className={bonus > 0 ? '' : 'opacity-55'}
                  />
                </div>
                <div className="flex justify-end">
                  <span
                    style={
                      tokens > 0
                        ? {
                            background: pal.core,
                            color: pal.text,
                            boxShadow: '0 1px 4px rgba(0,0,0,0.65)',
                          }
                        : undefined
                    }
                    className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-extrabold tabular-nums inline-flex items-center justify-center leading-none border ${
                      tokens > 0
                        ? 'border-[#e8ca7e]/65'
                        : 'border-[#7a7162]/28 bg-black/45 text-[#6d6659]'
                    }`}
                  >
                    {tokens}
                  </span>
                </div>
              </div>
            );
          })}

          {/* Wild Gold Bullion Station */}
          <div className="h-[44px] rounded-[7px] border border-[#d6b873]/36 bg-gradient-to-b from-[#2b2112]/90 to-[#18120a]/95 flex flex-col items-center justify-center gap-0.5 tabular-nums">
            <GemCutIcon color="gold" size={14} />
            <span
              className={`font-display text-[12px] font-extrabold leading-none ${
                player.tokens.gold > 0 ? 'text-[#fae095]' : 'text-[#736a5c]'
              }`}
            >
              {player.tokens.gold}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
