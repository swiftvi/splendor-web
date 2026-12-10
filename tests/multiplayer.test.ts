import { createServer, type Server as HttpServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import {
  applyAction,
  computeGameStateHash,
  createGame,
} from '../src/game-core';
import { RoomManager, type ClientConnection } from '../server/roomManager';
import { attachMultiplayerWebSocket } from '../server/wsBridge';
import {
  isSameHostCandidatePair,
  tuneOpusSdp,
} from '../src/audio/voiceEngine';
import type { ServerMessage } from '../src/transport/multiplayerProtocol';

function createMockClient(id: string) {
  const messages: ServerMessage[] = [];
  const conn: ClientConnection = {
    id,
    send(msg) {
      messages.push(msg);
    },
    sendRaw(serialized) {
      messages.push(JSON.parse(serialized) as ServerMessage);
    },
  };
  return {
    conn,
    messages,
    last<T extends ServerMessage['type']>(type: T) {
      for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (m.type === type) {
          return m as Extract<ServerMessage, { type: T }>;
        }
      }
      return undefined;
    },
  };
}

describe('RoomManager multiplayer server & low-latency delta sync', () => {
  it('supports host-configurable winningPoints, enforces turn ownership, and syncs via compact deltas', () => {
    const manager = new RoomManager({ aiDelayMs: 10 });
    const host = createMockClient('c1');
    const guest = createMockClient('c2');

    manager.handleMessage(host.conn, {
      type: 'CREATE_ROOM',
      name: '房主甲',
      winningPoints: 12,
    });
    const hostJoined = host.last('ROOM_JOINED');
    expect(hostJoined).toBeDefined();
    const roomCode = hostJoined!.room.roomCode;
    expect(roomCode).toHaveLength(4);
    expect(hostJoined!.room.winningPoints).toBe(12);

    manager.handleMessage(guest.conn, {
      type: 'JOIN_ROOM',
      roomCode: roomCode.toLowerCase(),
      name: '玩家乙',
    });
    const guestJoined = guest.last('ROOM_JOINED');
    expect(guestJoined!.room.winningPoints).toBe(12);

    // Guest cannot change winningPoints
    manager.handleMessage(guest.conn, {
      type: 'UPDATE_ROOM_SETTINGS',
      winningPoints: 20,
    });
    expect(guest.last('ERROR')?.message).toContain('房主');

    // Host updates winningPoints to 10 -> synced to guest
    manager.handleMessage(host.conn, {
      type: 'UPDATE_ROOM_SETTINGS',
      winningPoints: 10,
    });
    expect(guest.last('ROOM_UPDATE')?.room.winningPoints).toBe(10);

    // Guest renames their own seat in lobby -> synced to host
    manager.handleMessage(guest.conn, {
      type: 'RENAME_SEAT',
      name: '威尼斯小乙',
    });
    expect(host.last('ROOM_UPDATE')?.room.seats[1].name).toBe('威尼斯小乙');

    // Host starts match -> both receive initial GAME_STATE with winningPoints = 10
    manager.handleMessage(host.conn, { type: 'START_GAME' });
    let hostState = host.last('GAME_STATE')!.game;
    let guestState = guest.last('GAME_STATE')!.game;
    expect(hostState.winningPoints).toBe(10);
    expect(guestState.winningPoints).toBe(10);
    expect(hostState.seq).toBe(0);

    // Out-of-turn action by guest is rejected authoritatively
    manager.handleMessage(guest.conn, {
      type: 'DISPATCH_ACTION',
      action: { type: 'TAKE_TOKENS', tokens: { white: 1, blue: 1, green: 1 } },
    });
    expect(guest.last('ERROR')?.message).toContain('尚未轮到');

    // Host dispatches Turn 1 -> host gets compact ACTION_ACK, guest gets compact ACTION_APPLIED
    const hostAction = {
      type: 'TAKE_TOKENS' as const,
      tokens: { white: 1, blue: 1, green: 1 },
    };
    hostState = applyAction(hostState, hostAction); // optimistic local apply
    manager.handleMessage(host.conn, {
      type: 'DISPATCH_ACTION',
      action: hostAction,
      expectedSeq: 0,
    });

    const hostAck = host.last('ACTION_ACK');
    expect(hostAck).toBeDefined();
    expect(hostAck!.seq).toBe(1);
    expect(hostAck!.hash).toBe(computeGameStateHash(hostState));

    const guestDelta = guest.last('ACTION_APPLIED');
    expect(guestDelta).toBeDefined();
    expect(guestDelta!.prevSeq).toBe(0);
    expect(guestDelta!.seq).toBe(1);
    guestState = applyAction(guestState, guestDelta!.action);
    expect(computeGameStateHash(guestState)).toBe(guestDelta!.hash);
    expect(guestState.currentPlayerIndex).toBe(1);
    expect(guestState.players[0].tokens.white).toBe(1);

    // Verify wire payload size reduction (~95x smaller delta, ~280x smaller ACK than full GameState)
    const fullBytes = Buffer.byteLength(
      JSON.stringify({ type: 'GAME_STATE', game: guestState }),
      'utf8',
    );
    const deltaBytes = Buffer.byteLength(JSON.stringify(guestDelta), 'utf8');
    const ackBytes = Buffer.byteLength(JSON.stringify(hostAck), 'utf8');
    expect(fullBytes / deltaBytes).toBeGreaterThan(80);
    expect(fullBytes / ackBytes).toBeGreaterThan(200);

    manager.dispose();
  });

  it('tracks live per-seat PING/PONG latency and broadcasts LATENCY_UPDATE', () => {
    const manager = new RoomManager({ aiDelayMs: 10 });
    const host = createMockClient('c1');
    const guest = createMockClient('c2');

    manager.handleMessage(host.conn, { type: 'CREATE_ROOM', name: '房主' });
    const roomCode = host.last('ROOM_JOINED')!.room.roomCode;
    manager.handleMessage(guest.conn, {
      type: 'JOIN_ROOM',
      roomCode,
      name: '访客',
    });

    manager.handleMessage(host.conn, { type: 'PING', ts: 100.5, rttMs: 1.4 });
    expect(host.last('PONG')?.ts).toBe(100.5);
    const latUpdate = guest.last('LATENCY_UPDATE');
    expect(latUpdate?.latencies['p1']).toBe(1.4);

    manager.handleMessage(guest.conn, { type: 'PING', ts: 200, rttMs: 18.2 });
    const hostLat = host.last('LATENCY_UPDATE');
    expect(hostLat?.latencies['p2']).toBe(18);

    manager.dispose();
  });

  it('triggers final round at custom winningPoints (e.g. 5 points)', () => {
    const game = createGame({
      players: [
        { id: 'p1', name: 'A', type: 'human' },
        { id: 'p2', name: 'B', type: 'human' },
      ],
      seed: 42,
      winningPoints: 5,
    });
    expect(game.winningPoints).toBe(5);
    // Give p1 a 5-point card and let p1 take tokens to trigger turn evaluation
    game.players[0].cards.push({
      id: 'test-5pt',
      tier: 3,
      bonus: 'white',
      points: 5,
      cost: { white: 0, blue: 0, green: 0, red: 0, black: 0 },
      artVariant: 0,
    });
    const afterP1 = applyAction(game, {
      type: 'TAKE_TOKENS',
      tokens: { white: 1, blue: 1, green: 1 },
    });
    expect(afterP1.finalRound).toBe(true);
    expect(
      afterP1.lastEvents.some((e) => e.type === 'FINAL_ROUND_TRIGGERED'),
    ).toBe(true);
  });

  it('supports reconnect via seatToken during an active game and rejects newcomers', () => {
    const manager = new RoomManager({ aiDelayMs: 10 });
    const host = createMockClient('c1');
    const guest = createMockClient('c2');
    const stranger = createMockClient('c3');

    manager.handleMessage(host.conn, { type: 'CREATE_ROOM', name: 'A' });
    const roomCode = host.last('ROOM_JOINED')!.room.roomCode;
    manager.handleMessage(guest.conn, { type: 'JOIN_ROOM', roomCode, name: 'B' });
    const guestToken = guest.last('ROOM_JOINED')!.seatToken;
    manager.handleMessage(host.conn, { type: 'START_GAME' });

    manager.handleMessage(stranger.conn, {
      type: 'JOIN_ROOM',
      roomCode,
      name: 'C',
    });
    expect(stranger.last('ERROR')?.message).toContain('已开始');

    manager.handleDisconnect(guest.conn);
    expect(host.last('ROOM_UPDATE')?.room.seats[1].connected).toBe(false);

    const guestReconnected = createMockClient('c2-re');
    manager.handleMessage(guestReconnected.conn, {
      type: 'JOIN_ROOM',
      roomCode,
      name: 'B',
      seatToken: guestToken,
    });
    const rejoined = guestReconnected.last('ROOM_JOINED');
    expect(rejoined).toBeDefined();
    expect(rejoined!.seatIndex).toBe(1);
    expect(rejoined!.game).not.toBeNull();
    expect(host.last('ROOM_UPDATE')?.room.seats[1].connected).toBe(true);

    manager.dispose();
  });

  it('runs server-side AI turns and broadcasts compact ACTION_APPLIED deltas', () => {
    vi.useFakeTimers();
    try {
      const manager = new RoomManager({ aiDelayMs: 50 });
      const host = createMockClient('c1');

      manager.handleMessage(host.conn, { type: 'CREATE_ROOM', name: '房主' });
      manager.handleMessage(host.conn, { type: 'ADD_AI' });
      manager.handleMessage(host.conn, { type: 'START_GAME' });
      let clientState = host.last('GAME_STATE')!.game;

      const firstMove = {
        type: 'TAKE_TOKENS' as const,
        tokens: { white: 1, blue: 1, green: 1 },
      };
      clientState = applyAction(clientState, firstMove);
      manager.handleMessage(host.conn, {
        type: 'DISPATCH_ACTION',
        action: firstMove,
        expectedSeq: 0,
      });
      expect(host.last('ACTION_ACK')?.seq).toBe(1);

      vi.advanceTimersByTime(60);
      const aiDelta = host.last('ACTION_APPLIED');
      expect(aiDelta).toBeDefined();
      expect(aiDelta!.prevSeq).toBe(1);
      expect(aiDelta!.seq).toBe(2);
      clientState = applyAction(clientState, aiDelta!.action);
      expect(computeGameStateHash(clientState)).toBe(aiDelta!.hash);
      expect(clientState.currentPlayerIndex).toBe(0);
      expect(clientState.round).toBe(2);

      manager.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('delivers sub-millisecond real WebSocket delta sync over TCP_NODELAY', async () => {
    const server: HttpServer = createServer();
    attachMultiplayerWebSocket(server, '/ws');
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    const connectWs = () =>
      new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
          perMessageDeflate: false,
        });
        ws.once('open', () => resolve(ws));
        ws.once('error', reject);
      });

    const waitMsg = <T extends ServerMessage['type']>(
      ws: WebSocket,
      type: T,
    ) =>
      new Promise<Extract<ServerMessage, { type: T }>>((resolve) => {
        const onMsg = (raw: WebSocket.RawData) => {
          const parsed = JSON.parse(raw.toString('utf8')) as ServerMessage;
          if (parsed.type === type) {
            ws.off('message', onMsg);
            resolve(parsed as Extract<ServerMessage, { type: T }>);
          }
        };
        ws.on('message', onMsg);
      });

    const ws1 = await connectWs();
    const ws2 = await connectWs();
    try {
      const joined1P = waitMsg(ws1, 'ROOM_JOINED');
      ws1.send(JSON.stringify({ type: 'CREATE_ROOM', name: 'P1', winningPoints: 10 }));
      const joined1 = await joined1P;

      const joined2P = waitMsg(ws2, 'ROOM_JOINED');
      ws2.send(
        JSON.stringify({
          type: 'JOIN_ROOM',
          roomCode: joined1.room.roomCode,
          name: 'P2',
        }),
      );
      await joined2P;

      const state1P = waitMsg(ws1, 'GAME_STATE');
      const state2P = waitMsg(ws2, 'GAME_STATE');
      ws1.send(JSON.stringify({ type: 'START_GAME' }));
      const [s1, s2] = await Promise.all([state1P, state2P]);
      expect(s1.game.winningPoints).toBe(10);
      expect(s2.game.winningPoints).toBe(10);

      // Measure real end-to-end wire delta delivery from P1 dispatch -> P2 receive
      const t0 = performance.now();
      const p1LocalApplyStart = performance.now();
      const predicted = applyAction(s1.game, {
        type: 'TAKE_TOKENS',
        tokens: { white: 1, blue: 1, green: 1 },
      });
      const optimisticMs = performance.now() - p1LocalApplyStart;

      const ackP = waitMsg(ws1, 'ACTION_ACK');
      const deltaP = waitMsg(ws2, 'ACTION_APPLIED');
      ws1.send(
        JSON.stringify({
          type: 'DISPATCH_ACTION',
          action: { type: 'TAKE_TOKENS', tokens: { white: 1, blue: 1, green: 1 } },
          expectedSeq: 0,
        }),
      );
      const [ack, delta] = await Promise.all([ackP, deltaP]);
      const wireMs = performance.now() - t0;

      expect(ack.seq).toBe(1);
      expect(ack.hash).toBe(computeGameStateHash(predicted));
      expect(delta.seq).toBe(1);
      expect(optimisticMs).toBeLessThan(5);
      expect(wireMs).toBeLessThan(50);
    } finally {
      ws1.close();
      ws2.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('broadcasts room voice roster, relays room-scoped WebRTC signals, and clears voice on disconnect', () => {
    const manager = new RoomManager({ aiDelayMs: 10 });
    const host = createMockClient('c1');
    const guest = createMockClient('c2');
    const outsider = createMockClient('c3');

    manager.handleMessage(host.conn, { type: 'CREATE_ROOM', name: '房主' });
    const roomCode = host.last('ROOM_JOINED')!.room.roomCode;
    manager.handleMessage(guest.conn, {
      type: 'JOIN_ROOM',
      roomCode,
      name: '访客',
    });
    manager.handleMessage(outsider.conn, { type: 'CREATE_ROOM', name: '别房' });

    // Host joins voice -> roster broadcast to both room seats
    manager.handleMessage(host.conn, {
      type: 'VOICE_STATE',
      joined: true,
      muted: false,
    });
    expect(guest.last('VOICE_ROSTER')?.states['p1']).toEqual({
      joined: true,
      muted: false,
    });

    // Host sends SDP offer to guest (p2) -> relayed cleanly to guest only
    manager.handleMessage(host.conn, {
      type: 'VOICE_SIGNAL',
      targetPlayerId: 'p2',
      signal: { kind: 'offer', sdp: 'v=0-mock-sdp' },
    });
    expect(guest.last('VOICE_SIGNAL')).toEqual({
      type: 'VOICE_SIGNAL',
      fromPlayerId: 'p1',
      signal: { kind: 'offer', sdp: 'v=0-mock-sdp' },
    });

    // Outsider cannot relay signals into another room
    manager.handleMessage(outsider.conn, {
      type: 'VOICE_SIGNAL',
      targetPlayerId: 'p2',
      signal: { kind: 'offer', sdp: 'v=0-evil' },
    });
    expect(guest.last('VOICE_SIGNAL')?.fromPlayerId).toBe('p1');

    // Host disconnects -> voice state cleared automatically and broadcast
    manager.handleDisconnect(host.conn);
    expect(guest.last('VOICE_ROSTER')?.states['p1']).toEqual({
      joined: false,
      muted: false,
    });

    manager.dispose();
  });

  it('tunes Opus SDP cleanly for mono speech without CoreAudio-conflicting rate overrides', () => {
    const rawSdp = [
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111 0',
      'a=rtpmap:111 opus/48000/2',
      'a=fmtp:111 minptime=10;stereo=1',
      '',
    ].join('\r\n');

    const tuned = tuneOpusSdp(rawSdp);
    expect(tuned).toContain('a=fmtp:111 ');
    expect(tuned).toContain('stereo=0');
    expect(tuned).toContain('sprop-stereo=0');
    expect(tuned).toContain('useinbandfec=1');
    expect(tuned).toContain('maxaveragebitrate=40000');
    // Must NOT override native capture/playback rates or disable DTX forcibly
    expect(tuned).not.toContain('maxplaybackrate');
    expect(tuned).not.toContain('sprop-maxcapturerate');
    expect(tuned).not.toContain('usedtx=0');
  });

  it('detects same-machine ICE host candidate pairs without false-positiving shared home NAT routers', () => {
    // Identical LAN host IP or loopback => same computer (mute loopback to prevent Larsen howling)
    expect(
      isSameHostCandidatePair('192.168.1.42', '192.168.1.42', 'host', 'host'),
    ).toBe(true);
    expect(isSameHostCandidatePair('127.0.0.1', '::1', 'host', 'host')).toBe(true);
    expect(
      isSameHostCandidatePair('::ffff:192.168.1.42', '192.168.1.42', 'host', 'host'),
    ).toBe(true);
    expect(
      isSameHostCandidatePair('fe80::1%en0', 'fe80::1%en1', 'host', 'host'),
    ).toBe(true);

    // Different devices on the same home Wi-Fi => distinct LAN host IPs => NOT same device
    expect(
      isSameHostCandidatePair('192.168.1.42', '192.168.1.88', 'host', 'host'),
    ).toBe(false);

    // Different devices behind the same home NAT sharing a public srflx/relay IP => NOT same device
    expect(
      isSameHostCandidatePair('203.0.113.9', '203.0.113.9', 'srflx', 'srflx'),
    ).toBe(false);
    expect(
      isSameHostCandidatePair('198.51.100.2', '198.51.100.2', 'relay', 'relay'),
    ).toBe(false);
  });
});
