import { create } from 'zustand';
import {
  CardTier,
  DevelopmentCard,
  GEM_COLORS,
  GameAction,
  GameEvent,
  GameState,
  GemColor,
  MAX_TOKENS,
  NobleTile,
  PlayerConfig,
  TOKEN_COLORS,
  TokenColor,
  TokenCounts,
  WINNING_POINTS,
  chooseAiAction,
  clampWinningPoints,
  getTotalTokens,
  validateTakeTokens,
} from '../game-core';
import { bgmPlayer } from '../audio/bgmPlayer';
import { soundEngine } from '../audio/soundEngine';
import {
  PeerAudioPref,
  voiceEngine,
} from '../audio/voiceEngine';
import { getCardWorldPos, getNobleWorldPos } from '../scene/layout';
import { GameTransport, LocalTransport } from '../transport/GameTransport';
import {
  RemoteTransport,
  loadStoredOnlineSession,
  saveStoredOnlineSession,
} from '../transport/RemoteTransport';
import {
  INVITE_COOLDOWN_MS,
  OnlineUserInfo,
  RoomInvitePayload,
  RoomSnapshot,
  SeatVoiceState,
  TurnTimerSync,
  UserProfile,
  clampTurnTimeLimitSec,
  normalizeRoomCode,
  validateUsername,
} from '../transport/multiplayerProtocol';
import {
  loadStoredUserProfile,
  saveStoredUserProfile,
  wsGateway,
} from '../transport/WsGateway';

export type InspectedTarget =
  | { kind: 'board'; tier: CardTier; slotIndex: number; card: DevelopmentCard }
  | { kind: 'reserved'; playerIndex: number; card: DevelopmentCard }
  | { kind: 'deck'; tier: CardTier }
  | { kind: 'noble'; noble: NobleTile };

export interface FlyingTokenEffect {
  id: string;
  color: TokenColor;
  from: [number, number, number];
  to: [number, number, number];
  delay: number;
  createdAt: number;
}

export interface CardPurchaseEffect {
  id: string;
  card: DevelopmentCard;
  playerId: string;
  playerIndex: number;
  isHuman: boolean;
  from: [number, number, number];
  to: [number, number, number];
  fromReserved: boolean;
  createdAt: number;
}

export interface NobleVisitEffect {
  id: string;
  noble: NobleTile;
  playerId: string;
  playerName: string;
  /** Visual seat index relative to viewer (0 = bottom dock) */
  playerIndex: number;
  /** Canonical player index in game.players (for exact Renaissance avatar) */
  recipientSeatIndex: number;
  /** True only when the local viewer themselves won this noble (never true for remote opponents) */
  isLocalSelf: boolean;
  isHuman: boolean;
  from: [number, number, number];
  to: [number, number, number];
  /** Stagger delay when triggered immediately after a card purchase on the same turn */
  startDelayMs: number;
  /** Ordered noble IDs immediately prior to departure so remaining tiles hold position during lift-off */
  prevNobleIds: string[];
  /** Paired DockImpactEvent ID so clock rebasing keeps 3D flight + seat arrival 100% locked in sync */
  impactId?: string;
  /** True when spawned while the browser tab was hidden; waits to launch cleanly on tab return */
  pendingReveal?: boolean;
  /** Original wall-clock arrival time (caps stale pending reveals at 25s) */
  queuedAt: number;
  createdAt: number;
}

export interface DockImpactEvent {
  id: string;
  kind: 'card' | 'noble';
  playerId: string;
  bonus?: GemColor;
  points: number;
  nobleId?: string;
  nobleName?: string;
  /** True while waiting for a backgrounded tab to become visible before playing */
  pendingReveal?: boolean;
  queuedAt?: number;
  triggerAt: number;
  createdAt: number;
}

export const CARD_PURCHASE_FLIGHT_MS = 860;
export const CARD_PURCHASE_IMPACT_DELAY_MS = 620;
export const NOBLE_VISIT_STAGGER_AFTER_CARD_MS = 420;
export const NOBLE_VISIT_FLIGHT_MS = 2050;
export const NOBLE_VISIT_IMPACT_DELAY_MS = 1820;
const NOBLE_PENDING_REVEAL_MAX_AGE_MS = 25_000;

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden === true;
}

function isFlyingTokenActive(
  f: FlyingTokenEffect,
  now: number,
  scale: number,
): boolean {
  return (now - f.createdAt) * scale < 1400;
}

function isCardEffectActive(
  c: CardPurchaseEffect,
  now: number,
  scale: number,
): boolean {
  return (now - c.createdAt) * scale < CARD_PURCHASE_FLIGHT_MS + 750;
}

function isNobleEffectActive(
  n: NobleVisitEffect,
  now: number,
  scale: number,
): boolean {
  if (n.pendingReveal) {
    return now - n.queuedAt < NOBLE_PENDING_REVEAL_MAX_AGE_MS;
  }
  return (
    (now - n.createdAt) * scale <
    n.startDelayMs + NOBLE_VISIT_FLIGHT_MS + 950
  );
}

function isDockImpactActive(
  d: DockImpactEvent,
  now: number,
  scale: number,
): boolean {
  if (d.pendingReveal) {
    return now - (d.queuedAt ?? d.createdAt) < NOBLE_PENDING_REVEAL_MAX_AGE_MS;
  }
  return (
    (now - d.createdAt) * scale <
    Math.max(0, d.triggerAt - d.createdAt) + 2100
  );
}

export type CameraPreset = 'classic' | 'top' | 'dramatic';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'gold' | 'error';
}

export const DEFAULT_PLAYERS: PlayerConfig[] = [
  { id: 'p1', name: '你', type: 'human' },
  { id: 'ai-1', name: '美第奇商匠', type: 'ai' },
  { id: 'ai-2', name: '威尼斯珠宝商', type: 'ai' },
];

/** Canonical 3D world coordinates for token stacks in the widened right bank alcove */
export function getBankTokenWorldPos(color: TokenColor): [number, number, number] {
  const index = TOKEN_COLORS.indexOf(color);
  // Placed cleanly along the widened right bank column
  const z = -2.45 + index * 0.98;
  return [4.82, 0.25, z];
}

/** Approximate 3D anchor toward each player's tabletop seat (Bottom / Left / Top / Right) */
export function getPlayerTrayWorldPos(
  playerIndex: number,
  playerCount: number,
): [number, number, number] {
  if (playerIndex === 0) return [0.0, 0.3, 4.4];
  if (playerCount === 2) return [0.0, 0.3, -4.4];
  if (playerCount === 3) {
    return playerIndex === 1 ? [-7.0, 0.3, -0.1] : [7.0, 0.3, -0.1];
  }
  const slots: [number, number, number][] = [
    [0.0, 0.3, 4.4],
    [-7.0, 0.3, -0.1],
    [0.0, 0.3, -4.4],
    [7.0, 0.3, -0.1],
  ];
  return slots[playerIndex] ?? [0.0, 0.3, -4.4];
}

/** World anchor for a specific gem mine column on the bottom PlayerDock (index 0) or opponent seat */
export function getPlayerGemSlotWorldPos(
  playerIndex: number,
  playerCount: number,
  color: GemColor,
): [number, number, number] {
  if (playerIndex === 0) {
    const slotX: Record<GemColor, number> = {
      white: -1.42,
      blue: -0.72,
      green: -0.02,
      red: 0.68,
      black: 1.38,
    };
    return [slotX[color], 0.34, 4.55];
  }
  return getPlayerTrayWorldPos(playerIndex, playerCount);
}

/** World anchor for a player's Prestige Shield (protruding left crest on bottom dock, or opponent seat) */
export function getPlayerPrestigeWorldPos(
  playerIndex: number,
  playerCount: number,
): [number, number, number] {
  if (playerIndex === 0) {
    return [-2.95, 0.36, 4.55];
  }
  return getPlayerTrayWorldPos(playerIndex, playerCount);
}

let flyCounter = 0;
let cardVfxCounter = 0;
let nobleVfxCounter = 0;
let impactCounter = 0;
let toastCounter = 0;

function toVisualSeatIndex(
  playerIndex: number,
  primarySeatIndex: number,
  playerCount: number,
): number {
  if (playerCount <= 0 || playerIndex < 0) return 0;
  return (playerIndex - primarySeatIndex + playerCount) % playerCount;
}

function spawnCelebrationEffectsForEvents(
  prevState: GameState,
  nextState: GameState,
  events: GameEvent[],
  primarySeatIndex: number,
  isLocalMultiHuman: boolean,
  vfxTimeScale: number,
): {
  cardEffects: CardPurchaseEffect[];
  nobleEffects: NobleVisitEffect[];
  impacts: DockImpactEvent[];
} {
  const cardEffects: CardPurchaseEffect[] = [];
  const nobleEffects: NobleVisitEffect[] = [];
  const impacts: DockImpactEvent[] = [];
  const now = performance.now();
  const scale = Math.max(0.05, vfxTimeScale);
  const hiddenNow = isDocumentHidden();
  const hasCardPurchase = events.some((e) => e.type === 'CARD_PURCHASED');

  for (const ev of events) {
    if (ev.type === 'CARD_PURCHASED') {
      const pIdx = nextState.players.findIndex((p) => p.id === ev.playerId);
      const visualIdx = toVisualSeatIndex(
        pIdx,
        primarySeatIndex,
        nextState.players.length,
      );
      const player = nextState.players[pIdx];
      const isHuman = player?.type === 'human';
      const from: [number, number, number] =
        !ev.fromReserved && ev.slotIndex !== undefined
          ? getCardWorldPos(ev.card.tier, ev.slotIndex)
          : visualIdx === 0
            ? [2.75, 0.32, 4.25]
            : getPlayerTrayWorldPos(visualIdx, nextState.players.length);
      const to = getPlayerGemSlotWorldPos(
        visualIdx,
        nextState.players.length,
        ev.card.bonus,
      );

      cardEffects.push({
        id: `card-vfx-${++cardVfxCounter}`,
        card: ev.card,
        playerId: ev.playerId,
        playerIndex: visualIdx,
        isHuman,
        from,
        to,
        fromReserved: ev.fromReserved,
        createdAt: now,
      });

      impacts.push({
        id: `impact-${++impactCounter}`,
        kind: 'card',
        playerId: ev.playerId,
        bonus: ev.card.bonus,
        points: ev.card.points,
        triggerAt: now + CARD_PURCHASE_IMPACT_DELAY_MS / scale,
        createdAt: now,
      });
    } else if (ev.type === 'NOBLE_VISITED') {
      const pIdx = nextState.players.findIndex((p) => p.id === ev.playerId);
      const visualIdx = toVisualSeatIndex(
        pIdx,
        primarySeatIndex,
        nextState.players.length,
      );
      const player = nextState.players[pIdx];
      const isHuman = player?.type === 'human';
      // Only treat as "your own guild" when the local viewer won AND isn't sharing one screen
      const isLocalSelf = visualIdx === 0 && !isLocalMultiHuman;
      const prevIdx = prevState.nobles.findIndex((n) => n.id === ev.noble.id);
      const from: [number, number, number] =
        prevIdx >= 0
          ? getNobleWorldPos(prevIdx, prevState.nobles.length)
          : [0, 0.04, -3.02];
      const to = getPlayerPrestigeWorldPos(visualIdx, nextState.players.length);
      const startDelayMs =
        hasCardPurchase && !hiddenNow ? NOBLE_VISIT_STAGGER_AFTER_CARD_MS : 0;
      const impactId = `impact-${++impactCounter}`;

      nobleEffects.push({
        id: `noble-vfx-${++nobleVfxCounter}`,
        noble: ev.noble,
        playerId: ev.playerId,
        playerName: player?.name ?? '玩家',
        playerIndex: visualIdx,
        recipientSeatIndex: pIdx >= 0 ? pIdx : 0,
        isLocalSelf,
        isHuman,
        from,
        to,
        startDelayMs,
        prevNobleIds: prevState.nobles.map((n) => n.id),
        impactId,
        pendingReveal: hiddenNow,
        queuedAt: now,
        createdAt: now,
      });

      impacts.push({
        id: impactId,
        kind: 'noble',
        playerId: ev.playerId,
        points: ev.noble.points,
        nobleId: ev.noble.id,
        nobleName: ev.noble.name,
        pendingReveal: hiddenNow,
        queuedAt: now,
        triggerAt: now + (startDelayMs + NOBLE_VISIT_IMPACT_DELAY_MS) / scale,
        createdAt: now,
      });
    }
  }

  return { cardEffects, nobleEffects, impacts };
}

function spawnFlyingEffectsForEvents(
  state: GameState,
  events: GameEvent[],
  primarySeatIndex: number,
): FlyingTokenEffect[] {
  const effects: FlyingTokenEffect[] = [];
  const now = performance.now();

  for (const ev of events) {
    if (ev.type === 'TOKENS_TAKEN') {
      const pIdx = state.players.findIndex((p) => p.id === ev.playerId);
      const visualIdx = toVisualSeatIndex(
        pIdx,
        primarySeatIndex,
        state.players.length,
      );
      const dest = getPlayerTrayWorldPos(visualIdx, state.players.length);
      let idx = 0;
      for (const c of TOKEN_COLORS) {
        const count = ev.tokens[c] ?? 0;
        for (let k = 0; k < count; k++) {
          effects.push({
            id: `fly-${++flyCounter}`,
            color: c,
            from: getBankTokenWorldPos(c),
            to: [dest[0] + (idx - 1) * 0.4, dest[1], dest[2]],
            delay: idx * 0.075,
            createdAt: now,
          });
          idx++;
        }
      }
    } else if (ev.type === 'TOKENS_DISCARDED') {
      const pIdx = state.players.findIndex((p) => p.id === ev.playerId);
      const visualIdx = toVisualSeatIndex(
        pIdx,
        primarySeatIndex,
        state.players.length,
      );
      const src = getPlayerTrayWorldPos(visualIdx, state.players.length);
      let idx = 0;
      for (const c of TOKEN_COLORS) {
        const count = ev.tokens[c] ?? 0;
        for (let k = 0; k < count; k++) {
          effects.push({
            id: `fly-${++flyCounter}`,
            color: c,
            from: src,
            to: getBankTokenWorldPos(c),
            delay: idx * 0.06,
            createdAt: now,
          });
          idx++;
        }
      }
    } else if (ev.type === 'CARD_PURCHASED') {
      const pIdx = state.players.findIndex((p) => p.id === ev.playerId);
      const visualIdx = toVisualSeatIndex(
        pIdx,
        primarySeatIndex,
        state.players.length,
      );
      const src = getPlayerTrayWorldPos(visualIdx, state.players.length);
      let idx = 0;
      for (const c of TOKEN_COLORS) {
        const count = ev.paid[c] ?? 0;
        for (let k = 0; k < Math.min(count, 4); k++) {
          effects.push({
            id: `fly-${++flyCounter}`,
            color: c,
            from: src,
            to: getBankTokenWorldPos(c),
            delay: idx * 0.045,
            createdAt: now,
          });
          idx++;
        }
      }
    } else if (ev.type === 'CARD_RESERVED' && ev.receivedGold) {
      const pIdx = state.players.findIndex((p) => p.id === ev.playerId);
      const visualIdx = toVisualSeatIndex(
        pIdx,
        primarySeatIndex,
        state.players.length,
      );
      const dest = getPlayerTrayWorldPos(visualIdx, state.players.length);
      effects.push({
        id: `fly-${++flyCounter}`,
        color: 'gold',
        from: getBankTokenWorldPos('gold'),
        to: dest,
        delay: 0.05,
        createdAt: now,
      });
    }
  }

  return effects;
}

function playAudioForEvents(events: GameEvent[]): void {
  for (const ev of events) {
    switch (ev.type) {
      case 'TOKENS_TAKEN':
        soundEngine.playChipsTake(getTotalTokens(ev.tokens));
        break;
      case 'TOKENS_DISCARDED':
        soundEngine.playChipsTake(getTotalTokens(ev.tokens));
        break;
      case 'CARD_PURCHASED':
        soundEngine.playCardPurchase(ev.card.points);
        break;
      case 'CARD_RESERVED':
        soundEngine.playReserve(ev.receivedGold);
        break;
      case 'NOBLE_VISITED':
        soundEngine.playNobleVisit();
        break;
      case 'GAME_FINISHED':
        soundEngine.playVictory();
        break;
      default:
        break;
    }
  }
}

const AUDIO_PREFS_KEY = 'splendor-audio-prefs-v1';

interface StoredAudioPrefs {
  bgmVolume: number;
  sfxVolume: number;
  bgmEnabled: boolean;
  muted: boolean;
}

function loadAudioPrefs(): StoredAudioPrefs {
  const defaults: StoredAudioPrefs = {
    bgmVolume: 0.55,
    sfxVolume: 0.8,
    bgmEnabled: true,
    muted: false,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<StoredAudioPrefs>;
    const clamp01 = (v: unknown, fb: number) =>
      typeof v === 'number' && Number.isFinite(v)
        ? Math.max(0, Math.min(1, v))
        : fb;
    return {
      bgmVolume: clamp01(parsed.bgmVolume, defaults.bgmVolume),
      sfxVolume: clamp01(parsed.sfxVolume, defaults.sfxVolume),
      bgmEnabled:
        typeof parsed.bgmEnabled === 'boolean'
          ? parsed.bgmEnabled
          : defaults.bgmEnabled,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : defaults.muted,
    };
  } catch {
    return defaults;
  }
}

function saveAudioPrefs(prefs: StoredAudioPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function applyAudioEngines(prefs: StoredAudioPrefs): void {
  soundEngine.setSfxVolume(prefs.sfxVolume);
  soundEngine.setMuted(prefs.muted);

  bgmPlayer.setVolume(prefs.bgmVolume);
}

const initialAudioPrefs = loadAudioPrefs();
applyAudioEngines(initialAudioPrefs);
if (!initialAudioPrefs.bgmEnabled) {
  bgmPlayer.pause();
}

export type OnlineStatus = 'idle' | 'connecting' | 'lobby' | 'playing' | 'error';

export interface StartLocalGameOptions {
  winningPoints?: number;
  passHandoff?: boolean;
  turnTimeLimitSec?: number | null;
}

export interface ActiveTurnTimer {
  limitMs: number;
  /** Local monotonic `performance.now()` deadline (immune to client/server wall-clock skew) */
  deadlinePerfMs: number;
  seatIndex: number;
  seq: number;
}

function toActiveTurnTimer(
  sync: TurnTimerSync | null | undefined,
): ActiveTurnTimer | null {
  if (!sync) return null;
  return {
    limitMs: sync.limitMs,
    deadlinePerfMs: performance.now() + Math.max(0, sync.remainingMs),
    seatIndex: sync.seatIndex,
    seq: sync.seq,
  };
}

export type AppScreen = 'hall' | 'playing';
export type UserAuthStatus = 'loading' | 'needs_name' | 'ready' | 'offline';

export interface ActiveIncomingInvite extends RoomInvitePayload {
  receivedAtPerfMs: number;
  expiresAtPerfMs: number;
}

export interface UsernameCheckState {
  username: string;
  available: boolean;
  reason?: string;
}

export interface GameStoreState {
  appScreen: AppScreen;
  wsConnected: boolean;
  userProfile: UserProfile | null;
  authStatus: UserAuthStatus;
  userError: string | null;
  usernameCheck: UsernameCheckState | null;
  onlineUsers: OnlineUserInfo[];
  incomingInvites: ActiveIncomingInvite[];
  sentInviteCooldowns: Record<string, number>;
  showOnlineUsersPanel: boolean;
  localSetupSubMode: 'solo' | 'pass';
  transport: GameTransport;
  connectionMode: 'local' | 'remote';
  onlineStatus: OnlineStatus;
  onlineError: string | null;
  room: RoomSnapshot | null;
  localPlayerId: string | null;
  localSeatIndex: number | null;
  localRttMs: number | null;
  roomLatencies: Record<string, number | null>;
  /** Lightweight server-relayed WebSocket binary voice chat state */
  voiceJoined: boolean;
  voiceSelfMuted: boolean;
  voiceListenOnly: boolean;
  voiceAudioSuspended: boolean;
  voiceError: string | null;
  voiceSpeakingIds: Record<string, boolean>;
  voiceConnectedPeerIds: Record<string, boolean>;
  voicePeerStates: Record<string, SeatVoiceState>;
  voicePeerPrefs: Record<string, PeerAudioPref>;
  voiceAutoMutedIds: Record<string, 'same-device' | 'howling'>;
  pendingInviteCode: string | null;
  /** Local pass-and-play (same-device multi-human) handoff settings & active curtain */
  localPassHandoffEnabled: boolean;
  localTurnTimeLimitSec: number | null;
  turnTimer: ActiveTurnTimer | null;
  pendingHandoffPlayerIndex: number | null;
  lastConfirmedHumanIndex: number | null;
  game: GameState;
  dealBatchId: number;
  stagedTokens: Partial<Record<GemColor, number>>;
  discardDraft: Partial<TokenCounts>;
  inspected: InspectedTarget | null;
  inspectedPlayerId: string | null;
  flyingTokens: FlyingTokenEffect[];
  cardPurchaseEffects: CardPurchaseEffect[];
  nobleVisitEffects: NobleVisitEffect[];
  dockImpacts: DockImpactEvent[];
  /** Increments strictly on fresh transitions into the local player's turn (drives sound + golden rim/dock cue) */
  turnCueSeq: number;
  turnCueLabel: string;
  turnCueAt: number;
  pendingTurnCueReveal: boolean;
  vfxTimeScale: number;
  bgmVolume: number;
  sfxVolume: number;
  muted: boolean;
  bgmEnabled: boolean;
  bgmPlaying: boolean;
  cameraPreset: CameraPreset;
  showSetupModal: boolean;
  setupModalTab: 'local' | 'online';
  showRulesModal: boolean;
  toast: ToastMessage | null;

  // Actions
  initPresence: () => void;
  registerUser: (username: string) => void;
  checkUsername: (username: string) => void;
  renameUser: (username: string) => void;
  clearUserError: () => void;
  setShowOnlineUsersPanel: (open: boolean) => void;
  inviteOnlineUser: (
    targetUserId: string,
    options?: { winningPoints?: number; turnTimeLimitSec?: number | null },
  ) => void;
  respondToInvite: (inviteId: string, accept: boolean) => void;
  dismissInvite: (inviteId: string) => void;
  returnToMainHall: () => void;
  openSetupForMode: (
    tab: 'local' | 'online',
    localSubMode?: 'solo' | 'pass',
  ) => void;
  startNewGame: (players: PlayerConfig[], options?: StartLocalGameOptions) => void;
  setLocalPassHandoffEnabled: (enabled: boolean) => void;
  confirmLocalHandoff: () => void;
  createOnlineRoom: (
    name: string,
    winningPoints?: number,
    turnTimeLimitSec?: number | null,
  ) => void;
  joinOnlineRoom: (roomCode: string, name: string, seatToken?: string) => void;
  updateOnlineRoomSettings: (settings: {
    winningPoints?: number;
    turnTimeLimitSec?: number | null;
  }) => void;
  renameOnlineSeat: (name: string) => void;
  addOnlineAiSeat: () => void;
  removeOnlineSeat: (seatIndex: number) => void;
  startOnlineGame: () => void;
  rematchOnlineGame: () => void;
  leaveOnlineRoom: () => void;
  clearOnlineError: () => void;
  joinVoice: () => Promise<void>;
  leaveVoice: () => void;
  toggleVoiceSelfMute: () => Promise<void>;
  resumeVoiceAudio: () => Promise<void>;
  setPeerVoiceVolume: (playerId: string, volume: number) => void;
  togglePeerVoiceMuted: (playerId: string) => void;
  toggleStageToken: (color: GemColor) => void;
  removeStagedToken: (color: GemColor) => void;
  clearStagedTokens: () => void;
  confirmStagedTokens: () => void;
  toggleDiscardToken: (color: TokenColor, delta: 1 | -1) => void;
  confirmDiscardTokens: () => void;
  inspectTarget: (target: InspectedTarget | null) => void;
  inspectPlayer: (playerId: string | null) => void;
  buyBoardCard: (tier: CardTier, slotIndex: number) => void;
  buyReservedCard: (cardId: string) => void;
  reserveBoardCard: (tier: CardTier, slotIndex: number) => void;
  reserveDeckCard: (tier: CardTier) => void;
  chooseNoble: (nobleId: string) => void;
  passTurn: () => void;
  setBgmVolume: (volume: number) => void;
  setSfxVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  toggleBgm: () => void;
  setBgmPlaying: (playing: boolean) => void;
  cycleCameraPreset: () => void;
  setShowSetupModal: (open: boolean, tab?: 'local' | 'online') => void;
  setShowRulesModal: (open: boolean) => void;
  showToast: (text: string, tone?: ToastMessage['tone']) => void;
  pruneExpiredFlyingTokens: () => void;
  pruneExpiredCelebrations: () => void;
  resumePendingNobleVisuals: () => void;
  rebaseNobleEffectClock: (effectId: string, visibleStartAt: number) => void;
}

export function selectIsLocalPassAndPlay(
  s: Pick<GameStoreState, 'connectionMode' | 'game'>,
): boolean {
  if (s.connectionMode !== 'local') return false;
  let humans = 0;
  for (const p of s.game.players) {
    if (p.type === 'human') humans += 1;
  }
  return humans >= 2;
}

/**
 * Anchors the bottom PlayerDock to the local player's seat in online multiplayer,
 * keeps the outgoing human anchored during local pass-and-play handoff until the next player
 * confirms seat ownership, or follows the active human in local play.
 */
export function selectPrimaryPlayerIndex(
  s: Pick<
    GameStoreState,
    | 'connectionMode'
    | 'localSeatIndex'
    | 'localPassHandoffEnabled'
    | 'lastConfirmedHumanIndex'
    | 'game'
  >,
): number {
  if (
    s.connectionMode === 'remote' &&
    s.localSeatIndex !== null &&
    s.localSeatIndex >= 0 &&
    s.localSeatIndex < s.game.players.length
  ) {
    return s.localSeatIndex;
  }
  const { players, currentPlayerIndex } = s.game;
  if (
    s.localPassHandoffEnabled &&
    selectIsLocalPassAndPlay(s) &&
    s.lastConfirmedHumanIndex !== null &&
    s.lastConfirmedHumanIndex >= 0 &&
    s.lastConfirmedHumanIndex < players.length
  ) {
    return s.lastConfirmedHumanIndex;
  }
  if (players[currentPlayerIndex]?.type === 'human') {
    return currentPlayerIndex;
  }
  const firstHuman = players.findIndex((p) => p.type === 'human');
  return firstHuman >= 0 ? firstHuman : 0;
}

/**
 * Returns true strictly when the local user owns the active turn and may dispatch game actions.
 */
export function selectCanLocalHumanAct(
  s: Pick<
    GameStoreState,
    | 'appScreen'
    | 'connectionMode'
    | 'onlineStatus'
    | 'localSeatIndex'
    | 'localPassHandoffEnabled'
    | 'pendingHandoffPlayerIndex'
    | 'lastConfirmedHumanIndex'
    | 'game'
  >,
): boolean {
  if (s.appScreen !== 'playing') return false;
  if (s.game.phase === 'GAME_OVER') return false;
  const current = s.game.players[s.game.currentPlayerIndex];
  if (!current || current.type !== 'human') return false;
  if (s.connectionMode === 'remote') {
    return (
      s.onlineStatus === 'playing' &&
      s.localSeatIndex !== null &&
      s.game.currentPlayerIndex === s.localSeatIndex
    );
  }
  if (s.pendingHandoffPlayerIndex !== null) {
    return false;
  }
  if (
    s.localPassHandoffEnabled &&
    selectIsLocalPassAndPlay(s) &&
    s.lastConfirmedHumanIndex !== null &&
    s.game.currentPlayerIndex !== s.lastConfirmedHumanIndex
  ) {
    return false;
  }
  return true;
}

function syncRoomUrlParam(roomCode: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (roomCode) {
      url.searchParams.set('room', roomCode);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Ignore history restrictions
  }
}

function readInitialInviteCode(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('room');
  const code = raw ? normalizeRoomCode(raw) : '';
  return code.length >= 4 ? code : null;
}

function isSameInspectedTarget(
  a: InspectedTarget | null,
  b: InspectedTarget | null,
): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'board' && b.kind === 'board') {
    return (
      a.card.id === b.card.id &&
      a.tier === b.tier &&
      a.slotIndex === b.slotIndex
    );
  }
  if (a.kind === 'reserved' && b.kind === 'reserved') {
    return a.card.id === b.card.id && a.playerIndex === b.playerIndex;
  }
  if (a.kind === 'deck' && b.kind === 'deck') {
    return a.tier === b.tier;
  }
  if (a.kind === 'noble' && b.kind === 'noble') {
    return a.noble.id === b.noble.id;
  }
  return false;
}

const initialTransport = new LocalTransport({ players: DEFAULT_PLAYERS });
const initialInviteCode = readInitialInviteCode();
const initialStoredSession = loadStoredOnlineSession();
const initialStoredUser = loadStoredUserProfile();
const shouldAutoReconnectOnBoot = Boolean(
  initialStoredSession &&
    (!initialInviteCode || initialStoredSession.roomCode === initialInviteCode),
);

export const useGameStore = create<GameStoreState>((set, get) => {
  let presenceInitialized = false;
  let bootAutoJoinAttempted = false;
  let silentReconnectInFlight = false;
  let handoffTimer: ReturnType<typeof setTimeout> | null = null;
  let turnCueSoundTimer: ReturnType<typeof setTimeout> | null = null;
  let localTurnTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
  const inviteExpiryTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const clearHandoffTimer = () => {
    if (handoffTimer !== null) {
      clearTimeout(handoffTimer);
      handoffTimer = null;
    }
  };

  const clearTurnCueSoundTimer = () => {
    if (turnCueSoundTimer !== null) {
      clearTimeout(turnCueSoundTimer);
      turnCueSoundTimer = null;
    }
  };

  const clearLocalTurnTimer = () => {
    if (localTurnTimeoutHandle !== null) {
      clearTimeout(localTurnTimeoutHandle);
      localTurnTimeoutHandle = null;
    }
  };

  /** Runs local-mode thinking countdown (for solo or local pass-and-play when enabled) */
  const scheduleLocalTurnTimer = (
    nextState: GameState,
    limitSec: number | null,
    options?: {
      pausedForHandoff?: boolean;
      preserveGraceMs?: number | null;
      fastAutoFollowUp?: boolean;
    },
  ): ActiveTurnTimer | null => {
    clearLocalTurnTimer();
    if (
      limitSec === null ||
      options?.pausedForHandoff ||
      nextState.phase === 'GAME_OVER'
    ) {
      return null;
    }
    const active = nextState.players[nextState.currentPlayerIndex];
    if (!active || active.type !== 'human') return null;

    const fullLimitMs = limitSec * 1000;
    const graceMs = options?.preserveGraceMs;
    const durationMs = options?.fastAutoFollowUp
      ? 450
      : graceMs !== undefined && graceMs !== null
        ? Math.min(fullLimitMs, Math.max(graceMs, Math.min(fullLimitMs, 15_000)))
        : fullLimitMs;

    const expectedSeq = nextState.seq;
    const timedOutSeat = nextState.currentPlayerIndex;
    const timedOutName = active.name;
    localTurnTimeoutHandle = setTimeout(() => {
      localTurnTimeoutHandle = null;
      const latest = get();
      if (
        latest.connectionMode !== 'local' ||
        latest.pendingHandoffPlayerIndex !== null ||
        latest.game.seq !== expectedSeq ||
        latest.game.phase === 'GAME_OVER'
      ) {
        return;
      }
      const curPlayer = latest.game.players[latest.game.currentPlayerIndex];
      if (!curPlayer || curPlayer.type !== 'human') return;

      if (!options?.fastAutoFollowUp) {
        soundEngine.playTurnTimeout();
        latest.showToast(`${timedOutName} 思考超时，系统已自动代为行动`, 'error');
      }
      const autoAction = chooseAiAction(latest.game);
      try {
        latest.transport.dispatch(autoAction);
        const after = get();
        if (
          after.connectionMode === 'local' &&
          after.game.phase !== 'GAME_OVER' &&
          after.game.currentPlayerIndex === timedOutSeat
        ) {
          scheduleLocalTurnTimer(after.game, after.localTurnTimeLimitSec, {
            fastAutoFollowUp: true,
          });
        }
      } catch {
        // Ignore if state changed concurrently
      }
    }, durationMs);

    if (options?.fastAutoFollowUp) {
      return null;
    }
    return {
      limitMs: fullLimitMs,
      deadlinePerfMs: performance.now() + durationMs,
      seatIndex: nextState.currentPlayerIndex,
      seq: nextState.seq,
    };
  };

  const scheduleYourTurnSound = (delayMs: number, expectedSeq: number) => {
    clearTurnCueSoundTimer();
    turnCueSoundTimer = setTimeout(() => {
      turnCueSoundTimer = null;
      const latest = get();
      if (
        latest.game.seq === expectedSeq &&
        latest.game.phase !== 'GAME_OVER' &&
        selectCanLocalHumanAct(latest)
      ) {
        soundEngine.playYourTurn();
      }
    }, delayMs);
  };

  const handleStateUpdate = (nextState: GameState) => {
    const cur = get();
    const prevState = cur.game;

    // Fresh match or rematch broadcast from remote server
    if (cur.connectionMode === 'remote' && nextState.seq === 0) {
      clearHandoffTimer();
      clearTurnCueSoundTimer();
      clearLocalTurnTimer();
      soundEngine.playCardTap();
      const myPlayerId =
        cur.localPlayerId ??
        (cur.room && cur.localSeatIndex !== null
          ? cur.room.seats[cur.localSeatIndex]?.playerId ?? null
          : null);
      const matchedSeatIdx = myPlayerId
        ? nextState.players.findIndex((p) => p.id === myPlayerId)
        : -1;
      const resolvedSeatIndex =
        matchedSeatIdx >= 0 ? matchedSeatIdx : cur.localSeatIndex;
      const startsAsMyTurn =
        resolvedSeatIndex !== null &&
        resolvedSeatIndex >= 0 &&
        nextState.currentPlayerIndex === resolvedSeatIndex &&
        nextState.players[resolvedSeatIndex]?.type === 'human';
      const hiddenNow = isDocumentHidden();
      const now = performance.now();
      const syncedTimer =
        cur.turnTimer && cur.turnTimer.seq === nextState.seq
          ? cur.turnTimer
          : toActiveTurnTimer(cur.room?.turnTimer);
      set({
        appScreen: 'playing',
        game: nextState,
        localSeatIndex: resolvedSeatIndex,
        turnTimer: syncedTimer,
        onlineStatus: 'playing',
        onlineError: null,
        pendingHandoffPlayerIndex: null,
        dealBatchId: cur.dealBatchId + 1,
        stagedTokens: {},
        discardDraft: {},
        inspected: null,
        flyingTokens: [],
        cardPurchaseEffects: [],
        nobleVisitEffects: [],
        dockImpacts: [],
        turnCueSeq: startsAsMyTurn && !hiddenNow ? cur.turnCueSeq + 1 : cur.turnCueSeq,
        turnCueLabel: '轮到你了',
        turnCueAt: startsAsMyTurn && !hiddenNow ? now : cur.turnCueAt,
        pendingTurnCueReveal: startsAsMyTurn && hiddenNow,
        showSetupModal: false,
        showOnlineUsersPanel: false,
      });
      const firstPlayer = nextState.players[0];
      if (startsAsMyTurn) {
        get().showToast('席位已随机打乱，你抽中先手（第 1 位行动）！', 'gold');
        scheduleYourTurnSound(260, nextState.seq);
      } else if (
        resolvedSeatIndex !== null &&
        resolvedSeatIndex >= 0 &&
        firstPlayer
      ) {
        get().showToast(
          `席位已随机打乱：${firstPlayer.name} 先手，你是第 ${resolvedSeatIndex + 1} 位行动`,
          'info',
        );
      }
      return;
    }

    const isLocalMultiHuman =
      cur.connectionMode === 'local' &&
      nextState.players.filter((p) => p.type === 'human').length >= 2;
    const primarySeat = selectPrimaryPlayerIndex({
      connectionMode: cur.connectionMode,
      localSeatIndex: cur.localSeatIndex,
      localPassHandoffEnabled: cur.localPassHandoffEnabled,
      lastConfirmedHumanIndex: cur.lastConfirmedHumanIndex,
      game: nextState,
    });
    const newEffects = spawnFlyingEffectsForEvents(
      nextState,
      nextState.lastEvents,
      primarySeat,
    );
    const { cardEffects, nobleEffects, impacts } = spawnCelebrationEffectsForEvents(
      prevState,
      nextState,
      nextState.lastEvents,
      primarySeat,
      isLocalMultiHuman,
      cur.vfxTimeScale,
    );
    playAudioForEvents(nextState.lastEvents);

    let toastText: string | null = null;
    const finalEv = nextState.lastEvents.find(
      (e) => e.type === 'FINAL_ROUND_TRIGGERED',
    );

    if (finalEv && finalEv.type === 'FINAL_ROUND_TRIGGERED') {
      const p = nextState.players.find((pl) => pl.id === finalEv.playerId);
      toastText = `${p?.name ?? '玩家'} 达成 ${nextState.winningPoints} 声望，进入最后一轮！`;
    }

    // Check if local pass-and-play needs a turn handoff curtain to the next human player
    const isPassAndPlay =
      cur.connectionMode === 'local' &&
      cur.localPassHandoffEnabled &&
      nextState.players.filter((p) => p.type === 'human').length >= 2;
    const nextIdx = nextState.currentPlayerIndex;
    const nextPlayer = nextState.players[nextIdx];
    const shouldTriggerHandoff =
      isPassAndPlay &&
      nextState.phase !== 'GAME_OVER' &&
      nextPlayer?.type === 'human' &&
      cur.lastConfirmedHumanIndex !== null &&
      nextIdx !== cur.lastConfirmedHumanIndex;

    let nextConfirmedHuman = cur.lastConfirmedHumanIndex;
    if (cur.connectionMode === 'local' && nextPlayer?.type === 'human') {
      if (!isPassAndPlay || nextConfirmedHuman === null) {
        nextConfirmedHuman = nextIdx;
      }
    }

    const prevCanLocalAct = selectCanLocalHumanAct(cur);
    const nextPendingHandoff =
      nextState.phase === 'GAME_OVER' ? null : cur.pendingHandoffPlayerIndex;
    const nextCanLocalAct = selectCanLocalHumanAct({
      appScreen: cur.appScreen,
      connectionMode: cur.connectionMode,
      onlineStatus: cur.connectionMode === 'remote' ? 'playing' : cur.onlineStatus,
      localSeatIndex: cur.localSeatIndex,
      localPassHandoffEnabled: cur.localPassHandoffEnabled,
      pendingHandoffPlayerIndex: nextPendingHandoff,
      lastConfirmedHumanIndex: nextConfirmedHuman,
      game: nextState,
    });
    const enteredMyTurn =
      nextCanLocalAct &&
      !shouldTriggerHandoff &&
      (!prevCanLocalAct ||
        prevState.currentPlayerIndex !== nextState.currentPlayerIndex);
    const hiddenForTurnCue = isDocumentHidden();
    const turnCueLabel =
      isLocalMultiHuman && nextPlayer ? `轮到 ${nextPlayer.name}` : '轮到你了';
    const hasOpponentNobleNow = nobleEffects.some((n) => !n.isLocalSelf);

    let nextLocalTurnTimer: ActiveTurnTimer | null | undefined = undefined;
    if (cur.connectionMode === 'local') {
      const samePlayerSubphase =
        nextState.phase !== 'GAME_OVER' &&
        prevState.currentPlayerIndex === nextState.currentPlayerIndex;
      const prevRem =
        samePlayerSubphase && cur.turnTimer
          ? Math.max(0, cur.turnTimer.deadlinePerfMs - performance.now())
          : null;
      nextLocalTurnTimer = scheduleLocalTurnTimer(
        nextState,
        cur.localTurnTimeLimitSec,
        {
          pausedForHandoff: shouldTriggerHandoff,
          preserveGraceMs: prevRem,
        },
      );
    }

    set((prev) => {
      let nextInspected: InspectedTarget | null = null;
      if (
        prev.inspected &&
        nextState.phase !== 'GAME_OVER' &&
        !shouldTriggerHandoff
      ) {
        if (prev.inspected.kind === 'reserved') {
          const prevReserved = prev.inspected;
          const owner = nextState.players[prevReserved.playerIndex];
          const matchingCard = owner?.reserved.find(
            (c) => c.id === prevReserved.card.id,
          );
          if (matchingCard) {
            nextInspected = {
              kind: 'reserved',
              playerIndex: prevReserved.playerIndex,
              card: matchingCard,
            };
          }
        } else if (prev.inspected.kind === 'noble') {
          const prevNoble = prev.inspected;
          const matchingNoble = nextState.nobles.find(
            (n) => n.id === prevNoble.noble.id,
          );
          if (matchingNoble) {
            nextInspected = { kind: 'noble', noble: matchingNoble };
          }
        }
      }

      const now = performance.now();
      const scale = Math.max(0.05, prev.vfxTimeScale);

      const liveFlying = prev.flyingTokens.filter((f) =>
        isFlyingTokenActive(f, now, scale),
      );
      const nextFlying =
        newEffects.length > 0
          ? [...liveFlying.slice(-16), ...newEffects]
          : liveFlying.length !== prev.flyingTokens.length
            ? liveFlying
            : prev.flyingTokens;

      const liveCardEffects = prev.cardPurchaseEffects.filter((c) =>
        isCardEffectActive(c, now, scale),
      );
      const nextCardEffects =
        cardEffects.length > 0
          ? [...liveCardEffects.slice(-4), ...cardEffects]
          : liveCardEffects.length !== prev.cardPurchaseEffects.length
            ? liveCardEffects
            : prev.cardPurchaseEffects;

      const liveNobleEffects = prev.nobleVisitEffects.filter((n) =>
        isNobleEffectActive(n, now, scale),
      );
      const nextNobleEffects =
        nobleEffects.length > 0
          ? [...liveNobleEffects.slice(-2), ...nobleEffects]
          : liveNobleEffects.length !== prev.nobleVisitEffects.length
            ? liveNobleEffects
            : prev.nobleVisitEffects;

      const liveImpacts = prev.dockImpacts.filter((d) =>
        isDockImpactActive(d, now, scale),
      );
      const nextImpacts =
        impacts.length > 0
          ? [...liveImpacts.slice(-8), ...impacts]
          : liveImpacts.length !== prev.dockImpacts.length
            ? liveImpacts
            : prev.dockImpacts;

      return {
        game: nextState,
        turnTimer:
          prev.connectionMode === 'local'
            ? (nextLocalTurnTimer ?? null)
            : nextState.phase === 'GAME_OVER'
              ? null
              : prev.turnTimer && prev.turnTimer.seq === nextState.seq
                ? prev.turnTimer
                : null,
        onlineStatus:
          prev.connectionMode === 'remote' ? 'playing' : prev.onlineStatus,
        lastConfirmedHumanIndex: nextConfirmedHuman,
        pendingHandoffPlayerIndex:
          nextState.phase === 'GAME_OVER' ? null : prev.pendingHandoffPlayerIndex,
        stagedTokens: {},
        discardDraft: {},
        inspected: nextInspected,
        flyingTokens: nextFlying,
        cardPurchaseEffects: nextCardEffects,
        nobleVisitEffects: nextNobleEffects,
        dockImpacts: nextImpacts,
        turnCueSeq:
          enteredMyTurn && !hiddenForTurnCue
            ? prev.turnCueSeq + 1
            : prev.turnCueSeq,
        turnCueLabel: enteredMyTurn ? turnCueLabel : prev.turnCueLabel,
        turnCueAt: enteredMyTurn && !hiddenForTurnCue ? now : prev.turnCueAt,
        pendingTurnCueReveal: enteredMyTurn
          ? hiddenForTurnCue
          : nextCanLocalAct
            ? prev.pendingTurnCueReveal
            : false,
      };
    });

    if (enteredMyTurn) {
      // Space the turn bell cleanly after opponent chips/cards (or after an opponent's noble harp roll)
      scheduleYourTurnSound(hasOpponentNobleNow ? 1950 : 170, nextState.seq);
    } else if (!nextCanLocalAct || nextState.phase === 'GAME_OVER') {
      clearTurnCueSoundTimer();
    }

    if (shouldTriggerHandoff) {
      clearHandoffTimer();
      const handoffDelayMs =
        nobleEffects.length > 0
          ? (nobleEffects[0]?.startDelayMs ?? 0) + NOBLE_VISIT_IMPACT_DELAY_MS + 360
          : 520;
      handoffTimer = setTimeout(() => {
        handoffTimer = null;
        const latest = get();
        if (
          latest.connectionMode === 'local' &&
          latest.localPassHandoffEnabled &&
          latest.game.phase !== 'GAME_OVER' &&
          latest.game.currentPlayerIndex === nextIdx &&
          latest.lastConfirmedHumanIndex !== nextIdx
        ) {
          set({ pendingHandoffPlayerIndex: nextIdx, inspected: null, stagedTokens: {} });
        }
      }, handoffDelayMs);
    }

    if (toastText) {
      get().showToast(toastText, 'gold');
    }
  };

  initialTransport.subscribe(handleStateUpdate);

  // Sync lightweight VoiceEngine state into Zustand (fires strictly on join/mute/speaking flips)
  voiceEngine.subscribe((snap) => {
    set((prev) => {
      const prevPrefs = prev?.voicePeerPrefs ?? {};
      const prevAutoMuted = prev?.voiceAutoMutedIds ?? {};
      // Sync any auto-muted peer (same-device loopback / howling guard) into HUD peerPrefs immediately
      let nextPrefs = prevPrefs;
      for (const peerId of Object.keys(snap.autoMutedPeerIds)) {
        const existing = nextPrefs[peerId];
        if (!existing || !existing.muted) {
          if (nextPrefs === prevPrefs) {
            nextPrefs = { ...prevPrefs };
          }
          const enginePref = voiceEngine.getPeerPref(peerId);
          nextPrefs[peerId] = { ...enginePref, muted: true };
        }
      }
      // When leaving voice, restore any peer that was solely auto-muted back to its voiceEngine pref
      if (!snap.joined && Object.keys(prevAutoMuted).length > 0) {
        for (const autoId of Object.keys(prevAutoMuted)) {
          if (nextPrefs === prevPrefs) {
            nextPrefs = { ...prevPrefs };
          }
          nextPrefs[autoId] = voiceEngine.getPeerPref(autoId);
        }
      }
      return {
        voiceJoined: snap.joined,
        voiceSelfMuted: snap.selfMuted,
        voiceListenOnly: snap.listenOnly,
        voiceAudioSuspended: snap.audioSuspended,
        voiceError: snap.error,
        voiceSpeakingIds: snap.speakingIds,
        voiceConnectedPeerIds: snap.connectedPeerIds,
        voiceAutoMutedIds: snap.autoMutedPeerIds,
        voicePeerPrefs: nextPrefs,
      };
    });
  });

  const extractVoiceStates = (room: RoomSnapshot): Record<string, SeatVoiceState> => {
    const out: Record<string, SeatVoiceState> = {};
    for (const s of room.seats) {
      if (s.type === 'human') {
        out[s.playerId] = { joined: s.voiceJoined, muted: s.voiceMuted };
      }
    }
    return out;
  };

  const resetVoiceSession = () => {
    voiceEngine.leave();
    voiceEngine.configureSession(null, null, null, null);
  };

  const switchToLocalTransport = (
    players: PlayerConfig[],
    winningPoints = WINNING_POINTS,
  ) => {
    clearHandoffTimer();
    clearTurnCueSoundTimer();
    clearLocalTurnTimer();
    resetVoiceSession();
    const cur = get();
    if (cur.transport instanceof RemoteTransport) {
      cur.transport.leaveRoom();
    } else {
      cur.transport.dispose();
    }
    syncRoomUrlParam(null);
    const local = new LocalTransport({ players, winningPoints });
    local.subscribe(handleStateUpdate);
    return local;
  };

  const ensureRemoteTransport = (): RemoteTransport => {
    const cur = get();
    if (cur.transport instanceof RemoteTransport) {
      return cur.transport;
    }
    clearHandoffTimer();
    clearTurnCueSoundTimer();
    clearLocalTurnTimer();
    cur.transport.dispose();
    const remote = new RemoteTransport(cur.game, {
      onRoomJoined: ({ room, seatIndex, game }) => {
        silentReconnectInFlight = false;
        syncRoomUrlParam(room.roomCode);
        const isPlaying = room.status === 'playing' && game !== null;
        const seatLatencies: Record<string, number | null> = {};
        for (const seat of room.seats) {
          seatLatencies[seat.playerId] = seat.latencyMs;
        }
        const voiceStates = extractVoiceStates(room);
        const mySeat = room.seats[seatIndex];
        voiceEngine.configureSession(
          room.roomCode,
          mySeat?.playerId ?? null,
          (frame) => remote.sendVoiceFrame(frame),
          (joined, muted) => remote.sendVoiceState(joined, muted),
        );
        voiceEngine.syncPeersWithRoster(voiceStates);
        set((prev) => ({
          appScreen: isPlaying ? 'playing' : prev.appScreen,
          connectionMode: 'remote',
          onlineStatus: isPlaying ? 'playing' : 'lobby',
          onlineError: null,
          room,
          localPlayerId: mySeat?.playerId ?? prev.localPlayerId,
          localSeatIndex: seatIndex,
          turnTimer: isPlaying ? toActiveTurnTimer(room.turnTimer) : null,
          roomLatencies: { ...prev.roomLatencies, ...seatLatencies },
          voicePeerStates: voiceStates,
          pendingInviteCode: null,
          pendingHandoffPlayerIndex: null,
          game: game ?? prev.game,
          dealBatchId: isPlaying ? prev.dealBatchId + 1 : prev.dealBatchId,
          stagedTokens: {},
          discardDraft: {},
          inspected: null,
          showSetupModal: isPlaying ? false : true,
          setupModalTab: isPlaying ? prev.setupModalTab : 'online',
          showOnlineUsersPanel: false,
        }));
      },
      onRoomUpdate: (room) => {
        const seatLatencies: Record<string, number | null> = {};
        for (const seat of room.seats) {
          seatLatencies[seat.playerId] = seat.latencyMs;
        }
        const voiceStates = extractVoiceStates(room);
        voiceEngine.syncPeersWithRoster(voiceStates);
        set((prev) => {
          const myPlayerId =
            prev.localPlayerId ??
            (prev.room && prev.localSeatIndex !== null
              ? prev.room.seats[prev.localSeatIndex]?.playerId ?? null
              : null);
          const matchedSeatIndex = myPlayerId
            ? room.seats.findIndex((s) => s.playerId === myPlayerId)
            : -1;
          return {
            room,
            localPlayerId: myPlayerId,
            localSeatIndex:
              matchedSeatIndex >= 0 ? matchedSeatIndex : prev.localSeatIndex,
            turnTimer:
              room.status === 'playing'
                ? room.turnTimer !== null
                  ? toActiveTurnTimer(room.turnTimer)
                  : prev.turnTimer
                : null,
            roomLatencies: { ...prev.roomLatencies, ...seatLatencies },
            voicePeerStates: voiceStates,
            onlineStatus: room.status === 'playing' ? 'playing' : 'lobby',
            showSetupModal:
              room.status === 'playing' ? false : prev.showSetupModal,
          };
        });
      },
      onTurnTimerSync: (sync, timedOutPlayerId) => {
        const curState = get();
        if (timedOutPlayerId) {
          soundEngine.playTurnTimeout();
          const timedOutPlayer = curState.game.players.find(
            (p) => p.id === timedOutPlayerId,
          );
          if (timedOutPlayerId === curState.localPlayerId) {
            curState.showToast(
              '思考时间已到，系统已自动为你执行本回合操作',
              'error',
            );
          } else if (timedOutPlayer) {
            curState.showToast(
              `${timedOutPlayer.name} 思考超时，系统已自动代为行动`,
              'info',
            );
          }
        }
        set({ turnTimer: toActiveTurnTimer(sync) });
      },
      onVoiceRoster: (states) => {
        voiceEngine.syncPeersWithRoster(states);
        set((prev) => ({
          voicePeerStates: states,
          room: prev.room
            ? {
                ...prev.room,
                seats: prev.room.seats.map((seat) => {
                  const st = states[seat.playerId];
                  return st
                    ? { ...seat, voiceJoined: st.joined, voiceMuted: st.muted }
                    : seat;
                }),
              }
            : null,
        }));
      },
      onVoiceFrame: (packet) => {
        voiceEngine.handleIncomingFrame(packet);
      },
      onLatencyUpdate: (latencies, localRttMs) => {
        set((prev) => {
          const merged = { ...prev.roomLatencies, ...latencies };
          if (
            prev.room &&
            prev.localSeatIndex !== null &&
            localRttMs !== null
          ) {
            const mySeat = prev.room.seats[prev.localSeatIndex];
            if (mySeat) {
              merged[mySeat.playerId] = localRttMs;
            }
          }
          const updatedRoom = prev.room
            ? {
                ...prev.room,
                seats: prev.room.seats.map((seat) => ({
                  ...seat,
                  latencyMs:
                    seat.type === 'ai'
                      ? null
                      : (merged[seat.playerId] ?? seat.latencyMs),
                })),
              }
            : null;
          return {
            localRttMs: localRttMs ?? prev.localRttMs,
            roomLatencies: merged,
            room: updatedRoom,
          };
        });
      },
      onGameState: () => {
        // Handled through transport.subscribe(handleStateUpdate)
      },
      onRoomLeft: () => {
        clearLocalTurnTimer();
        resetVoiceSession();
        const local = new LocalTransport({ players: DEFAULT_PLAYERS });
        local.subscribe(handleStateUpdate);
        syncRoomUrlParam(null);
        set((prev) => ({
          appScreen: 'hall',
          transport: local,
          connectionMode: 'local',
          onlineStatus: 'idle',
          room: null,
          localPlayerId: null,
          localSeatIndex: null,
          localTurnTimeLimitSec: null,
          turnTimer: null,
          localRttMs: null,
          roomLatencies: {},
          voicePeerStates: {},
          voicePeerPrefs: {},
          voiceAutoMutedIds: {},
          pendingHandoffPlayerIndex: null,
          lastConfirmedHumanIndex: 0,
          game: local.getState(),
          dealBatchId: prev.dealBatchId + 1,
          stagedTokens: {},
          discardDraft: {},
          inspected: null,
          showSetupModal: false,
        }));
      },
      onError: (message) => {
        if (silentReconnectInFlight) {
          silentReconnectInFlight = false;
          saveStoredOnlineSession(null);
          const local = switchToLocalTransport(DEFAULT_PLAYERS);
          set({
            transport: local,
            connectionMode: 'local',
            onlineStatus: 'idle',
            onlineError: null,
            room: null,
            localPlayerId: null,
            localSeatIndex: null,
            turnTimer: null,
            localRttMs: null,
            roomLatencies: {},
            pendingHandoffPlayerIndex: null,
            lastConfirmedHumanIndex: 0,
            game: local.getState(),
          });
          return;
        }
        soundEngine.playError();
        set((prev) => ({
          onlineError: message,
          onlineStatus:
            prev.room !== null
              ? prev.room.status === 'playing'
                ? 'playing'
                : 'lobby'
              : 'error',
        }));
        get().showToast(message, 'error');
      },
      onDisconnected: () => {
        if (silentReconnectInFlight) {
          silentReconnectInFlight = false;
          saveStoredOnlineSession(null);
          return;
        }
        const curState = get();
        if (curState.connectionMode === 'remote') {
          set({
            onlineError: '与联机服务器断开连接，请重新加入或退出房间',
            onlineStatus: 'error',
          });
          get().showToast('联机连接已断开', 'error');
        }
      },
    });
    remote.subscribe(handleStateUpdate);
    set({
      transport: remote,
      connectionMode: 'remote',
      onlineStatus: 'connecting',
      onlineError: null,
      localRttMs: null,
      roomLatencies: {},
    });
    return remote;
  };

  const safeDispatch = (action: GameAction) => {
    if (!selectCanLocalHumanAct(get())) {
      soundEngine.playError();
      get().showToast('尚未轮到你的回合', 'error');
      return;
    }
    try {
      get().transport.dispatch(action);
    } catch (err) {
      soundEngine.playError();
      const message = err instanceof Error ? err.message : '操作无法执行';
      get().showToast(message, 'error');
    }
  };

  return {
    appScreen: 'hall',
    wsConnected: false,
    userProfile: initialStoredUser,
    authStatus: initialStoredUser ? 'loading' : 'needs_name',
    userError: null,
    usernameCheck: null,
    onlineUsers: [],
    incomingInvites: [],
    sentInviteCooldowns: {},
    showOnlineUsersPanel: false,
    localSetupSubMode: 'solo',
    transport: initialTransport,
    connectionMode: 'local',
    onlineStatus: 'idle',
    onlineError: null,
    room: null,
    localPlayerId: null,
    localSeatIndex: null,
    localRttMs: null,
    roomLatencies: {},
    voiceJoined: false,
    voiceSelfMuted: false,
    voiceListenOnly: false,
    voiceAudioSuspended: false,
    voiceError: null,
    voiceSpeakingIds: {},
    voiceConnectedPeerIds: {},
    voicePeerStates: {},
    voicePeerPrefs: {},
    voiceAutoMutedIds: {},
    pendingInviteCode: initialInviteCode,
    localPassHandoffEnabled: true,
    localTurnTimeLimitSec: null,
    turnTimer: null,
    pendingHandoffPlayerIndex: null,
    lastConfirmedHumanIndex: 0,
    game: initialTransport.getState(),
    dealBatchId: 1,
    stagedTokens: {},
    discardDraft: {},
    inspected: null,
    inspectedPlayerId: null,
    flyingTokens: [],
    cardPurchaseEffects: [],
    nobleVisitEffects: [],
    dockImpacts: [],
    turnCueSeq: 0,
    turnCueLabel: '轮到你了',
    turnCueAt: 0,
    pendingTurnCueReveal: false,
    vfxTimeScale: 1,
    bgmVolume: initialAudioPrefs.bgmVolume,
    sfxVolume: initialAudioPrefs.sfxVolume,
    muted: initialAudioPrefs.muted,
    bgmEnabled: initialAudioPrefs.bgmEnabled,
    bgmPlaying: false,
    cameraPreset: 'top',
    showSetupModal: false,
    setupModalTab: 'local',
    showRulesModal: false,
    toast: null,

    initPresence: () => {
      if (presenceInitialized || typeof window === 'undefined') return;
      presenceInitialized = true;

      const clearInviteTimer = (inviteId: string) => {
        const t = inviteExpiryTimers.get(inviteId);
        if (t !== undefined) {
          clearTimeout(t);
          inviteExpiryTimers.delete(inviteId);
        }
      };

      const runPendingBootJoin = (profile: UserProfile) => {
        if (bootAutoJoinAttempted) return;
        bootAutoJoinAttempted = true;
        if (shouldAutoReconnectOnBoot && initialStoredSession) {
          get().joinOnlineRoom(
            initialStoredSession.roomCode,
            profile.username,
            initialStoredSession.seatToken,
          );
          return;
        }
        const inviteCode = get().pendingInviteCode;
        if (inviteCode) {
          get().joinOnlineRoom(inviteCode, profile.username);
        }
      };

      wsGateway.subscribeState((connected) => {
        set({ wsConnected: connected });
      });

      wsGateway.subscribeJson((msg) => {
        switch (msg.type) {
          case 'USER_AUTHED': {
            if (msg.user) {
              saveStoredUserProfile(msg.user);
              set({
                userProfile: msg.user,
                authStatus: 'ready',
                userError: null,
                usernameCheck: null,
                onlineUsers: msg.onlineUsers,
              });
              runPendingBootJoin(msg.user);
            } else {
              saveStoredUserProfile(null);
              set({
                userProfile: null,
                authStatus: 'needs_name',
                onlineUsers: msg.onlineUsers,
              });
            }
            break;
          }
          case 'USER_UPDATED': {
            saveStoredUserProfile(msg.user);
            set({
              userProfile: msg.user,
              authStatus: 'ready',
              userError: null,
              usernameCheck: null,
            });
            get().showToast(`已更新唯一 ID：${msg.user.username}`, 'gold');
            break;
          }
          case 'USER_ERROR': {
            soundEngine.playError();
            set({ userError: msg.message });
            break;
          }
          case 'USERNAME_CHECK': {
            set({
              usernameCheck: {
                username: msg.username,
                available: msg.available,
                reason: msg.reason,
              },
            });
            break;
          }
          case 'ONLINE_USERS': {
            set({ onlineUsers: msg.users });
            break;
          }
          case 'INVITE_SENT': {
            const until = Date.now() + INVITE_COOLDOWN_MS;
            set((prev) => ({
              sentInviteCooldowns: {
                ...prev.sentInviteCooldowns,
                [msg.targetUserId]: until,
              },
              showOnlineUsersPanel: false,
              showSetupModal: true,
              setupModalTab: 'online',
            }));
            get().showToast(
              `已邀请 ${msg.targetUsername} 加入房间 ${msg.roomCode}`,
              'gold',
            );
            setTimeout(() => {
              set((prev) => {
                if ((prev.sentInviteCooldowns[msg.targetUserId] ?? 0) > Date.now()) {
                  return prev;
                }
                const next = { ...prev.sentInviteCooldowns };
                delete next[msg.targetUserId];
                return { sentInviteCooldowns: next };
              });
            }, INVITE_COOLDOWN_MS + 150);
            break;
          }
          case 'INVITE_RECEIVED': {
            const now = performance.now();
            const entry: ActiveIncomingInvite = {
              ...msg.invite,
              receivedAtPerfMs: now,
              expiresAtPerfMs: now + msg.invite.expiresInMs,
            };
            soundEngine.playYourTurn();
            clearInviteTimer(entry.inviteId);
            set((prev) => ({
              incomingInvites: [
                ...prev.incomingInvites.filter(
                  (i) =>
                    i.inviteId !== entry.inviteId &&
                    i.fromUserId !== entry.fromUserId,
                ),
                entry,
              ],
            }));
            const timer = setTimeout(() => {
              inviteExpiryTimers.delete(entry.inviteId);
              set((prev) => ({
                incomingInvites: prev.incomingInvites.filter(
                  (i) => i.inviteId !== entry.inviteId,
                ),
              }));
            }, msg.invite.expiresInMs);
            inviteExpiryTimers.set(entry.inviteId, timer);
            break;
          }
          case 'INVITE_RESPONSE': {
            if (!msg.accepted) {
              get().showToast(`${msg.targetUsername} 暂时婉拒了你的邀请`, 'info');
            }
            break;
          }
          default:
            break;
        }
      });

      wsGateway.connect();

      // Offline grace fallback so local AI / pass-and-play never blocks if WS is unavailable
      setTimeout(() => {
        const cur = get();
        if (cur.authStatus === 'loading' && !cur.wsConnected) {
          set({ authStatus: cur.userProfile ? 'ready' : 'needs_name' });
        }
      }, 2400);
    },

    registerUser: (rawUsername) => {
      const validated = validateUsername(rawUsername);
      if (!validated.valid) {
        soundEngine.playError();
        set({ userError: validated.reason });
        return;
      }
      set({ userError: null });
      if (!wsGateway.isConnected()) {
        // Offline local fallback while still attempting server registration when reconnected
        const offlineProfile: UserProfile = {
          userId: `local_${Date.now().toString(36)}`,
          username: validated.name,
          token: `offline_${Date.now().toString(36)}`,
        };
        saveStoredUserProfile(offlineProfile);
        set({
          userProfile: offlineProfile,
          authStatus: 'ready',
          userError: null,
        });
        wsGateway.sendJson({ type: 'AUTH_USER', desiredUsername: validated.name });
        return;
      }
      wsGateway.sendJson({ type: 'AUTH_USER', desiredUsername: validated.name });
    },

    checkUsername: (username) => {
      if (!wsGateway.isConnected()) {
        const validated = validateUsername(username);
        set({
          usernameCheck: validated.valid
            ? { username, available: true }
            : { username, available: false, reason: validated.reason },
        });
        return;
      }
      wsGateway.sendJson({ type: 'CHECK_USERNAME', username });
    },

    renameUser: (rawUsername) => {
      const validated = validateUsername(rawUsername);
      if (!validated.valid) {
        soundEngine.playError();
        set({ userError: validated.reason });
        return;
      }
      set({ userError: null });
      if (!wsGateway.isConnected()) {
        const cur = get().userProfile;
        const next: UserProfile = cur
          ? { ...cur, username: validated.name }
          : {
              userId: `local_${Date.now().toString(36)}`,
              username: validated.name,
              token: `offline_${Date.now().toString(36)}`,
            };
        saveStoredUserProfile(next);
        set({ userProfile: next, authStatus: 'ready', userError: null });
        get().showToast(`已更新唯一 ID：${validated.name}`, 'gold');
        return;
      }
      wsGateway.sendJson({ type: 'SET_USERNAME', username: validated.name });
    },

    clearUserError: () => set({ userError: null }),

    setShowOnlineUsersPanel: (open) =>
      set({
        showOnlineUsersPanel: open,
        ...(open ? { userError: null, usernameCheck: null } : {}),
      }),

    inviteOnlineUser: (targetUserId, options) => {
      const cur = get();
      if (!cur.userProfile) {
        soundEngine.playError();
        get().showToast('请先确立你的唯一 ID', 'error');
        return;
      }
      if (!wsGateway.isConnected()) {
        soundEngine.playError();
        get().showToast('联机服务暂未连接，请稍后重试', 'error');
        return;
      }
      // Ensure RemoteTransport is attached so auto-created ROOM_JOINED is received immediately
      ensureRemoteTransport();
      wsGateway.sendJson({
        type: 'INVITE_USER',
        targetUserId,
        winningPoints: options?.winningPoints,
        turnTimeLimitSec: options?.turnTimeLimitSec,
      });
    },

    respondToInvite: (inviteId, accept) => {
      const t = inviteExpiryTimers.get(inviteId);
      if (t !== undefined) {
        clearTimeout(t);
        inviteExpiryTimers.delete(inviteId);
      }
      set((prev) => ({
        incomingInvites: prev.incomingInvites.filter(
          (i) => i.inviteId !== inviteId,
        ),
      }));
      if (accept) {
        soundEngine.playCardTap();
        ensureRemoteTransport();
      }
      wsGateway.sendJson({ type: 'RESPOND_INVITE', inviteId, accept });
    },

    dismissInvite: (inviteId) => {
      const t = inviteExpiryTimers.get(inviteId);
      if (t !== undefined) {
        clearTimeout(t);
        inviteExpiryTimers.delete(inviteId);
      }
      set((prev) => ({
        incomingInvites: prev.incomingInvites.filter(
          (i) => i.inviteId !== inviteId,
        ),
      }));
    },

    returnToMainHall: () => {
      silentReconnectInFlight = false;
      clearHandoffTimer();
      clearTurnCueSoundTimer();
      clearLocalTurnTimer();
      const local = switchToLocalTransport(DEFAULT_PLAYERS);
      set((prev) => ({
        appScreen: 'hall',
        transport: local,
        connectionMode: 'local',
        onlineStatus: 'idle',
        onlineError: null,
        room: null,
        localPlayerId: null,
        localSeatIndex: null,
        localTurnTimeLimitSec: null,
        turnTimer: null,
        localRttMs: null,
        roomLatencies: {},
        voicePeerStates: {},
        voicePeerPrefs: {},
        voiceAutoMutedIds: {},
        pendingInviteCode: null,
        pendingHandoffPlayerIndex: null,
        lastConfirmedHumanIndex: 0,
        game: local.getState(),
        dealBatchId: prev.dealBatchId + 1,
        stagedTokens: {},
        discardDraft: {},
        inspected: null,
        inspectedPlayerId: null,
        flyingTokens: [],
        cardPurchaseEffects: [],
        nobleVisitEffects: [],
        dockImpacts: [],
        showSetupModal: false,
        showOnlineUsersPanel: false,
        toast: null,
      }));
    },

    openSetupForMode: (tab, localSubMode) =>
      set((prev) => ({
        showSetupModal: true,
        setupModalTab: tab,
        localSetupSubMode: localSubMode ?? prev.localSetupSubMode,
        showOnlineUsersPanel: false,
      })),

    startNewGame: (players, options) => {
      clearHandoffTimer();
      clearTurnCueSoundTimer();
      clearLocalTurnTimer();
      soundEngine.playCardTap();
      const winningPoints = clampWinningPoints(options?.winningPoints);
      const passHandoff = options?.passHandoff ?? get().localPassHandoffEnabled;
      const nextTurnLimitSec =
        options?.turnTimeLimitSec === undefined
          ? get().localTurnTimeLimitSec
          : clampTurnTimeLimitSec(options.turnTimeLimitSec);
      const cur = get();
      let activeTransport: GameTransport = cur.transport;
      if (cur.connectionMode === 'remote' || cur.transport instanceof RemoteTransport) {
        activeTransport = switchToLocalTransport(players, winningPoints);
      } else {
        activeTransport.reset({ players, winningPoints });
      }
      const nextGame = activeTransport.getState();
      const firstHumanIdx = nextGame.players.findIndex((p) => p.type === 'human');
      const firstStartsHuman = nextGame.players[0]?.type === 'human';
      const isMultiHuman =
        nextGame.players.filter((p) => p.type === 'human').length >= 2;
      const now = performance.now();
      const initialLocalTimer = scheduleLocalTurnTimer(nextGame, nextTurnLimitSec);
      set({
        appScreen: 'playing',
        transport: activeTransport,
        connectionMode: 'local',
        onlineStatus: 'idle',
        onlineError: null,
        room: null,
        localPlayerId: null,
        localSeatIndex: null,
        localRttMs: null,
        roomLatencies: {},
        voicePeerStates: {},
        voicePeerPrefs: {},
        voiceAutoMutedIds: {},
        pendingInviteCode: null,
        localPassHandoffEnabled: passHandoff,
        localTurnTimeLimitSec: nextTurnLimitSec,
        turnTimer: initialLocalTimer,
        pendingHandoffPlayerIndex: null,
        lastConfirmedHumanIndex: firstHumanIdx >= 0 ? firstHumanIdx : null,
        game: nextGame,
        dealBatchId: get().dealBatchId + 1,
        stagedTokens: {},
        discardDraft: {},
        inspected: null,
        flyingTokens: [],
        cardPurchaseEffects: [],
        nobleVisitEffects: [],
        dockImpacts: [],
        turnCueSeq: firstStartsHuman ? cur.turnCueSeq + 1 : cur.turnCueSeq,
        turnCueLabel:
          isMultiHuman && nextGame.players[0]
            ? `轮到 ${nextGame.players[0].name}`
            : '轮到你了',
        turnCueAt: firstStartsHuman ? now : cur.turnCueAt,
        pendingTurnCueReveal: false,
        showSetupModal: false,
        showOnlineUsersPanel: false,
        toast: null,
      });
      if (firstStartsHuman) {
        scheduleYourTurnSound(220, nextGame.seq);
      }
    },

    setLocalPassHandoffEnabled: (enabled) => {
      clearHandoffTimer();
      const cur = get();
      const activeIdx = cur.game.currentPlayerIndex;
      const activeIsHuman = cur.game.players[activeIdx]?.type === 'human';
      const resumedTimer =
        !enabled && cur.pendingHandoffPlayerIndex !== null
          ? scheduleLocalTurnTimer(cur.game, cur.localTurnTimeLimitSec)
          : cur.turnTimer;
      set({
        localPassHandoffEnabled: enabled,
        pendingHandoffPlayerIndex: enabled ? cur.pendingHandoffPlayerIndex : null,
        lastConfirmedHumanIndex: !enabled && activeIsHuman
          ? activeIdx
          : cur.lastConfirmedHumanIndex,
        turnTimer: resumedTimer,
      });
      get().showToast(
        enabled ? '已开启同机轮换交接确认' : '已关闭同机轮换交接确认（即时切换）',
        'info',
      );
    },

    confirmLocalHandoff: () => {
      clearHandoffTimer();
      const cur = get();
      const targetIdx =
        cur.pendingHandoffPlayerIndex ?? cur.game.currentPlayerIndex;
      const incoming = cur.game.players[targetIdx];
      const now = performance.now();
      soundEngine.playCardTap();
      const resumedTimer = scheduleLocalTurnTimer(
        cur.game,
        cur.localTurnTimeLimitSec,
      );
      set({
        pendingHandoffPlayerIndex: null,
        lastConfirmedHumanIndex: targetIdx,
        turnTimer: resumedTimer,
        stagedTokens: {},
        inspected: null,
        turnCueSeq: cur.turnCueSeq + 1,
        turnCueLabel: incoming ? `轮到 ${incoming.name}` : '轮到你了',
        turnCueAt: now,
        pendingTurnCueReveal: false,
      });
      scheduleYourTurnSound(85, cur.game.seq);
    },

    createOnlineRoom: (name, winningPoints, turnTimeLimitSec) => {
      silentReconnectInFlight = false;
      set({ onlineStatus: 'connecting', onlineError: null });
      const remote = ensureRemoteTransport();
      remote.createRoom(name, winningPoints, turnTimeLimitSec);
    },

    joinOnlineRoom: (roomCode, name, seatToken) => {
      const normalized = normalizeRoomCode(roomCode);
      if (!normalized) {
        set({ onlineError: '请输入 4 位房间号' });
        return;
      }
      silentReconnectInFlight = Boolean(seatToken);
      set({ onlineStatus: 'connecting', onlineError: null });
      const remote = ensureRemoteTransport();
      remote.joinRoom(normalized, name, seatToken);
    },

    updateOnlineRoomSettings: (settings) => {
      const t = get().transport;
      if (t instanceof RemoteTransport) {
        t.updateRoomSettings({
          ...(settings.winningPoints !== undefined
            ? { winningPoints: clampWinningPoints(settings.winningPoints) }
            : {}),
          ...(settings.turnTimeLimitSec !== undefined
            ? {
                turnTimeLimitSec: clampTurnTimeLimitSec(
                  settings.turnTimeLimitSec,
                ),
              }
            : {}),
        });
      }
    },

    renameOnlineSeat: (name) => {
      const t = get().transport;
      if (t instanceof RemoteTransport) {
        t.renameSeat(name);
      }
    },

    addOnlineAiSeat: () => {
      const t = get().transport;
      if (t instanceof RemoteTransport) {
        t.addAiSeat();
      }
    },

    removeOnlineSeat: (seatIndex) => {
      const t = get().transport;
      if (t instanceof RemoteTransport) {
        t.removeSeat(seatIndex);
      }
    },

    startOnlineGame: () => {
      const t = get().transport;
      if (t instanceof RemoteTransport) {
        soundEngine.playCardTap();
        t.startGame();
      }
    },

    rematchOnlineGame: () => {
      const t = get().transport;
      if (t instanceof RemoteTransport) {
        soundEngine.playCardTap();
        t.rematch();
      }
    },

    leaveOnlineRoom: () => {
      silentReconnectInFlight = false;
      const local = switchToLocalTransport(DEFAULT_PLAYERS);
      set((prev) => ({
        appScreen: prev.connectionMode === 'remote' ? 'hall' : prev.appScreen,
        transport: local,
        connectionMode: 'local',
        onlineStatus: 'idle',
        onlineError: null,
        room: null,
        localPlayerId: null,
        localSeatIndex: null,
        localTurnTimeLimitSec: null,
        turnTimer: null,
        localRttMs: null,
        roomLatencies: {},
        voicePeerStates: {},
        voicePeerPrefs: {},
        voiceAutoMutedIds: {},
        pendingInviteCode: null,
        pendingHandoffPlayerIndex: null,
        lastConfirmedHumanIndex: 0,
        game: local.getState(),
        dealBatchId: prev.dealBatchId + 1,
        stagedTokens: {},
        discardDraft: {},
        inspected: null,
        flyingTokens: [],
        cardPurchaseEffects: [],
        nobleVisitEffects: [],
        dockImpacts: [],
      }));
    },

    clearOnlineError: () => set({ onlineError: null }),

    joinVoice: async () => {
      await voiceEngine.join();
    },

    leaveVoice: () => {
      voiceEngine.leave();
    },

    toggleVoiceSelfMute: async () => {
      await voiceEngine.toggleSelfMute();
    },

    resumeVoiceAudio: async () => {
      await voiceEngine.resumeAudio();
    },

    setPeerVoiceVolume: (playerId, volume) => {
      voiceEngine.setPeerVolume(playerId, volume);
      const updated = voiceEngine.getPeerPref(playerId);
      set((prev) => ({
        voicePeerPrefs: { ...prev.voicePeerPrefs, [playerId]: updated },
      }));
    },

    togglePeerVoiceMuted: (playerId) => {
      const cur = voiceEngine.getPeerPref(playerId);
      voiceEngine.setPeerMuted(playerId, !cur.muted);
      const updated = voiceEngine.getPeerPref(playerId);
      set((prev) => ({
        voicePeerPrefs: { ...prev.voicePeerPrefs, [playerId]: updated },
      }));
    },

    toggleStageToken: (color) => {
      const state = get();
      const { game, stagedTokens } = state;
      if (game.phase !== 'MAIN_ACTION' || !selectCanLocalHumanAct(state)) {
        return;
      }

      if (game.bank[color] <= 0) {
        soundEngine.playError();
        get().showToast('该颜色宝石已拿空', 'error');
        return;
      }

      const next: Partial<Record<GemColor, number>> = { ...stagedTokens };
      const currentCount = next[color] ?? 0;
      const selectedColors = GEM_COLORS.filter((c) => (next[c] ?? 0) > 0);
      const hasDouble = selectedColors.some((c) => (next[c] ?? 0) === 2);

      if (currentCount === 0) {
        if (hasDouble) {
          // Switching from double to fresh single selection
          for (const c of GEM_COLORS) delete next[c];
          next[color] = 1;
        } else if (selectedColors.length < 3) {
          next[color] = 1;
        } else {
          soundEngine.playError();
          get().showToast('每回合最多选择 3 种不同颜色宝石', 'error');
          return;
        }
      } else if (currentCount === 1) {
        if (selectedColors.length === 1 && game.bank[color] >= 4) {
          // Upgrade to taking 2 of the same color
          next[color] = 2;
        } else {
          delete next[color];
        }
      } else {
        // Was 2 -> remove
        delete next[color];
      }

      const nextCount = next[color] ?? 0;
      const pitch =
        nextCount === 2 ? 1.18 : nextCount === 0 ? 0.88 : 1.0 + selectedColors.length * 0.05;
      soundEngine.playChipClink(pitch);
      set({ stagedTokens: next, inspected: null });
    },

    removeStagedToken: (color) => {
      const { stagedTokens } = get();
      const currentCount = stagedTokens[color] ?? 0;
      if (currentCount <= 0) return;

      const next: Partial<Record<GemColor, number>> = { ...stagedTokens };
      if (currentCount > 1) {
        next[color] = currentCount - 1;
      } else {
        delete next[color];
      }

      soundEngine.playChipClink(0.88);
      set({ stagedTokens: next });
    },

    clearStagedTokens: () => {
      soundEngine.playChipClink(0.85);
      set({ stagedTokens: {} });
    },

    confirmStagedTokens: () => {
      const { game, stagedTokens } = get();
      const check = validateTakeTokens(game, stagedTokens);
      if (!check.valid) {
        soundEngine.playError();
        get().showToast(check.reason ?? '请完成合法的筹码选择', 'error');
        return;
      }
      safeDispatch({ type: 'TAKE_TOKENS', tokens: stagedTokens });
    },

    toggleDiscardToken: (color, delta) => {
      const state = get();
      const { game, discardDraft } = state;
      if (game.phase !== 'DISCARD_TOKENS' || !selectCanLocalHumanAct(state)) return;
      const player = game.players[game.currentPlayerIndex];

      const excess = getTotalTokens(player.tokens) - MAX_TOKENS;
      const currentDraftTotal = getTotalTokens(discardDraft);
      const currentForColor = discardDraft[color] ?? 0;

      if (delta === 1) {
        if (currentDraftTotal >= excess || currentForColor >= player.tokens[color]) {
          soundEngine.playError();
          return;
        }
        soundEngine.playChipClink(0.92);
        set({
          discardDraft: { ...discardDraft, [color]: currentForColor + 1 },
        });
      } else {
        if (currentForColor <= 0) return;
        soundEngine.playChipClink(1.08);
        const updated = { ...discardDraft, [color]: currentForColor - 1 };
        if (updated[color] === 0) delete updated[color];
        set({ discardDraft: updated });
      }
    },

    confirmDiscardTokens: () => {
      const { discardDraft } = get();
      safeDispatch({ type: 'DISCARD_TOKENS', tokens: discardDraft });
    },

    inspectTarget: (target) => {
      const current = get().inspected;
      if (target && isSameInspectedTarget(current, target)) {
        soundEngine.playCardHover();
        set({ inspected: null });
        return;
      }
      if (target?.kind === 'noble') {
        soundEngine.playNobleTap();
      } else if (target) {
        soundEngine.playCardTap();
      }
      const keepStaged =
        target?.kind === 'reserved' || target?.kind === 'noble';
      set({
        inspected: target,
        inspectedPlayerId: target ? null : get().inspectedPlayerId,
        stagedTokens: keepStaged ? get().stagedTokens : {},
      });
    },

    inspectPlayer: (playerId) => {
      const current = get().inspectedPlayerId;
      if (playerId && current === playerId) {
        set({ inspectedPlayerId: null });
        return;
      }
      if (playerId) {
        soundEngine.playCardTap();
      }
      set({
        inspectedPlayerId: playerId,
        inspected: playerId ? null : get().inspected,
      });
    },

    buyBoardCard: (tier, slotIndex) => {
      safeDispatch({ type: 'BUY_BOARD_CARD', tier, slotIndex });
    },

    buyReservedCard: (cardId) => {
      safeDispatch({ type: 'BUY_RESERVED_CARD', cardId });
    },

    reserveBoardCard: (tier, slotIndex) => {
      safeDispatch({ type: 'RESERVE_BOARD_CARD', tier, slotIndex });
    },

    reserveDeckCard: (tier) => {
      safeDispatch({ type: 'RESERVE_DECK_CARD', tier });
    },

    chooseNoble: (nobleId) => {
      safeDispatch({ type: 'CHOOSE_NOBLE', nobleId });
    },

    passTurn: () => {
      safeDispatch({ type: 'PASS_TURN' });
    },

    setBgmVolume: (volume) => {
      const clamped = Math.max(0, Math.min(1, volume));
      const cur = get();
      const nextBgmEnabled = clamped > 0.005 ? true : cur.bgmEnabled;
      const nextPrefs: StoredAudioPrefs = {
        bgmVolume: clamped,
        sfxVolume: cur.sfxVolume,
        bgmEnabled: nextBgmEnabled,
        muted: cur.muted,
      };
      applyAudioEngines(nextPrefs);
      if (nextBgmEnabled && !cur.bgmEnabled) {
        bgmPlayer.setEnabled(true);
      }
      saveAudioPrefs(nextPrefs);
      set({
        bgmVolume: clamped,
        bgmEnabled: nextBgmEnabled,
      });
    },

    setSfxVolume: (volume) => {
      const clamped = Math.max(0, Math.min(1, volume));
      const cur = get();
      const nextMuted = clamped > 0.005 ? false : cur.muted;
      const nextPrefs: StoredAudioPrefs = {
        bgmVolume: cur.bgmVolume,
        sfxVolume: clamped,
        bgmEnabled: cur.bgmEnabled,
        muted: nextMuted,
      };
      applyAudioEngines(nextPrefs);
      saveAudioPrefs(nextPrefs);
      set({
        sfxVolume: clamped,
        muted: nextMuted,
      });
    },

    setMuted: (muted) => {
      const cur = get();
      const nextPrefs: StoredAudioPrefs = {
        bgmVolume: cur.bgmVolume,
        sfxVolume: cur.sfxVolume,
        bgmEnabled: cur.bgmEnabled,
        muted,
      };
      applyAudioEngines(nextPrefs);
      saveAudioPrefs(nextPrefs);
      set({ muted });
    },

    toggleBgm: () => {
      const cur = get();
      const next = !cur.bgmEnabled;
      const nextPrefs: StoredAudioPrefs = {
        bgmVolume: cur.bgmVolume,
        sfxVolume: cur.sfxVolume,
        bgmEnabled: next,
        muted: cur.muted,
      };
      applyAudioEngines(nextPrefs);
      bgmPlayer.setEnabled(next);
      saveAudioPrefs(nextPrefs);
      set({ bgmEnabled: next });
    },

    setBgmPlaying: (bgmPlaying) => set({ bgmPlaying }),

    cycleCameraPreset: () => {
      const order: CameraPreset[] = ['top', 'classic', 'dramatic'];
      const cur = get().cameraPreset;
      const next = order[(order.indexOf(cur) + 1) % order.length];
      set({ cameraPreset: next });
      // Only play click SFX immediately if AudioContext is already initialized;
      // never stall frame 1 of a camera glide on cold OS AudioContext init (~70-250ms)!
      if (soundEngine.isContextReady()) {
        soundEngine.playCardTap();
      } else {
        soundEngine.scheduleWarmAfterTransition(780);
      }
    },

    setShowSetupModal: (open, tab) =>
      set((prev) => ({
        showSetupModal: open,
        setupModalTab:
          tab ?? (prev.connectionMode === 'remote' ? 'online' : prev.setupModalTab),
      })),
    setShowRulesModal: (open) => set({ showRulesModal: open }),

    showToast: (text, tone = 'info') => {
      const id = ++toastCounter;
      set({ toast: { id, text, tone } });
      setTimeout(() => {
        if (get().toast?.id === id) {
          set({ toast: null });
        }
      }, 3200);
    },

    pruneExpiredFlyingTokens: () => {
      const now = performance.now();
      const scale = Math.max(0.05, get().vfxTimeScale);
      set((prev) => {
        const next = prev.flyingTokens.filter((f) =>
          isFlyingTokenActive(f, now, scale),
        );
        if (next.length === prev.flyingTokens.length) return prev;
        return { flyingTokens: next };
      });
    },

    pruneExpiredCelebrations: () => {
      const now = performance.now();
      const scale = Math.max(0.05, get().vfxTimeScale);
      set((prev) => {
        const nextCards = prev.cardPurchaseEffects.filter((c) =>
          isCardEffectActive(c, now, scale),
        );
        const nextNobles = prev.nobleVisitEffects.filter((n) =>
          isNobleEffectActive(n, now, scale),
        );
        const nextImpacts = prev.dockImpacts.filter((d) =>
          isDockImpactActive(d, now, scale),
        );
        if (
          nextCards.length === prev.cardPurchaseEffects.length &&
          nextNobles.length === prev.nobleVisitEffects.length &&
          nextImpacts.length === prev.dockImpacts.length
        ) {
          return prev;
        }
        return {
          cardPurchaseEffects: nextCards,
          nobleVisitEffects: nextNobles,
          dockImpacts: nextImpacts,
        };
      });
    },

    resumePendingNobleVisuals: () => {
      if (isDocumentHidden()) return;
      const cur = get();
      const hasPendingNobles =
        cur.nobleVisitEffects.some((n) => n.pendingReveal) ||
        cur.dockImpacts.some((d) => d.pendingReveal);
      const shouldReplayTurnCue =
        cur.pendingTurnCueReveal && selectCanLocalHumanAct(cur);
      if (!hasPendingNobles && !shouldReplayTurnCue) {
        if (cur.pendingTurnCueReveal) {
          set({ pendingTurnCueReveal: false });
        }
        return;
      }
      const now = performance.now();
      const scale = Math.max(0.05, cur.vfxTimeScale);
      const resumedImpactIds = new Set<string>();
      set((prev) => {
        const nextNobles = hasPendingNobles
          ? prev.nobleVisitEffects
              .filter((n) => isNobleEffectActive(n, now, scale))
              .map((n) => {
                if (!n.pendingReveal) return n;
                if (n.impactId) resumedImpactIds.add(n.impactId);
                return {
                  ...n,
                  pendingReveal: false,
                  startDelayMs: 0,
                  createdAt: now,
                };
              })
          : prev.nobleVisitEffects;
        const nextImpacts = hasPendingNobles
          ? prev.dockImpacts
              .filter((d) => isDockImpactActive(d, now, scale))
              .map((d) => {
                if (!d.pendingReveal && !resumedImpactIds.has(d.id)) return d;
                return {
                  ...d,
                  pendingReveal: false,
                  createdAt: now,
                  triggerAt: now + NOBLE_VISIT_IMPACT_DELAY_MS / scale,
                };
              })
          : prev.dockImpacts;
        return {
          nobleVisitEffects: nextNobles,
          dockImpacts: nextImpacts,
          turnCueSeq: shouldReplayTurnCue ? prev.turnCueSeq + 1 : prev.turnCueSeq,
          turnCueAt: shouldReplayTurnCue ? now : prev.turnCueAt,
          pendingTurnCueReveal: false,
        };
      });
    },

    rebaseNobleEffectClock: (effectId, visibleStartAt) => {
      const cur = get();
      const target = cur.nobleVisitEffects.find((n) => n.id === effectId);
      if (!target) return;
      if (visibleStartAt - target.queuedAt > NOBLE_PENDING_REVEAL_MAX_AGE_MS) {
        return;
      }
      const scale = Math.max(0.05, cur.vfxTimeScale);
      set((prev) => {
        const nextNobles = prev.nobleVisitEffects.map((n) =>
          n.id === effectId
            ? {
                ...n,
                pendingReveal: false,
                startDelayMs: 0,
                createdAt: visibleStartAt,
              }
            : n,
        );
        const nextImpacts = target.impactId
          ? prev.dockImpacts.map((d) =>
              d.id === target.impactId
                ? {
                    ...d,
                    pendingReveal: false,
                    createdAt: visibleStartAt,
                    triggerAt: visibleStartAt + NOBLE_VISIT_IMPACT_DELAY_MS / scale,
                  }
                : d,
            )
          : prev.dockImpacts;
        return {
          nobleVisitEffects: nextNobles,
          dockImpacts: nextImpacts,
        };
      });
    },
  };
});

// Resume any noble coronation VFX that arrived while the user was on another tab/window
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const onForeground = () => {
    if (!document.hidden) {
      useGameStore.getState().resumePendingNobleVisuals();
    }
  };
  document.addEventListener('visibilitychange', onForeground);
  window.addEventListener('focus', onForeground);
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      document.removeEventListener('visibilitychange', onForeground);
      window.removeEventListener('focus', onForeground);
    });
  }
}

// Boot auto-reconnect & URL invite auto-join are now triggered cleanly inside `initPresence()`
// immediately after `USER_AUTHED` confirms the player's persistent unique ID.

// Dev-only VFX verification harness (tree-shaken in production builds)
if (import.meta.env.DEV && typeof window !== 'undefined') {
  const vfxHarness = {
    setTimeScale: (scale: number) => {
      useGameStore.setState({ vfxTimeScale: Math.max(0.05, Math.min(2, scale)) });
    },
    previewCardPurchase: (tier: CardTier = 2, slotIndex = 1) => {
      const state = useGameStore.getState();
      const card =
        state.game.board[tier][slotIndex] ??
        state.game.board[1].find((c): c is DevelopmentCard => c !== null);
      if (!card) return;
      const now = performance.now();
      const scale = Math.max(0.05, state.vfxTimeScale);
      const from = getCardWorldPos(card.tier, slotIndex);
      const to = getPlayerGemSlotWorldPos(0, state.game.players.length, card.bonus);
      const p = state.game.players[0];
      soundEngine.playCardPurchase(card.points);
      useGameStore.setState((prev) => ({
        cardPurchaseEffects: [
          ...prev.cardPurchaseEffects,
          {
            id: `card-vfx-${++cardVfxCounter}`,
            card,
            playerId: p.id,
            playerIndex: 0,
            isHuman: true,
            from,
            to,
            fromReserved: false,
            createdAt: now,
          },
        ],
        dockImpacts: [
          ...prev.dockImpacts,
          {
            id: `impact-${++impactCounter}`,
            kind: 'card',
            playerId: p.id,
            bonus: card.bonus,
            points: card.points,
            triggerAt: now + CARD_PURCHASE_IMPACT_DELAY_MS / scale,
            createdAt: now,
          },
        ],
      }));
    },
    previewNobleVisit: (
      nobleIndex = 1,
      targetPlayerIndex = 0,
      withCardPurchase = false,
    ) => {
      const state = useGameStore.getState();
      const nobles = state.game.nobles;
      const clampedNobleIdx = Math.min(nobleIndex, Math.max(0, nobles.length - 1));
      const noble = nobles[clampedNobleIdx] ?? nobles[0];
      if (!noble) return;
      const pIdx = Math.max(
        0,
        Math.min(state.game.players.length - 1, targetPlayerIndex),
      );
      const p = state.game.players[pIdx];
      if (!p) return;
      const primarySeat = selectPrimaryPlayerIndex(state);
      const visualIdx = toVisualSeatIndex(
        pIdx,
        primarySeat,
        state.game.players.length,
      );
      const now = performance.now();
      const scale = Math.max(0.05, state.vfxTimeScale);
      const from = getNobleWorldPos(clampedNobleIdx, nobles.length);
      const to = getPlayerPrestigeWorldPos(visualIdx, state.game.players.length);
      const startDelayMs = withCardPurchase
        ? NOBLE_VISIT_STAGGER_AFTER_CARD_MS
        : 0;
      const prevNobleIds = nobles.map((n) => n.id);
      const nextNobles = nobles.filter((n) => n.id !== noble.id);
      const nextPlayers = state.game.players.map((pl, idx) =>
        idx === pIdx ? { ...pl, nobles: [...pl.nobles, noble] } : pl,
      );
      soundEngine.playNobleVisit();
      const previewImpactId = `impact-${++impactCounter}`;
      useGameStore.setState((prev) => ({
        game: {
          ...prev.game,
          nobles: nextNobles,
          players: nextPlayers,
        },
        nobleVisitEffects: [
          ...prev.nobleVisitEffects,
          {
            id: `noble-vfx-${++nobleVfxCounter}`,
            noble,
            playerId: p.id,
            playerName: p.name,
            playerIndex: visualIdx,
            recipientSeatIndex: pIdx,
            isLocalSelf: visualIdx === 0,
            isHuman: p.type === 'human',
            from,
            to,
            startDelayMs,
            prevNobleIds,
            impactId: previewImpactId,
            pendingReveal: false,
            queuedAt: now,
            createdAt: now,
          },
        ],
        dockImpacts: [
          ...prev.dockImpacts,
          {
            id: previewImpactId,
            kind: 'noble',
            playerId: p.id,
            points: noble.points,
            nobleId: noble.id,
            nobleName: noble.name,
            pendingReveal: false,
            queuedAt: now,
            triggerAt: now + (startDelayMs + NOBLE_VISIT_IMPACT_DELAY_MS) / scale,
            createdAt: now,
          },
        ],
      }));
    },
    previewVictory: (winnerIndex = 0) => {
      const state = useGameStore.getState();
      const baseGame = state.game;
      const winIdx = Math.max(0, Math.min(baseGame.players.length - 1, winnerIndex));
      const sampleCards = [
        ...(baseGame.board[3].filter(Boolean) as DevelopmentCard[]),
        ...(baseGame.board[2].filter(Boolean) as DevelopmentCard[]),
        ...(baseGame.board[1].filter(Boolean) as DevelopmentCard[]),
      ];
      const nextPlayers = baseGame.players.map((pl, idx) => {
        if (idx === winIdx) {
          return {
            ...pl,
            cards: [
              ...sampleCards.slice(0, 7),
              {
                id: 'preview-win-card',
                tier: 3 as CardTier,
                bonus: 'blue' as GemColor,
                points: 5,
                cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 },
                artVariant: 0,
              },
            ],
            nobles: baseGame.nobles.slice(0, 2),
          };
        }
        return {
          ...pl,
          cards: sampleCards.slice(idx * 2, idx * 2 + 4),
          nobles: idx === (winIdx + 1) % baseGame.players.length ? baseGame.nobles.slice(2, 3) : [],
        };
      });
      const winnerId = nextPlayers[winIdx].id;
      soundEngine.playVictory();
      useGameStore.setState({
        game: {
          ...baseGame,
          phase: 'GAME_OVER',
          round: 14,
          finalRound: true,
          players: nextPlayers,
          winnerIds: [winnerId],
        },
        nobleVisitEffects: [],
        cardPurchaseEffects: [],
      });
    },
    previewYourTurn: (label = '轮到你了') => {
      soundEngine.playYourTurn();
      useGameStore.setState((prev) => ({
        turnCueSeq: prev.turnCueSeq + 1,
        turnCueLabel: label,
        turnCueAt: performance.now(),
        pendingTurnCueReveal: false,
      }));
    },
  };

  (window as unknown as Record<string, unknown>).__SPLENDOR_VFX__ = vfxHarness;

  const params = new URLSearchParams(window.location.search);
  const vfxMode = params.get('vfx');
  if (vfxMode) {
    const slowParam = Number(params.get('slow'));
    if (Number.isFinite(slowParam) && slowParam > 0) {
      vfxHarness.setTimeScale(slowParam);
    }
    window.setTimeout(() => {
      if (vfxMode === 'card') {
        vfxHarness.previewCardPurchase(2, 1);
      } else if (vfxMode === 'noble') {
        vfxHarness.previewNobleVisit(1);
      }
    }, 1900);
  }
}
