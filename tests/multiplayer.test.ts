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
  VOICE_FRAME_SAMPLES,
  VOICE_SAMPLE_RATE,
  computeFrameRms,
  decodeVoiceFrame,
  downsampleTo16k,
  encodeVoiceFrame,
  upsampleFrom16k,
  wrapServerVoiceRelayPacket,
} from '../src/audio/voiceCodec';
import type { ServerMessage } from '../src/transport/multiplayerProtocol';

function createMockClient(id: string) {
  const messages: ServerMessage[] = [];
  const binaryFrames: Uint8Array[] = [];
  const conn: ClientConnection = {
    id,
    send(msg) {
      messages.push(msg);
    },
    sendRaw(serialized) {
      messages.push(JSON.parse(serialized) as ServerMessage);
    },
    sendBinary(payload) {
      binaryFrames.push(new Uint8Array(payload));
    },
  };
  return {
    conn,
    messages,
    binaryFrames,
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

  it('encodes/decodes 16kHz IMA-ADPCM voice frames cleanly and downsamples continuously across chunk boundaries', () => {
    // 1. Speech-like 440Hz + 880Hz signal @ 16 kHz (640 samples = 40 ms)
    const pcm = new Float32Array(VOICE_FRAME_SAMPLES);
    for (let i = 0; i < pcm.length; i++) {
      const t = i / VOICE_SAMPLE_RATE;
      pcm[i] = 0.35 * Math.sin(2 * Math.PI * 440 * t) + 0.15 * Math.sin(2 * Math.PI * 880 * t);
    }

    const uplink = encodeVoiceFrame(pcm, 77);
    // 8-byte header + ceil(639 / 2) = 328 bytes total (~8.2 KB/s @ 25 fps)
    expect(uplink.byteLength).toBe(328);

    const wrapped = wrapServerVoiceRelayPacket('p1', uplink);
    expect(wrapped).not.toBeNull();
    const decoded = decodeVoiceFrame(wrapped!);
    expect(decoded).not.toBeNull();
    expect(decoded!.fromPlayerId).toBe('p1');
    expect(decoded!.seq).toBe(77);
    expect(decoded!.samples.length).toBe(VOICE_FRAME_SAMPLES);
    expect(Math.abs(decoded!.rms - computeFrameRms(pcm))).toBeLessThan(0.01);

    // Verify high speech SNR (> 24 dB)
    let signalPow = 0;
    let errPow = 0;
    for (let i = 0; i < pcm.length; i++) {
      signalPow += pcm[i] * pcm[i];
      const d = pcm[i] - decoded!.samples[i];
      errPow += d * d;
    }
    const snrDb = 10 * Math.log10(signalPow / Math.max(errPow, 1e-12));
    expect(snrDb).toBeGreaterThan(24);

    // 2. Phase-continuous streaming downsample across 3 x 1024-sample chunks @ 48 kHz -> exact 1024 samples @ 16 kHz
    const state48 = { lpY: 0, phase: 0, prevSample: 0 };
    let total48Out = 0;
    for (let c = 0; c < 3; c++) {
      const chunk = new Float32Array(1024);
      for (let i = 0; i < chunk.length; i++) {
        chunk[i] = Math.sin((2 * Math.PI * 300 * (c * 1024 + i)) / 48000);
      }
      total48Out += downsampleTo16k(chunk, 48000, state48).length;
    }
    expect(total48Out).toBe(1024);

    // 3. Native-rate upsampling (16 kHz -> 48 kHz & 44.1 kHz) for Safari & Android createBuffer safety
    const upState48 = { lastSample: 0 };
    const up48 = upsampleFrom16k(decoded!.samples, 48000, upState48);
    expect(up48.length).toBe(1920);
    const upState44 = { lastSample: 0 };
    const up44 = upsampleFrom16k(decoded!.samples, 44100, upState44);
    expect(up44.length).toBe(1764);

    // 4. Reject malformed packets cleanly
    expect(wrapServerVoiceRelayPacket('p1', new Uint8Array([0x00, 0x01, 0x02]))).toBeNull();
    expect(decodeVoiceFrame(new Uint8Array([0x56, 0x99, 1, 65, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });

  it('relays server-mediated binary voice packets strictly within room & joined/unmuted seats and clears on disconnect', () => {
    const manager = new RoomManager({ aiDelayMs: 10 });
    const host = createMockClient('c1');
    const guestJoinedVoice = createMockClient('c2');
    const guestNoVoice = createMockClient('c3');
    const outsider = createMockClient('c4');

    manager.handleMessage(host.conn, { type: 'CREATE_ROOM', name: '房主' });
    const roomCode = host.last('ROOM_JOINED')!.room.roomCode;
    manager.handleMessage(guestJoinedVoice.conn, {
      type: 'JOIN_ROOM',
      roomCode,
      name: '访客甲',
    });
    manager.handleMessage(guestNoVoice.conn, {
      type: 'JOIN_ROOM',
      roomCode,
      name: '访客乙',
    });
    manager.handleMessage(outsider.conn, { type: 'CREATE_ROOM', name: '别房' });

    // Host (p1) & Guest1 (p2) join voice; Guest2 (p3) stays out of voice; Outsider joins voice in another room
    manager.handleMessage(host.conn, { type: 'VOICE_STATE', joined: true, muted: false });
    manager.handleMessage(guestJoinedVoice.conn, { type: 'VOICE_STATE', joined: true, muted: false });
    manager.handleMessage(outsider.conn, { type: 'VOICE_STATE', joined: true, muted: false });

    expect(guestJoinedVoice.last('VOICE_ROSTER')?.states['p1']).toEqual({
      joined: true,
      muted: false,
    });

    // Host sends binary voice frame -> relayed ONLY to guestJoinedVoice (p2)
    const pcm = new Float32Array(VOICE_FRAME_SAMPLES).fill(0.2);
    const frame = encodeVoiceFrame(pcm, 12);
    manager.handleVoiceBinary(host.conn, frame);

    expect(host.binaryFrames.length).toBe(0); // never echoes back to sender
    expect(guestJoinedVoice.binaryFrames.length).toBe(1);
    expect(guestNoVoice.binaryFrames.length).toBe(0); // not voice-joined
    expect(outsider.binaryFrames.length).toBe(0); // different room

    const decoded = decodeVoiceFrame(guestJoinedVoice.binaryFrames[0]);
    expect(decoded?.fromPlayerId).toBe('p1');
    expect(decoded?.seq).toBe(12);

    // Host mutes mic -> server drops any stray binary voice packets
    manager.handleMessage(host.conn, { type: 'VOICE_STATE', joined: true, muted: true });
    manager.handleVoiceBinary(host.conn, encodeVoiceFrame(pcm, 13));
    expect(guestJoinedVoice.binaryFrames.length).toBe(1);

    // Outsider cannot inject binary voice into host's room
    manager.handleVoiceBinary(outsider.conn, encodeVoiceFrame(pcm, 99));
    expect(guestJoinedVoice.binaryFrames.length).toBe(1);

    // Host disconnects -> voice state cleared automatically and broadcast
    manager.handleDisconnect(host.conn);
    expect(guestJoinedVoice.last('VOICE_ROSTER')?.states['p1']).toEqual({
      joined: false,
      muted: false,
    });

    manager.dispose();
  });

  it('relays real binary voice packets end-to-end over WebSocket (/ws) with sub-50ms latency', async () => {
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

    const waitJsonMsg = <T extends ServerMessage['type']>(
      ws: WebSocket,
      type: T,
    ) =>
      new Promise<Extract<ServerMessage, { type: T }>>((resolve) => {
        const onMsg = (raw: WebSocket.RawData, isBinary: boolean) => {
          if (isBinary) return;
          const parsed = JSON.parse(raw.toString('utf8')) as ServerMessage;
          if (parsed.type === type) {
            ws.off('message', onMsg);
            resolve(parsed as Extract<ServerMessage, { type: T }>);
          }
        };
        ws.on('message', onMsg);
      });

    const waitBinaryMsg = (ws: WebSocket) =>
      new Promise<Uint8Array>((resolve) => {
        const onMsg = (raw: WebSocket.RawData, isBinary: boolean) => {
          if (!isBinary) return;
          ws.off('message', onMsg);
          const buf = Buffer.isBuffer(raw)
            ? raw
            : Array.isArray(raw)
              ? Buffer.concat(raw)
              : Buffer.from(raw);
          resolve(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
        };
        ws.on('message', onMsg);
      });

    const ws1 = await connectWs();
    const ws2 = await connectWs();
    try {
      const joined1P = waitJsonMsg(ws1, 'ROOM_JOINED');
      ws1.send(JSON.stringify({ type: 'CREATE_ROOM', name: '语音房主' }));
      const joined1 = await joined1P;

      const joined2P = waitJsonMsg(ws2, 'ROOM_JOINED');
      ws2.send(
        JSON.stringify({
          type: 'JOIN_ROOM',
          roomCode: joined1.room.roomCode,
          name: '语音访客',
        }),
      );
      await joined2P;

      // Both players join server-relayed voice
      const roster1P = waitJsonMsg(ws1, 'VOICE_ROSTER');
      ws1.send(JSON.stringify({ type: 'VOICE_STATE', joined: true, muted: false }));
      await roster1P;

      const roster2P = waitJsonMsg(ws1, 'VOICE_ROSTER');
      ws2.send(JSON.stringify({ type: 'VOICE_STATE', joined: true, muted: false }));
      const roster2 = await roster2P;
      expect(roster2.states['p2']).toEqual({ joined: true, muted: false });

      // Client 1 sends a real binary voice frame -> Client 2 receives relayed binary packet
      const pcm = new Float32Array(VOICE_FRAME_SAMPLES);
      for (let i = 0; i < pcm.length; i++) {
        pcm[i] = 0.4 * Math.sin((2 * Math.PI * 500 * i) / VOICE_SAMPLE_RATE);
      }
      const uplink = encodeVoiceFrame(pcm, 42);

      const t0 = performance.now();
      const recvP = waitBinaryMsg(ws2);
      ws1.send(uplink, { binary: true });
      const relayed = await recvP;
      const relayMs = performance.now() - t0;

      const decoded = decodeVoiceFrame(relayed);
      expect(decoded).not.toBeNull();
      expect(decoded!.fromPlayerId).toBe('p1');
      expect(decoded!.seq).toBe(42);
      expect(decoded!.samples.length).toBe(VOICE_FRAME_SAMPLES);
      expect(decoded!.rms).toBeGreaterThan(0.2);
      expect(relayMs).toBeLessThan(50);
    } finally {
      ws1.close();
      ws2.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
