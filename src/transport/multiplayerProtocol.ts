import { GameAction, GameState } from '../game-core';

export const MAX_ROOM_PLAYERS = 4;
export const MIN_ROOM_PLAYERS = 2;

export const DEFAULT_TURN_TIME_LIMIT_SEC = 60;
export const MIN_TURN_TIME_LIMIT_SEC = 10;
export const MAX_TURN_TIME_LIMIT_SEC = 180;
export const TURN_TIME_PRESETS = [30, 45, 60, 90] as const;

export const MIN_USERNAME_LENGTH = 1;
export const MAX_USERNAME_LENGTH = 14;
export const INVITE_TTL_MS = 30_000;
export const INVITE_COOLDOWN_MS = 15_000;

export type UserPresenceStatus = 'idle' | 'lobby' | 'playing';

export interface UserProfile {
  userId: string;
  username: string;
  token: string;
}

export interface OnlineUserInfo {
  userId: string;
  username: string;
  status: UserPresenceStatus;
  roomCode: string | null;
  roomSeatCount: number | null;
  roomMaxPlayers: number | null;
}

export interface RoomInvitePayload {
  inviteId: string;
  roomCode: string;
  fromUserId: string;
  fromUsername: string;
  winningPoints: number;
  turnTimeLimitSec: number | null;
  seatCount: number;
  maxPlayers: number;
  expiresInMs: number;
}

export function sanitizeUsername(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, MAX_USERNAME_LENGTH);
}

export function normalizeUsernameKey(raw: string): string {
  return sanitizeUsername(raw).toLowerCase();
}

export function validateUsername(
  raw: string,
): { valid: true; name: string } | { valid: false; reason: string } {
  const cleaned = sanitizeUsername(raw);
  if (cleaned.length < MIN_USERNAME_LENGTH) {
    return { valid: false, reason: '请输入你的唯一 ID（1 至 14 个字符）' };
  }
  if (cleaned.length > MAX_USERNAME_LENGTH) {
    return { valid: false, reason: `ID 最多 ${MAX_USERNAME_LENGTH} 个字符` };
  }
  return { valid: true, name: cleaned };
}

export function clampTurnTimeLimitSec(
  raw: number | null | undefined,
): number | null {
  if (raw === null) return null;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_TURN_TIME_LIMIT_SEC;
  }
  return Math.max(
    MIN_TURN_TIME_LIMIT_SEC,
    Math.min(MAX_TURN_TIME_LIMIT_SEC, Math.round(raw)),
  );
}

/**
 * Skew-immune turn countdown snapshot transmitted over the wire using relative
 * `remainingMs` (clients anchor it to their local monotonic `performance.now()`).
 */
export interface TurnTimerSync {
  limitMs: number;
  remainingMs: number;
  seatIndex: number;
  seq: number;
}

export interface SeatVoiceState {
  joined: boolean;
  muted: boolean;
}

export interface RoomSeat {
  seatIndex: number;
  playerId: string;
  userId?: string;
  name: string;
  type: 'human' | 'ai';
  connected: boolean;
  isHost: boolean;
  /** Latest smoothed round-trip latency in ms (null for AI or not yet measured) */
  latencyMs: number | null;
  /** Live server-relayed voice channel state for this player */
  voiceJoined: boolean;
  voiceMuted: boolean;
}

export interface RoomSnapshot {
  roomCode: string;
  status: 'lobby' | 'playing';
  hostSeatIndex: number;
  winningPoints: number;
  /** Per-turn thinking time limit in seconds, or null when unlimited (disabled) */
  turnTimeLimitSec: number | null;
  /** Active countdown for the current human turn while playing, or null */
  turnTimer: TurnTimerSync | null;
  seats: RoomSeat[];
  maxPlayers: number;
}

export type ClientMessage =
  | { type: 'AUTH_USER'; token?: string; desiredUsername?: string }
  | { type: 'CHECK_USERNAME'; username: string }
  | { type: 'SET_USERNAME'; username: string }
  | {
      type: 'INVITE_USER';
      targetUserId: string;
      winningPoints?: number;
      turnTimeLimitSec?: number | null;
    }
  | { type: 'RESPOND_INVITE'; inviteId: string; accept: boolean }
  | {
      type: 'CREATE_ROOM';
      name: string;
      winningPoints?: number;
      turnTimeLimitSec?: number | null;
    }
  | { type: 'JOIN_ROOM'; roomCode: string; name: string; seatToken?: string }
  | {
      type: 'UPDATE_ROOM_SETTINGS';
      winningPoints?: number;
      turnTimeLimitSec?: number | null;
    }
  | { type: 'RENAME_SEAT'; name: string }
  | { type: 'ADD_AI' }
  | { type: 'REMOVE_SEAT'; seatIndex: number }
  | { type: 'START_GAME' }
  | { type: 'DISPATCH_ACTION'; action: GameAction; expectedSeq?: number }
  | { type: 'REQUEST_SYNC' }
  | { type: 'REMATCH' }
  | { type: 'LEAVE_ROOM' }
  | { type: 'PING'; ts: number; rttMs?: number }
  | { type: 'VOICE_STATE'; joined: boolean; muted: boolean };

export type ServerMessage =
  | {
      type: 'USER_AUTHED';
      user: UserProfile | null;
      onlineUsers: OnlineUserInfo[];
    }
  | { type: 'USER_UPDATED'; user: UserProfile }
  | { type: 'USER_ERROR'; message: string }
  | {
      type: 'USERNAME_CHECK';
      username: string;
      available: boolean;
      reason?: string;
    }
  | { type: 'ONLINE_USERS'; users: OnlineUserInfo[] }
  | {
      type: 'INVITE_SENT';
      inviteId: string;
      targetUserId: string;
      targetUsername: string;
      roomCode: string;
    }
  | { type: 'INVITE_RECEIVED'; invite: RoomInvitePayload }
  | {
      type: 'INVITE_RESPONSE';
      inviteId: string;
      targetUsername: string;
      accepted: boolean;
    }
  | {
      type: 'ROOM_JOINED';
      room: RoomSnapshot;
      seatIndex: number;
      seatToken: string;
      game: GameState | null;
    }
  | { type: 'ROOM_UPDATE'; room: RoomSnapshot }
  | { type: 'GAME_STATE'; game: GameState; turnTimer?: TurnTimerSync | null }
  /** Ultra-compact (~95 byte) deterministic delta instead of ~22KB full GameState */
  | {
      type: 'ACTION_APPLIED';
      prevSeq: number;
      seq: number;
      action: GameAction;
      hash: number;
      /** Compact remaining thinking time in ms for the newly active human seat (omitted when none) */
      t?: number;
      /** Set when this move was automatically executed because the active player timed out */
      timedOutPlayerId?: string;
    }
  /** Zero-copy fast ACK back to the optimistically-predicted acting client (~45 bytes) */
  | {
      type: 'ACTION_ACK';
      seq: number;
      hash: number;
      /** Compact remaining thinking time in ms for the newly active human seat (omitted when none) */
      t?: number;
    }
  /** Ultra-lean live RTT broadcast across room seats */
  | {
      type: 'LATENCY_UPDATE';
      latencies: Record<string, number | null>;
    }
  | {
      type: 'VOICE_ROSTER';
      states: Record<string, SeatVoiceState>;
    }
  | { type: 'ROOM_LEFT' }
  | { type: 'ERROR'; message: string }
  | { type: 'PONG'; ts: number };

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function sanitizePlayerName(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 16);
  return cleaned.length > 0 ? cleaned : fallback;
}
