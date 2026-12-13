import { GameAction, GameState } from '../game-core';

export const MAX_ROOM_PLAYERS = 4;
export const MIN_ROOM_PLAYERS = 2;

export const DEFAULT_TURN_TIME_LIMIT_SEC = 60;
export const MIN_TURN_TIME_LIMIT_SEC = 10;
export const MAX_TURN_TIME_LIMIT_SEC = 180;
export const TURN_TIME_PRESETS = [30, 45, 60, 90] as const;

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
