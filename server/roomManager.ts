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
  INVITE_COOLDOWN_MS,
  INVITE_TTL_MS,
  MAX_ROOM_PLAYERS,
  MIN_ROOM_PLAYERS,
  OnlineUserInfo,
  RoomInvitePayload,
  RoomSeat,
  RoomSnapshot,
  SeatVoiceState,
  ServerMessage,
  TurnTimerSync,
  UserPresenceStatus,
  clampTurnTimeLimitSec,
  normalizeRoomCode,
  sanitizePlayerName,
} from '../src/transport/multiplayerProtocol';
import { wrapServerVoiceRelayPacket } from '../src/audio/voiceCodec';
import { UserRegistry } from './userRegistry';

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
  userId?: string;
  name: string;
  type: 'human' | 'ai';
  seatToken: string | null;
  connection: ClientConnection | null;
  latencyMs: number | null;
  voiceJoined: boolean;
  voiceMuted: boolean;
}

interface InternalInvite {
  inviteId: string;
  roomCode: string;
  fromUserId: string;
  targetUserId: string;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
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
  userRegistry?: UserRegistry;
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
  private allConnections = new Map<string, ClientConnection>();
  private connUser = new Map<string, string>();
  private userConns = new Map<string, Set<string>>();
  private pendingInvites = new Map<string, InternalInvite>();
  private inviteCooldowns = new Map<string, number>();
  private readonly userRegistry: UserRegistry;
  private aiDelayMs: number;
  private emptyRoomTtlMs: number;
  private customRng: (() => number) | null;
  private tokenSeq = 0;
  private inviteSeq = 0;

  constructor(options: RoomManagerOptions = {}) {
    this.aiDelayMs = options.aiDelayMs ?? 850;
    this.emptyRoomTtlMs = options.emptyRoomTtlMs ?? 10 * 60 * 1000;
    this.customRng = options.rng ?? null;
    this.userRegistry = options.userRegistry ?? new UserRegistry(null);
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  getOnlineUsersSnapshot(): OnlineUserInfo[] {
    const rank: Record<UserPresenceStatus, number> = {
      idle: 0,
      lobby: 1,
      playing: 2,
    };
    const list: OnlineUserInfo[] = [];
    for (const [userId, connIds] of this.userConns.entries()) {
      if (connIds.size === 0) continue;
      const profile = this.userRegistry.getByUserId(userId);
      if (!profile) continue;

      let status: UserPresenceStatus = 'idle';
      let roomCode: string | null = null;
      let roomSeatCount: number | null = null;
      let roomMaxPlayers: number | null = null;

      for (const cid of connIds) {
        const binding = this.connRoom.get(cid);
        if (!binding) continue;
        const room = this.rooms.get(binding.roomCode);
        if (!room) continue;
        const candidateStatus: UserPresenceStatus =
          room.status === 'playing' ? 'playing' : 'lobby';
        if (
          status === 'idle' ||
          (status === 'lobby' && candidateStatus === 'playing')
        ) {
          status = candidateStatus;
          roomCode = room.roomCode;
          roomSeatCount = room.seats.length;
          roomMaxPlayers = MAX_ROOM_PLAYERS;
        }
      }

      list.push({
        userId: profile.userId,
        username: profile.username,
        status,
        roomCode,
        roomSeatCount,
        roomMaxPlayers,
      });
    }

    list.sort((a, b) => {
      if (rank[a.status] !== rank[b.status]) {
        return rank[a.status] - rank[b.status];
      }
      return a.username.localeCompare(b.username, 'zh-Hans-CN');
    });
    return list;
  }

  handleConnect(conn: ClientConnection): void {
    this.allConnections.set(conn.id, conn);
  }

  getRoomSnapshot(roomCode: string): RoomSnapshot | null {
    const room = this.rooms.get(normalizeRoomCode(roomCode));
    return room ? this.toSnapshot(room) : null;
  }

  handleMessage(conn: ClientConnection, msg: ClientMessage): void {
    if (!this.allConnections.has(conn.id)) {
      this.allConnections.set(conn.id, conn);
    }
    switch (msg.type) {
      case 'AUTH_USER':
        this.handleAuthUser(conn, msg.token, msg.desiredUsername);
        return;
      case 'CHECK_USERNAME':
        this.handleCheckUsername(conn, msg.username);
        return;
      case 'SET_USERNAME':
        this.handleSetUsername(conn, msg.username);
        return;
      case 'INVITE_USER':
        this.handleInviteUser(
          conn,
          msg.targetUserId,
          msg.winningPoints,
          msg.turnTimeLimitSec,
        );
        return;
      case 'RESPOND_INVITE':
        this.handleRespondInvite(conn, msg.inviteId, msg.accept);
        return;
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
    this.allConnections.delete(conn.id);
    const disconnectedUserId = this.connUser.get(conn.id);
    let presenceChanged = false;
    if (disconnectedUserId) {
      this.connUser.delete(conn.id);
      const set = this.userConns.get(disconnectedUserId);
      if (set) {
        set.delete(conn.id);
        if (set.size === 0) {
          this.userConns.delete(disconnectedUserId);
          presenceChanged = true;
        }
      }
    }

    const binding = this.connRoom.get(conn.id);
    if (binding) {
      this.connRoom.delete(conn.id);
      const room = this.rooms.get(binding.roomCode);
      if (room) {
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
          presenceChanged = true;
        }
      }
    }

    if (presenceChanged) {
      this.broadcastOnlineUsers();
    }
  }

  dispose(): void {
    for (const room of this.rooms.values()) {
      this.clearRoomTimers(room);
    }
    for (const inv of this.pendingInvites.values()) {
      clearTimeout(inv.timer);
    }
    this.pendingInvites.clear();
    this.inviteCooldowns.clear();
    this.rooms.clear();
    this.connRoom.clear();
    this.allConnections.clear();
    this.connUser.clear();
    this.userConns.clear();
  }

  private bindConnectionToUser(conn: ClientConnection, userId: string): void {
    const prevUserId = this.connUser.get(conn.id);
    if (prevUserId && prevUserId !== userId) {
      const prevSet = this.userConns.get(prevUserId);
      if (prevSet) {
        prevSet.delete(conn.id);
        if (prevSet.size === 0) this.userConns.delete(prevUserId);
      }
    }
    this.connUser.set(conn.id, userId);
    let set = this.userConns.get(userId);
    if (!set) {
      set = new Set();
      this.userConns.set(userId, set);
    }
    set.add(conn.id);
  }

  private sendToUser(userId: string, message: ServerMessage): void {
    const connIds = this.userConns.get(userId);
    if (!connIds || connIds.size === 0) return;
    let serialized: string | null = null;
    for (const cid of connIds) {
      const conn = this.allConnections.get(cid);
      if (!conn) continue;
      if (conn.sendRaw) {
        if (serialized === null) serialized = JSON.stringify(message);
        conn.sendRaw(serialized);
      } else {
        conn.send(message);
      }
    }
  }

  private broadcastOnlineUsers(excludeConnId?: string): void {
    const users = this.getOnlineUsersSnapshot();
    const message: ServerMessage = { type: 'ONLINE_USERS', users };
    let serialized: string | null = null;
    for (const conn of this.allConnections.values()) {
      if (conn.id === excludeConnId) continue;
      if (conn.sendRaw) {
        if (serialized === null) serialized = JSON.stringify(message);
        conn.sendRaw(serialized);
      } else {
        conn.send(message);
      }
    }
  }

  private handleAuthUser(
    conn: ClientConnection,
    token?: string,
    desiredUsername?: string,
  ): void {
    const existing = this.userRegistry.authenticate(token);
    if (existing) {
      this.bindConnectionToUser(conn, existing.userId);
      const onlineUsers = this.getOnlineUsersSnapshot();
      conn.send({ type: 'USER_AUTHED', user: existing, onlineUsers });
      this.broadcastOnlineUsers(conn.id);
      return;
    }

    if (typeof desiredUsername === 'string' && desiredUsername.trim().length > 0) {
      const reg = this.userRegistry.register(desiredUsername);
      if (!reg.ok) {
        conn.send({ type: 'USER_ERROR', message: reg.reason });
        conn.send({
          type: 'USER_AUTHED',
          user: null,
          onlineUsers: this.getOnlineUsersSnapshot(),
        });
        return;
      }
      this.bindConnectionToUser(conn, reg.user.userId);
      const onlineUsers = this.getOnlineUsersSnapshot();
      conn.send({ type: 'USER_AUTHED', user: reg.user, onlineUsers });
      this.broadcastOnlineUsers(conn.id);
      return;
    }

    conn.send({
      type: 'USER_AUTHED',
      user: null,
      onlineUsers: this.getOnlineUsersSnapshot(),
    });
  }

  private handleCheckUsername(conn: ClientConnection, rawUsername: string): void {
    const excludeUserId = this.connUser.get(conn.id);
    const check = this.userRegistry.checkAvailability(rawUsername, excludeUserId);
    conn.send({
      type: 'USERNAME_CHECK',
      username: rawUsername,
      available: check.available,
      reason: check.reason,
    });
  }

  private handleSetUsername(conn: ClientConnection, rawUsername: string): void {
    const userId = this.connUser.get(conn.id);
    if (!userId) {
      const reg = this.userRegistry.register(rawUsername);
      if (!reg.ok) {
        conn.send({ type: 'USER_ERROR', message: reg.reason });
        return;
      }
      this.bindConnectionToUser(conn, reg.user.userId);
      const onlineUsers = this.getOnlineUsersSnapshot();
      conn.send({ type: 'USER_AUTHED', user: reg.user, onlineUsers });
      this.broadcastOnlineUsers(conn.id);
      return;
    }

    // Disallow renaming mid-match while actively playing in an online room
    const ctx = this.getConnContext(conn);
    if (ctx && ctx.room.status === 'playing') {
      conn.send({
        type: 'USER_ERROR',
        message: '对局进行中暂无法修改 ID，结束本局后即可修改',
      });
      return;
    }

    const res = this.userRegistry.rename(userId, rawUsername);
    if (!res.ok) {
      conn.send({ type: 'USER_ERROR', message: res.reason });
      return;
    }

    this.sendToUser(userId, { type: 'USER_UPDATED', user: res.user });

    // Sync renamed ID into any room lobby seat this user currently occupies
    const connIds = this.userConns.get(userId);
    if (connIds) {
      const updatedRooms = new Set<string>();
      for (const cid of connIds) {
        const binding = this.connRoom.get(cid);
        if (!binding || updatedRooms.has(binding.roomCode)) continue;
        const room = this.rooms.get(binding.roomCode);
        if (!room || room.status !== 'lobby') continue;
        const seat = room.seats.find((s) => s.playerId === binding.playerId);
        if (seat && seat.name !== res.user.username) {
          seat.name = res.user.username;
          updatedRooms.add(room.roomCode);
          this.broadcastRoomUpdate(room);
        }
      }
    }

    this.broadcastOnlineUsers();
  }

  private handleInviteUser(
    conn: ClientConnection,
    targetUserId: string,
    winningPoints?: number,
    turnTimeLimitSec?: number | null,
  ): void {
    const fromUserId = this.connUser.get(conn.id);
    const fromUser = fromUserId ? this.userRegistry.getByUserId(fromUserId) : null;
    if (!fromUserId || !fromUser) {
      conn.send({ type: 'ERROR', message: '请先确立你的唯一 ID 再发起邀请' });
      return;
    }
    if (!targetUserId || targetUserId === fromUserId) {
      conn.send({ type: 'ERROR', message: '无法邀请自己' });
      return;
    }
    const targetUser = this.userRegistry.getByUserId(targetUserId);
    const targetConnIds = this.userConns.get(targetUserId);
    if (!targetUser || !targetConnIds || targetConnIds.size === 0) {
      conn.send({ type: 'ERROR', message: '对方当前已离线' });
      return;
    }

    // Refuse interrupting a player who is currently in an active online match
    for (const tcid of targetConnIds) {
      const tb = this.connRoom.get(tcid);
      if (tb) {
        const tRoom = this.rooms.get(tb.roomCode);
        if (tRoom && tRoom.status === 'playing') {
          conn.send({
            type: 'ERROR',
            message: `${targetUser.username} 正在联机对局中，暂时无法邀请`,
          });
          return;
        }
      }
    }

    // Cooldown check (15s per inviter -> target pair)
    const cooldownKey = `${fromUserId}:${targetUserId}`;
    const cooldownUntil = this.inviteCooldowns.get(cooldownKey) ?? 0;
    if (cooldownUntil > Date.now()) {
      conn.send({
        type: 'ERROR',
        message: `已向 ${targetUser.username} 发出邀请，请稍候等待回应`,
      });
      return;
    }

    // Resolve existing room lobby or auto-create a fresh room on the spot
    let room: RoomRecord | null = null;
    const existingCtx = this.getConnContext(conn);
    if (existingCtx) {
      if (existingCtx.room.status !== 'lobby') {
        conn.send({ type: 'ERROR', message: '当前房间对局已开始，无法邀请新玩家' });
        return;
      }
      if (existingCtx.room.seats.length >= MAX_ROOM_PLAYERS) {
        conn.send({
          type: 'ERROR',
          message: `房间人数已满（最多 ${MAX_ROOM_PLAYERS} 人）`,
        });
        return;
      }
      if (existingCtx.room.seats.some((s) => s.userId === targetUserId)) {
        conn.send({
          type: 'ERROR',
          message: `${targetUser.username} 已在当前房间中`,
        });
        return;
      }
      room = existingCtx.room;
    } else {
      room = this.createRoomRecord(
        conn,
        fromUser.username,
        winningPoints,
        turnTimeLimitSec,
      );
    }

    const inviteId = `inv_${++this.inviteSeq}_${this.nextRandomInt(1_000_000).toString(36)}`;
    const expiresAt = Date.now() + INVITE_TTL_MS;
    const timer = setTimeout(() => {
      this.pendingInvites.delete(inviteId);
    }, INVITE_TTL_MS);

    this.pendingInvites.set(inviteId, {
      inviteId,
      roomCode: room.roomCode,
      fromUserId,
      targetUserId,
      expiresAt,
      timer,
    });
    this.inviteCooldowns.set(cooldownKey, Date.now() + INVITE_COOLDOWN_MS);

    const payload: RoomInvitePayload = {
      inviteId,
      roomCode: room.roomCode,
      fromUserId,
      fromUsername: fromUser.username,
      winningPoints: room.winningPoints,
      turnTimeLimitSec: room.turnTimeLimitSec,
      seatCount: room.seats.length,
      maxPlayers: MAX_ROOM_PLAYERS,
      expiresInMs: INVITE_TTL_MS,
    };

    this.sendToUser(targetUserId, { type: 'INVITE_RECEIVED', invite: payload });
    conn.send({
      type: 'INVITE_SENT',
      inviteId,
      targetUserId,
      targetUsername: targetUser.username,
      roomCode: room.roomCode,
    });
  }

  private handleRespondInvite(
    conn: ClientConnection,
    inviteId: string,
    accept: boolean,
  ): void {
    const targetUserId = this.connUser.get(conn.id);
    const targetUser = targetUserId
      ? this.userRegistry.getByUserId(targetUserId)
      : null;
    if (!targetUserId || !targetUser) {
      conn.send({ type: 'ERROR', message: '用户身份无效' });
      return;
    }

    const invite = this.pendingInvites.get(inviteId);
    if (!invite || invite.targetUserId !== targetUserId) {
      if (accept) {
        conn.send({ type: 'ERROR', message: '该邀请已失效或过期' });
      }
      return;
    }

    clearTimeout(invite.timer);
    this.pendingInvites.delete(inviteId);
    this.inviteCooldowns.delete(`${invite.fromUserId}:${targetUserId}`);

    if (!accept) {
      this.sendToUser(invite.fromUserId, {
        type: 'INVITE_RESPONSE',
        inviteId,
        targetUsername: targetUser.username,
        accepted: false,
      });
      return;
    }

    const room = this.rooms.get(invite.roomCode);
    if (!room) {
      conn.send({ type: 'ERROR', message: '对方房间已关闭' });
      return;
    }
    if (room.status !== 'lobby') {
      conn.send({ type: 'ERROR', message: '对方房间对局已开始' });
      return;
    }
    if (room.seats.length >= MAX_ROOM_PLAYERS) {
      conn.send({ type: 'ERROR', message: '对方房间人数已满' });
      return;
    }

    this.handleJoinRoom(conn, room.roomCode, targetUser.username);
    this.sendToUser(invite.fromUserId, {
      type: 'INVITE_RESPONSE',
      inviteId,
      targetUsername: targetUser.username,
      accepted: true,
    });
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
    this.createRoomRecord(conn, rawName, rawWinningPoints, rawTurnTimeLimitSec);
  }

  private createRoomRecord(
    conn: ClientConnection,
    rawName: string,
    rawWinningPoints?: number,
    rawTurnTimeLimitSec?: number | null,
  ): RoomRecord {
    this.detachConnectionIfNeeded(conn, true);

    const roomCode = this.generateUniqueRoomCode();
    const playerId = 'p1';
    const seatToken = this.generateSeatToken();
    const authUserId = this.connUser.get(conn.id);
    const authUser = authUserId ? this.userRegistry.getByUserId(authUserId) : null;
    const hostSeat: InternalSeat = {
      playerId,
      userId: authUserId,
      name: authUser ? authUser.username : sanitizePlayerName(rawName, '房主'),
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
    this.broadcastOnlineUsers();
    return room;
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
        this.broadcastOnlineUsers();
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
    const authUserId = this.connUser.get(conn.id);
    const authUser = authUserId ? this.userRegistry.getByUserId(authUserId) : null;
    const newSeat: InternalSeat = {
      playerId,
      userId: authUserId,
      name: authUser
        ? authUser.username
        : sanitizePlayerName(rawName, `玩家 ${seatNumber}`),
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
    this.broadcastOnlineUsers();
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
    if (this.connUser.has(conn.id)) {
      this.handleSetUsername(conn, rawName);
      return;
    }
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
    this.broadcastOnlineUsers();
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
    this.broadcastOnlineUsers();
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
      this.broadcastOnlineUsers();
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
    this.broadcastOnlineUsers();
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
      ...(seat.userId ? { userId: seat.userId } : {}),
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
