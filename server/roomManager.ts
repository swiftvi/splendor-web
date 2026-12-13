import { randomInt } from 'node:crypto';
import {
  GameAction,
  GameState,
  PlayerConfig,
  WINNING_POINTS,
  applyAction,
  chooseAiAction,
  clampWinningPoints,
  computeGameStateHash,
  createGame,
} from '../src/game-core';
import {
  ClientMessage,
  DEFAULT_TURN_TIME_LIMIT_SEC,
  MAX_ROOM_PLAYERS,
  MIN_ROOM_PLAYERS,
  RoomSeat,
  RoomSnapshot,
  SeatVoiceState,
  ServerMessage,
  TurnTimerSync,
  clampTurnTimeLimitSec,
  normalizeRoomCode,
  sanitizePlayerName,
} from '../src/transport/multiplayerProtocol';
import { wrapServerVoiceRelayPacket } from '../src/audio/voiceCodec';

export interface ClientConnection {
  readonly id: string;
  send(message: ServerMessage): void;
  /** Optional zero-copy fast path for pre-serialized JSON broadcast payloads */
  sendRaw?(serialized: string): void;
  /** Binary fast path for server-relayed voice audio packets (zero JSON/base64 overhead) */
  sendBinary?(payload: Uint8Array): void;
}

interface InternalSeat {
  playerId: string;
  name: string;
  type: 'human' | 'ai';
  seatToken: string | null;
  connection: ClientConnection | null;
  latencyMs: number | null;
  voiceJoined: boolean;
  voiceMuted: boolean;
}

interface RoomRecord {
  roomCode: string;
  status: 'lobby' | 'playing';
  hostPlayerId: string;
  winningPoints: number;
  turnTimeLimitSec: number | null;
  seats: InternalSeat[];
  game: GameState | null;
  aiTimer: ReturnType<typeof setTimeout> | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  turnDeadlineAt: number | null;
  turnTimerLimitMs: number | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  nextSeatUid: number;
}

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AI_TITLES = ['美第奇商匠', '威尼斯珠宝商', '安特卫普工匠', '佛罗伦萨行商'];

export interface RoomManagerOptions {
  aiDelayMs?: number;
  emptyRoomTtlMs?: number;
  rng?: () => number;
}

/**
 * Pure, authoritative in-memory room manager for Splendor online multiplayer.
 * - Host-configurable winning target score (`5..30`, default `15`)
 * - Compact ~95-byte `ACTION_APPLIED` delta sync + FNV-1a checksum + `ACTION_ACK` fast path
 *   (replaces ~22KB full GameState broadcast per move, cutting wire traffic >200x)
 * - Live per-seat RTT tracking via low-overhead PING/PONG & `LATENCY_UPDATE`
 * - Seamless `seatToken` reconnect & server-side AI turns
 */
export class RoomManager {
  private rooms = new Map<string, RoomRecord>();
  private connRoom = new Map<string, { roomCode: string; playerId: string }>();
  private aiDelayMs: number;
  private emptyRoomTtlMs: number;
  private customRng: (() => number) | null;
  private tokenSeq = 0;

  constructor(options: RoomManagerOptions = {}) {
    this.aiDelayMs = options.aiDelayMs ?? 850;
    this.emptyRoomTtlMs = options.emptyRoomTtlMs ?? 10 * 60 * 1000;
    this.customRng = options.rng ?? null;
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  getRoomSnapshot(roomCode: string): RoomSnapshot | null {
    const room = this.rooms.get(normalizeRoomCode(roomCode));
    return room ? this.toSnapshot(room) : null;
  }

  handleMessage(conn: ClientConnection, msg: ClientMessage): void {
    switch (msg.type) {
      case 'PING':
        // Reply immediately before any bookkeeping so client RTT reflects pure transport latency
        conn.send({ type: 'PONG', ts: msg.ts });
        if (typeof msg.rttMs === 'number' && Number.isFinite(msg.rttMs)) {
          this.recordSeatLatency(conn, msg.rttMs);
        }
        return;
      case 'CREATE_ROOM':
        this.handleCreateRoom(
          conn,
          msg.name,
          msg.winningPoints,
          msg.turnTimeLimitSec,
        );
        return;
      case 'JOIN_ROOM':
        this.handleJoinRoom(conn, msg.roomCode, msg.name, msg.seatToken);
        return;
      case 'UPDATE_ROOM_SETTINGS':
        this.handleUpdateSettings(conn, {
          winningPoints: msg.winningPoints,
          turnTimeLimitSec: msg.turnTimeLimitSec,
        });
        return;
      case 'RENAME_SEAT':
        this.handleRenameSeat(conn, msg.name);
        return;
      case 'ADD_AI':
        this.handleAddAi(conn);
        return;
      case 'REMOVE_SEAT':
        this.handleRemoveSeat(conn, msg.seatIndex);
        return;
      case 'START_GAME':
        this.handleStartGame(conn);
        return;
      case 'DISPATCH_ACTION':
        this.handleDispatchAction(conn, msg.action, msg.expectedSeq);
        return;
      case 'REQUEST_SYNC':
        this.handleRequestSync(conn);
        return;
      case 'REMATCH':
        this.handleRematch(conn);
        return;
      case 'LEAVE_ROOM':
        this.handleLeaveRoom(conn);
        return;
      case 'VOICE_STATE':
        this.handleVoiceState(conn, msg.joined, msg.muted);
        return;
      default:
        conn.send({ type: 'ERROR', message: '未知联机指令' });
    }
  }

  handleDisconnect(conn: ClientConnection): void {
    const binding = this.connRoom.get(conn.id);
    if (!binding) return;
    this.connRoom.delete(conn.id);

    const room = this.rooms.get(binding.roomCode);
    if (!room) return;

    const seat = room.seats.find((s) => s.playerId === binding.playerId);
    if (seat && seat.connection?.id === conn.id) {
      const wasInVoice = seat.voiceJoined;
      seat.connection = null;
      seat.latencyMs = null;
      seat.voiceJoined = false;
      seat.voiceMuted = false;
      this.broadcastRoomUpdate(room);
      if (wasInVoice) {
        this.broadcastVoiceRoster(room);
      }
      this.scheduleCleanupIfAbandoned(room);
    }
  }

  dispose(): void {
    for (const room of this.rooms.values()) {
      this.clearRoomTimers(room);
    }
    this.rooms.clear();
    this.connRoom.clear();
  }

  private recordSeatLatency(conn: ClientConnection, rawRttMs: number): void {
    const ctx = this.getConnContext(conn);
    if (!ctx) return;
    const clamped = Math.max(0, Math.min(9999, rawRttMs));
    const rounded =
      clamped < 10 ? Math.round(clamped * 10) / 10 : Math.round(clamped);

    const prev = ctx.seat.latencyMs;
    const changed =
      prev === null ||
      Math.abs(prev - rounded) >= (rounded < 10 ? 0.3 : 2);
    ctx.seat.latencyMs = rounded;

    if (changed) {
      this.broadcastLatencyUpdate(ctx.room);
    }
  }

  private handleCreateRoom(
    conn: ClientConnection,
    rawName: string,
    rawWinningPoints?: number,
    rawTurnTimeLimitSec?: number | null,
  ): void {
    this.detachConnectionIfNeeded(conn, true);

    const roomCode = this.generateUniqueRoomCode();
    const playerId = 'p1';
    const seatToken = this.generateSeatToken();
    const hostSeat: InternalSeat = {
      playerId,
      name: sanitizePlayerName(rawName, '房主'),
      type: 'human',
      seatToken,
      connection: conn,
      latencyMs: null,
      voiceJoined: false,
      voiceMuted: false,
    };

    const turnTimeLimitSec =
      rawTurnTimeLimitSec === undefined
        ? DEFAULT_TURN_TIME_LIMIT_SEC
        : clampTurnTimeLimitSec(rawTurnTimeLimitSec);

    const room: RoomRecord = {
      roomCode,
      status: 'lobby',
      hostPlayerId: playerId,
      winningPoints: clampWinningPoints(rawWinningPoints ?? WINNING_POINTS),
      turnTimeLimitSec,
      seats: [hostSeat],
      game: null,
      aiTimer: null,
      turnTimer: null,
      turnDeadlineAt: null,
      turnTimerLimitMs: null,
      cleanupTimer: null,
      nextSeatUid: 2,
    };

    this.rooms.set(roomCode, room);
    this.connRoom.set(conn.id, { roomCode, playerId });

    conn.send({
      type: 'ROOM_JOINED',
      room: this.toSnapshot(room),
      seatIndex: 0,
      seatToken,
      game: null,
    });
  }

  private handleJoinRoom(
    conn: ClientConnection,
    rawRoomCode: string,
    rawName: string,
    seatToken?: string,
  ): void {
    const roomCode = normalizeRoomCode(rawRoomCode);
    if (!roomCode) {
      conn.send({ type: 'ERROR', message: '请输入有效的房间号' });
      return;
    }

    const room = this.rooms.get(roomCode);
    if (!room) {
      conn.send({ type: 'ERROR', message: `房间 ${roomCode} 不存在或已关闭` });
      return;
    }

    this.clearCleanupTimer(room);

    // Attempt reconnect via existing seatToken (works in both lobby and active match)
    if (seatToken) {
      const existingIdx = room.seats.findIndex(
        (s) => s.type === 'human' && s.seatToken === seatToken,
      );
      if (existingIdx >= 0) {
        const seat = room.seats[existingIdx];
        if (seat.connection && seat.connection.id !== conn.id) {
          this.connRoom.delete(seat.connection.id);
        }
        this.detachConnectionIfNeeded(conn, false);
        seat.connection = conn;
        this.connRoom.set(conn.id, { roomCode, playerId: seat.playerId });

        conn.send({
          type: 'ROOM_JOINED',
          room: this.toSnapshot(room),
          seatIndex: existingIdx,
          seatToken,
          game: room.game,
        });
        this.broadcastRoomUpdate(room, conn.id);
        return;
      }
    }

    if (room.status !== 'lobby') {
      conn.send({ type: 'ERROR', message: '该房间对局已开始，无法新加入' });
      return;
    }

    if (room.seats.length >= MAX_ROOM_PLAYERS) {
      conn.send({
        type: 'ERROR',
        message: `房间人数已满（最多 ${MAX_ROOM_PLAYERS} 人）`,
      });
      return;
    }

    this.detachConnectionIfNeeded(conn, true);

    const seatNumber = room.seats.length + 1;
    const playerId = `p${room.nextSeatUid++}`;
    const newToken = this.generateSeatToken();
    const newSeat: InternalSeat = {
      playerId,
      name: sanitizePlayerName(rawName, `玩家 ${seatNumber}`),
      type: 'human',
      seatToken: newToken,
      connection: conn,
      latencyMs: null,
      voiceJoined: false,
      voiceMuted: false,
    };

    room.seats.push(newSeat);
    const seatIndex = room.seats.length - 1;
    this.connRoom.set(conn.id, { roomCode, playerId });

    conn.send({
      type: 'ROOM_JOINED',
      room: this.toSnapshot(room),
      seatIndex,
      seatToken: newToken,
      game: null,
    });
    this.broadcastRoomUpdate(room, conn.id);
  }

  private handleUpdateSettings(
    conn: ClientConnection,
    settings: {
      winningPoints?: number;
      turnTimeLimitSec?: number | null;
    },
  ): void {
    const ctx = this.requireHostInLobby(conn);
    if (!ctx) return;

    let changed = false;
    if (settings.winningPoints !== undefined) {
      const nextWinningPoints = clampWinningPoints(settings.winningPoints);
      if (ctx.room.winningPoints !== nextWinningPoints) {
        ctx.room.winningPoints = nextWinningPoints;
        changed = true;
      }
    }
    if (settings.turnTimeLimitSec !== undefined) {
      const nextTurnTimeLimitSec = clampTurnTimeLimitSec(
        settings.turnTimeLimitSec,
      );
      if (ctx.room.turnTimeLimitSec !== nextTurnTimeLimitSec) {
        ctx.room.turnTimeLimitSec = nextTurnTimeLimitSec;
        changed = true;
      }
    }

    if (changed) {
      this.broadcastRoomUpdate(ctx.room);
    }
  }

  private handleRenameSeat(conn: ClientConnection, rawName: string): void {
    const ctx = this.getConnContext(conn);
    if (!ctx) return;
    if (ctx.room.status !== 'lobby') {
      conn.send({ type: 'ERROR', message: '对局开始后无法修改昵称' });
      return;
    }
    const sanitized = sanitizePlayerName(rawName, ctx.seat.name);
    if (sanitized === ctx.seat.name) return;
    ctx.seat.name = sanitized;
    this.broadcastRoomUpdate(ctx.room);
  }

  private handleAddAi(conn: ClientConnection): void {
    const ctx = this.requireHostInLobby(conn);
    if (!ctx) return;
    const { room } = ctx;

    if (room.seats.length >= MAX_ROOM_PLAYERS) {
      conn.send({
        type: 'ERROR',
        message: `房间最多支持 ${MAX_ROOM_PLAYERS} 位玩家`,
      });
      return;
    }

    const aiCount = room.seats.filter((s) => s.type === 'ai').length;
    const aiName = AI_TITLES[aiCount % AI_TITLES.length];
    const playerId = `ai-${room.nextSeatUid++}`;

    room.seats.push({
      playerId,
      name: aiName,
      type: 'ai',
      seatToken: null,
      connection: null,
      latencyMs: null,
      voiceJoined: false,
      voiceMuted: false,
    });

    this.broadcastRoomUpdate(room);
  }

  private handleRemoveSeat(conn: ClientConnection, seatIndex: number): void {
    const ctx = this.requireHostInLobby(conn);
    if (!ctx) return;
    const { room } = ctx;

    if (seatIndex < 0 || seatIndex >= room.seats.length) {
      conn.send({ type: 'ERROR', message: '无效席位编号' });
      return;
    }

    const target = room.seats[seatIndex];
    if (target.playerId === room.hostPlayerId) {
      conn.send({ type: 'ERROR', message: '无法移除房主自身' });
      return;
    }

    room.seats.splice(seatIndex, 1);

    if (target.connection) {
      this.connRoom.delete(target.connection.id);
      target.connection.send({ type: 'ROOM_LEFT' });
      target.connection.send({ type: 'ERROR', message: '你已被房主移出房间' });
    }

    this.syncSeatsAfterReorder(room);
  }

  private handleStartGame(conn: ClientConnection): void {
    const ctx = this.requireHostInLobby(conn);
    if (!ctx) return;
    const { room } = ctx;

    if (room.seats.length < MIN_ROOM_PLAYERS) {
      conn.send({
        type: 'ERROR',
        message: `至少需要 ${MIN_ROOM_PLAYERS} 位玩家才能开局（可添加 AI 补位）`,
      });
      return;
    }

    this.launchRoomMatch(room);
  }

  private handleRematch(conn: ClientConnection): void {
    const ctx = this.getConnContext(conn);
    if (!ctx) {
      conn.send({ type: 'ERROR', message: '尚未加入联机房间' });
      return;
    }
    const { room, seat } = ctx;
    if (seat.playerId !== room.hostPlayerId) {
      conn.send({ type: 'ERROR', message: '只有房主可以发起再来一局' });
      return;
    }
    if (room.seats.length < MIN_ROOM_PLAYERS) {
      conn.send({ type: 'ERROR', message: '玩家人数不足，无法开局' });
      return;
    }
    this.launchRoomMatch(room);
  }

  private handleDispatchAction(
    conn: ClientConnection,
    action: GameAction,
    expectedSeq?: number,
  ): void {
    const ctx = this.getConnContext(conn);
    if (!ctx) {
      conn.send({ type: 'ERROR', message: '尚未加入联机房间' });
      return;
    }

    const { room, seatIndex, seat } = ctx;
    if (room.status !== 'playing' || !room.game) {
      conn.send({ type: 'ERROR', message: '房间对局尚未开始' });
      return;
    }

    if (room.game.phase === 'GAME_OVER') {
      conn.send({ type: 'ERROR', message: '对局已经结束' });
      return;
    }

    if (room.game.currentPlayerIndex !== seatIndex || seat.type !== 'human') {
      conn.send({ type: 'ERROR', message: '尚未轮到你的回合' });
      return;
    }

    // If caller acted on a stale sequence number, push authoritative resync immediately
    if (expectedSeq !== undefined && expectedSeq !== room.game.seq) {
      conn.send({
        type: 'GAME_STATE',
        game: room.game,
        turnTimer: this.getTurnTimerSync(room),
      });
      return;
    }

    try {
      const prevPlayerIndex = room.game.currentPlayerIndex;
      const prevRemainingMs =
        room.turnDeadlineAt !== null
          ? Math.max(0, room.turnDeadlineAt - Date.now())
          : null;
      this.clearAiTimer(room);
      this.clearTurnTimer(room);
      const prevSeq = room.game.seq;
      room.game = applyAction(room.game, action);
      const hash = computeGameStateHash(room.game);

      const samePlayerSubphase =
        room.game.phase !== 'GAME_OVER' &&
        room.game.currentPlayerIndex === prevPlayerIndex;
      this.scheduleTurnDrivers(room, {
        preserveGraceMs: samePlayerSubphase ? prevRemainingMs : null,
      });
      const turnTimer = this.getTurnTimerSync(room);
      const timerRemField = turnTimer ? { t: turnTimer.remainingMs } : {};

      // Fast ACK (~52B) back to the optimistically-predicted acting client
      conn.send({
        type: 'ACTION_ACK',
        seq: room.game.seq,
        hash,
        ...timerRemField,
      });

      // Ultra-compact (~115B) deterministic delta broadcast to all other players (>95x smaller than full GameState)
      this.broadcastMessage(
        room,
        {
          type: 'ACTION_APPLIED',
          prevSeq,
          seq: room.game.seq,
          action,
          hash,
          ...timerRemField,
        },
        conn.id,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : '非法操作';
      conn.send({ type: 'ERROR', message });
    }
  }

  private handleRequestSync(conn: ClientConnection): void {
    const ctx = this.getConnContext(conn);
    if (!ctx || !ctx.room.game) return;
    conn.send({
      type: 'GAME_STATE',
      game: ctx.room.game,
      turnTimer: this.getTurnTimerSync(ctx.room),
    });
  }

  private handleVoiceState(
    conn: ClientConnection,
    joined: boolean,
    muted: boolean,
  ): void {
    const ctx = this.getConnContext(conn);
    if (!ctx) return;
    const nextJoined = Boolean(joined);
    const nextMuted = nextJoined ? Boolean(muted) : false;
    if (
      ctx.seat.voiceJoined === nextJoined &&
      ctx.seat.voiceMuted === nextMuted
    ) {
      return;
    }
    ctx.seat.voiceJoined = nextJoined;
    ctx.seat.voiceMuted = nextMuted;
    this.broadcastVoiceRoster(ctx.room);
  }

  /**
   * Relays an authenticated binary voice audio frame directly to all other
   * connected, voice-joined human seats in the exact same room.
   * Zero P2P NAT failures, zero JSON serialization, and strict room/mute isolation.
   */
  handleVoiceBinary(conn: ClientConnection, frame: Uint8Array): void {
    const ctx = this.getConnContext(conn);
    if (!ctx) return;
    if (!ctx.seat.voiceJoined || ctx.seat.voiceMuted) return;

    const relayed = wrapServerVoiceRelayPacket(ctx.seat.playerId, frame);
    if (!relayed) return;

    for (const seat of ctx.room.seats) {
      if (
        seat.type !== 'human' ||
        seat.playerId === ctx.seat.playerId ||
        !seat.voiceJoined ||
        !seat.connection?.sendBinary
      ) {
        continue;
      }
      seat.connection.sendBinary(relayed);
    }
  }

  private handleLeaveRoom(conn: ClientConnection): void {
    const removed = this.detachConnectionIfNeeded(conn, true);
    if (removed) {
      conn.send({ type: 'ROOM_LEFT' });
    }
  }

  private detachConnectionIfNeeded(
    conn: ClientConnection,
    explicitLeave: boolean,
  ): boolean {
    const binding = this.connRoom.get(conn.id);
    if (!binding) return false;
    this.connRoom.delete(conn.id);

    const room = this.rooms.get(binding.roomCode);
    if (!room) return true;

    const idx = room.seats.findIndex((s) => s.playerId === binding.playerId);
    if (idx < 0) return true;

    const seat = room.seats[idx];

    if (explicitLeave && room.status === 'lobby') {
      room.seats.splice(idx, 1);

      const remainingHumans = room.seats.filter((s) => s.type === 'human');
      if (remainingHumans.length === 0) {
        this.destroyRoom(room);
        return true;
      }

      if (room.hostPlayerId === seat.playerId) {
        room.hostPlayerId = remainingHumans[0].playerId;
      }
      this.syncSeatsAfterReorder(room);
      return true;
    }

    if (seat.connection?.id === conn.id) {
      const wasInVoice = seat.voiceJoined;
      seat.connection = null;
      seat.latencyMs = null;
      seat.voiceJoined = false;
      seat.voiceMuted = false;
      this.broadcastRoomUpdate(room);
      if (wasInVoice) {
        this.broadcastVoiceRoster(room);
      }
      this.scheduleCleanupIfAbandoned(room);
    }
    return true;
  }

  private launchRoomMatch(room: RoomRecord): void {
    this.clearAiTimer(room);
    this.clearTurnTimer(room);
    // Randomize every player's seat & turn order fairly on every match start and rematch
    this.shuffleSeats(room.seats);
    const players: PlayerConfig[] = room.seats.map((s) => ({
      id: s.playerId,
      name: s.name,
      type: s.type,
    }));
    room.status = 'playing';
    room.game = createGame({
      players,
      winningPoints: room.winningPoints,
    });

    this.scheduleTurnDrivers(room);
    this.broadcastRoomUpdate(room);
    this.broadcastGameState(room);
  }

  /**
   * Coordinates both server-side AI turns and human per-turn thinking countdowns.
   * Always invoked BEFORE broadcasting state/delta so every client receives exact `turnTimer`.
   */
  private scheduleTurnDrivers(
    room: RoomRecord,
    options?: { preserveGraceMs?: number | null },
  ): void {
    this.clearAiTimer(room);
    this.clearTurnTimer(room);
    if (room.status !== 'playing' || !room.game || room.game.phase === 'GAME_OVER') {
      return;
    }
    const current = room.game.players[room.game.currentPlayerIndex];
    if (!current) return;

    if (current.type === 'ai') {
      this.scheduleAiIfNeeded(room);
      return;
    }

    if (room.turnTimeLimitSec === null) return;

    const fullLimitMs = room.turnTimeLimitSec * 1000;
    const graceMs = options?.preserveGraceMs;
    const durationMs =
      graceMs !== undefined && graceMs !== null
        ? Math.min(fullLimitMs, Math.max(graceMs, Math.min(fullLimitMs, 15_000)))
        : fullLimitMs;

    room.turnTimerLimitMs = durationMs > fullLimitMs ? durationMs : fullLimitMs;
    room.turnDeadlineAt = Date.now() + durationMs;
    room.turnTimer = setTimeout(() => {
      this.handleTurnTimeout(room, false);
    }, durationMs);
  }

  /**
   * Authoritatively resolves a timed-out human turn using a valid AI-chosen action so
   * an AFK/disconnected player can never stall the room. If that auto-action triggers an
   * immediate subphase (`DISCARD_TOKENS` / `CHOOSE_NOBLE`) for the same timed-out player,
   * chains a fast 450ms follow-up resolution automatically.
   */
  private handleTurnTimeout(room: RoomRecord, isSubphaseFollowUp: boolean): void {
    room.turnTimer = null;
    room.turnDeadlineAt = null;
    room.turnTimerLimitMs = null;

    if (room.status !== 'playing' || !room.game || room.game.phase === 'GAME_OVER') {
      return;
    }

    const timedOutSeatIndex = room.game.currentPlayerIndex;
    const timedOutPlayer = room.game.players[timedOutSeatIndex];
    if (!timedOutPlayer || timedOutPlayer.type !== 'human') {
      this.scheduleTurnDrivers(room);
      return;
    }

    const prevSeq = room.game.seq;
    const autoAction = chooseAiAction(room.game);
    room.game = applyAction(room.game, autoAction);
    const hash = computeGameStateHash(room.game);

    const sameTimedOutStillActive =
      room.game.phase !== 'GAME_OVER' &&
      room.game.currentPlayerIndex === timedOutSeatIndex;

    if (sameTimedOutStillActive) {
      // Finish follow-up DISCARD_TOKENS / CHOOSE_NOBLE for this timed-out player cleanly
      room.turnTimer = setTimeout(() => {
        this.handleTurnTimeout(room, true);
      }, 450);
    } else {
      this.scheduleTurnDrivers(room);
    }

    const turnTimer = this.getTurnTimerSync(room);
    this.broadcastMessage(room, {
      type: 'ACTION_APPLIED',
      prevSeq,
      seq: room.game.seq,
      action: autoAction,
      hash,
      ...(turnTimer ? { t: turnTimer.remainingMs } : {}),
      ...(isSubphaseFollowUp ? {} : { timedOutPlayerId: timedOutPlayer.id }),
    });
  }

  private getTurnTimerSync(room: RoomRecord): TurnTimerSync | null {
    if (
      room.status !== 'playing' ||
      !room.game ||
      room.game.phase === 'GAME_OVER' ||
      room.turnTimeLimitSec === null ||
      room.turnDeadlineAt === null
    ) {
      return null;
    }
    const active = room.game.players[room.game.currentPlayerIndex];
    if (!active || active.type !== 'human') return null;

    const limitMs = room.turnTimerLimitMs ?? room.turnTimeLimitSec * 1000;
    const remainingMs = Math.max(0, room.turnDeadlineAt - Date.now());
    return {
      limitMs,
      remainingMs,
      seatIndex: room.game.currentPlayerIndex,
      seq: room.game.seq,
    };
  }

  /** Unbiased Fisher-Yates shuffle backed by hardware CSPRNG (`crypto.randomInt`) */
  private shuffleSeats(seats: InternalSeat[]): void {
    for (let i = seats.length - 1; i > 0; i--) {
      const j = this.nextRandomInt(i + 1);
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
  }

  private nextRandomInt(bound: number): number {
    if (bound <= 1) return 0;
    if (this.customRng) {
      const sample = this.customRng();
      return Math.min(bound - 1, Math.max(0, Math.floor(sample * bound)));
    }
    return randomInt(0, bound);
  }

  private scheduleAiIfNeeded(room: RoomRecord): void {
    if (!room.game || room.game.phase === 'GAME_OVER') return;
    const current = room.game.players[room.game.currentPlayerIndex];
    if (!current || current.type !== 'ai') return;

    this.clearAiTimer(room);
    room.aiTimer = setTimeout(() => {
      room.aiTimer = null;
      if (!room.game || room.game.phase === 'GAME_OVER') return;
      const active = room.game.players[room.game.currentPlayerIndex];
      if (!active || active.type !== 'ai') return;

      const prevSeq = room.game.seq;
      const aiAction = chooseAiAction(room.game);
      room.game = applyAction(room.game, aiAction);
      const hash = computeGameStateHash(room.game);

      this.scheduleTurnDrivers(room);
      const turnTimer = this.getTurnTimerSync(room);
      this.broadcastMessage(room, {
        type: 'ACTION_APPLIED',
        prevSeq,
        seq: room.game.seq,
        action: aiAction,
        hash,
        ...(turnTimer ? { t: turnTimer.remainingMs } : {}),
      });
    }, this.aiDelayMs);
  }

  private syncSeatsAfterReorder(room: RoomRecord): void {
    const snapshot = this.toSnapshot(room);
    room.seats.forEach((seat, seatIndex) => {
      if (seat.connection && seat.seatToken) {
        seat.connection.send({
          type: 'ROOM_JOINED',
          room: snapshot,
          seatIndex,
          seatToken: seat.seatToken,
          game: room.game,
        });
      }
    });
  }

  /** Serializes JSON once when sockets support `sendRaw`, eliminating N-1 redundant stringifications */
  private broadcastMessage(
    room: RoomRecord,
    message: ServerMessage,
    excludeConnId?: string,
  ): void {
    let serialized: string | null = null;
    for (const seat of room.seats) {
      const conn = seat.connection;
      if (!conn || conn.id === excludeConnId) continue;
      if (conn.sendRaw) {
        if (serialized === null) {
          serialized = JSON.stringify(message);
        }
        conn.sendRaw(serialized);
      } else {
        conn.send(message);
      }
    }
  }

  private broadcastRoomUpdate(room: RoomRecord, excludeConnId?: string): void {
    this.broadcastMessage(
      room,
      { type: 'ROOM_UPDATE', room: this.toSnapshot(room) },
      excludeConnId,
    );
  }

  private broadcastLatencyUpdate(room: RoomRecord): void {
    const latencies: Record<string, number | null> = {};
    for (const seat of room.seats) {
      latencies[seat.playerId] = seat.latencyMs;
    }
    this.broadcastMessage(room, { type: 'LATENCY_UPDATE', latencies });
  }

  private broadcastVoiceRoster(room: RoomRecord): void {
    const states: Record<string, SeatVoiceState> = {};
    for (const seat of room.seats) {
      if (seat.type === 'human') {
        states[seat.playerId] = {
          joined: seat.voiceJoined,
          muted: seat.voiceMuted,
        };
      }
    }
    this.broadcastMessage(room, { type: 'VOICE_ROSTER', states });
  }

  private broadcastGameState(room: RoomRecord): void {
    if (!room.game) return;
    this.broadcastMessage(room, {
      type: 'GAME_STATE',
      game: room.game,
      turnTimer: this.getTurnTimerSync(room),
    });
  }

  private requireHostInLobby(
    conn: ClientConnection,
  ): { room: RoomRecord; seat: InternalSeat; seatIndex: number } | null {
    const ctx = this.getConnContext(conn);
    if (!ctx) {
      conn.send({ type: 'ERROR', message: '尚未加入联机房间' });
      return null;
    }
    if (ctx.seat.playerId !== ctx.room.hostPlayerId) {
      conn.send({ type: 'ERROR', message: '只有房主可以管理房间' });
      return null;
    }
    if (ctx.room.status !== 'lobby') {
      conn.send({ type: 'ERROR', message: '对局进行中无法修改席位或规则' });
      return null;
    }
    return ctx;
  }

  private getConnContext(
    conn: ClientConnection,
  ): { room: RoomRecord; seat: InternalSeat; seatIndex: number } | null {
    const binding = this.connRoom.get(conn.id);
    if (!binding) return null;
    const room = this.rooms.get(binding.roomCode);
    if (!room) return null;
    const seatIndex = room.seats.findIndex(
      (s) => s.playerId === binding.playerId,
    );
    if (seatIndex < 0) return null;
    return { room, seat: room.seats[seatIndex], seatIndex };
  }

  private toSnapshot(room: RoomRecord): RoomSnapshot {
    const hostSeatIndex = Math.max(
      0,
      room.seats.findIndex((s) => s.playerId === room.hostPlayerId),
    );
    const seats: RoomSeat[] = room.seats.map((seat, seatIndex) => ({
      seatIndex,
      playerId: seat.playerId,
      name: seat.name,
      type: seat.type,
      connected: seat.type === 'ai' ? true : seat.connection !== null,
      isHost: seat.playerId === room.hostPlayerId,
      latencyMs: seat.type === 'ai' ? null : seat.latencyMs,
      voiceJoined: seat.type === 'ai' ? false : seat.voiceJoined,
      voiceMuted: seat.type === 'ai' ? false : seat.voiceMuted,
    }));
    return {
      roomCode: room.roomCode,
      status: room.status,
      hostSeatIndex,
      winningPoints: room.winningPoints,
      turnTimeLimitSec: room.turnTimeLimitSec,
      turnTimer: this.getTurnTimerSync(room),
      seats,
      maxPlayers: MAX_ROOM_PLAYERS,
    };
  }

  private scheduleCleanupIfAbandoned(room: RoomRecord): void {
    const anyHumanConnected = room.seats.some(
      (s) => s.type === 'human' && s.connection !== null,
    );
    if (anyHumanConnected) {
      this.clearCleanupTimer(room);
      return;
    }
    this.clearCleanupTimer(room);
    room.cleanupTimer = setTimeout(() => {
      room.cleanupTimer = null;
      const stillAnyConnected = room.seats.some(
        (s) => s.type === 'human' && s.connection !== null,
      );
      if (!stillAnyConnected) {
        this.destroyRoom(room);
      }
    }, this.emptyRoomTtlMs);
  }

  private destroyRoom(room: RoomRecord): void {
    this.clearRoomTimers(room);
    for (const seat of room.seats) {
      if (seat.connection) {
        this.connRoom.delete(seat.connection.id);
      }
    }
    this.rooms.delete(room.roomCode);
  }

  private clearAiTimer(room: RoomRecord): void {
    if (room.aiTimer !== null) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
    }
  }

  private clearCleanupTimer(room: RoomRecord): void {
    if (room.cleanupTimer !== null) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
  }

  private clearTurnTimer(room: RoomRecord): void {
    if (room.turnTimer !== null) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnDeadlineAt = null;
    room.turnTimerLimitMs = null;
  }

  private clearRoomTimers(room: RoomRecord): void {
    this.clearAiTimer(room);
    this.clearTurnTimer(room);
    this.clearCleanupTimer(room);
  }

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 64; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        const idx = this.nextRandomInt(ROOM_CODE_CHARS.length);
        code += ROOM_CODE_CHARS[idx];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `R${Date.now().toString(36).slice(-3).toUpperCase()}`;
  }

  private generateSeatToken(): string {
    this.tokenSeq += 1;
    const rand = this.nextRandomInt(1_000_000_000).toString(36);
    return `st_${this.tokenSeq.toString(36)}_${rand}`;
  }
}
