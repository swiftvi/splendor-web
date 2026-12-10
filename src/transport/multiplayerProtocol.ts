import { GameAction, GameState } from '../game-core';

export const MAX_ROOM_PLAYERS = 4;
export const MIN_ROOM_PLAYERS = 2;

export interface SeatVoiceState {
  joined: boolean;
  muted: boolean;
}

export type VoiceSignalPayload =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | {
      kind: 'ice';
      candidate: string;
      sdpMid: string | null;
      sdpMLineIndex: number | null;
    };

export interface RoomSeat {
  seatIndex: number;
  playerId: string;
  name: string;
  type: 'human' | 'ai';
  connected: boolean;
  isHost: boolean;
  /** Latest smoothed round-trip latency in ms (null for AI or not yet measured) */
  latencyMs: number | null;
  /** Live WebRTC voice channel state for this player */
  voiceJoined: boolean;
  voiceMuted: boolean;
}

export interface RoomSnapshot {
  roomCode: string;
  status: 'lobby' | 'playing';
  hostSeatIndex: number;
  winningPoints: number;
  seats: RoomSeat[];
  maxPlayers: number;
}

export type ClientMessage =
  | { type: 'CREATE_ROOM'; name: string; winningPoints?: number }
  | { type: 'JOIN_ROOM'; roomCode: string; name: string; seatToken?: string }
  | { type: 'UPDATE_ROOM_SETTINGS'; winningPoints: number }
  | { type: 'RENAME_SEAT'; name: string }
  | { type: 'ADD_AI' }
  | { type: 'REMOVE_SEAT'; seatIndex: number }
  | { type: 'START_GAME' }
  | { type: 'DISPATCH_ACTION'; action: GameAction; expectedSeq?: number }
  | { type: 'REQUEST_SYNC' }
  | { type: 'REMATCH' }
  | { type: 'LEAVE_ROOM' }
  | { type: 'PING'; ts: number; rttMs?: number }
  | { type: 'VOICE_STATE'; joined: boolean; muted: boolean }
  | {
      type: 'VOICE_SIGNAL';
      targetPlayerId: string;
      signal: VoiceSignalPayload;
    };

export type ServerMessage =
  | {
      type: 'ROOM_JOINED';
      room: RoomSnapshot;
      seatIndex: number;
      seatToken: string;
      game: GameState | null;
    }
  | { type: 'ROOM_UPDATE'; room: RoomSnapshot }
  | { type: 'GAME_STATE'; game: GameState }
  /** Ultra-compact (~95 byte) deterministic delta instead of ~22KB full GameState */
  | {
      type: 'ACTION_APPLIED';
      prevSeq: number;
      seq: number;
      action: GameAction;
      hash: number;
    }
  /** Zero-copy fast ACK back to the optimistically-predicted acting client (~45 bytes) */
  | {
      type: 'ACTION_ACK';
      seq: number;
      hash: number;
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
  | {
      type: 'VOICE_SIGNAL';
      fromPlayerId: string;
      signal: VoiceSignalPayload;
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
