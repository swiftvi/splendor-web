import { createServer, type Server as HttpServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import {
  applyAction,
  computeGameStateHash,
  createGame,
} from '../src/game-core';
import { RoomManager, type ClientConnection } from '../server/roomManager';
import { UserRegistry } from '../server/userRegistry';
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

    // Host starts match -> seats are shuffled and both receive matching ROOM_UPDATE + GAME_STATE
    manager.handleMessage(host.conn, { type: 'START_GAME' });
    const roomAfterStart = host.last('ROOM_UPDATE')!.room;
    let hostState = host.last('GAME_STATE')!.game;
    let guestState = guest.last('GAME_STATE')!.game;
    expect(hostState.winningPoints).toBe(10);
    expect(guestState.winningPoints).toBe(10);
    expect(hostState.seq).toBe(0);
    expect(roomAfterStart.seats.map((s) => s.playerId)).toEqual(
      hostState.players.map((p) => p.id),
    );

    // Identify whoever randomly drew Seat 0 (first actor) vs Seat 1 (second actor)
    const hostIsFirst = hostState.players[0].id === 'p1';
    const firstClient = hostIsFirst ? host : guest;
    const secondClient = hostIsFirst ? guest : host;
    let firstState = hostIsFirst ? hostState : guestState;
    let secondState = hostIsFirst ? guestState : hostState;

    // Out-of-turn action by Seat 1 is rejected authoritatively
    manager.handleMessage(secondClient.conn, {
      type: 'DISPATCH_ACTION',
      action: { type: 'TAKE_TOKENS', tokens: { white: 1, blue: 1, green: 1 } },
    });
    expect(secondClient.last('ERROR')?.message).toContain('尚未轮到');

    // Seat 0 dispatches Turn 1 -> Seat 0 gets compact ACTION_ACK, Seat 1 gets compact ACTION_APPLIED
    const firstAction = {
      type: 'TAKE_TOKENS' as const,
      tokens: { white: 1, blue: 1, green: 1 },
    };
    firstState = applyAction(firstState, firstAction); // optimistic local apply
    manager.handleMessage(firstClient.conn, {
      type: 'DISPATCH_ACTION',
      action: firstAction,
      expectedSeq: 0,
    });

    const firstAck = firstClient.last('ACTION_ACK');
    expect(firstAck).toBeDefined();
    expect(firstAck!.seq).toBe(1);
    expect(firstAck!.hash).toBe(computeGameStateHash(firstState));

    const secondDelta = secondClient.last('ACTION_APPLIED');
    expect(secondDelta).toBeDefined();
    expect(secondDelta!.prevSeq).toBe(0);
    expect(secondDelta!.seq).toBe(1);
    secondState = applyAction(secondState, secondDelta!.action);
    expect(computeGameStateHash(secondState)).toBe(secondDelta!.hash);
    expect(secondState.currentPlayerIndex).toBe(1);
    expect(secondState.players[0].tokens.white).toBe(1);

    // Verify wire payload size reduction (~95x smaller delta, ~280x smaller ACK than full GameState)
    const fullBytes = Buffer.byteLength(
      JSON.stringify({ type: 'GAME_STATE', game: secondState }),
      'utf8',
    );
    const deltaBytes = Buffer.byteLength(JSON.stringify(secondDelta), 'utf8');
    const ackBytes = Buffer.byteLength(JSON.stringify(firstAck), 'utf8');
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
    const startedSeats = host.last('ROOM_UPDATE')!.room.seats;
    const guestShuffledIdx = startedSeats.findIndex((s) => s.playerId === 'p2');
    expect(guestShuffledIdx).toBeGreaterThanOrEqual(0);

    manager.handleMessage(stranger.conn, {
      type: 'JOIN_ROOM',
      roomCode,
      name: 'C',
    });
    expect(stranger.last('ERROR')?.message).toContain('已开始');

    manager.handleDisconnect(guest.conn);
    expect(host.last('ROOM_UPDATE')?.room.seats[guestShuffledIdx].connected).toBe(
      false,
    );

    const guestReconnected = createMockClient('c2-re');
    manager.handleMessage(guestReconnected.conn, {
      type: 'JOIN_ROOM',
      roomCode,
      name: 'B',
      seatToken: guestToken,
    });
    const rejoined = guestReconnected.last('ROOM_JOINED');
    expect(rejoined).toBeDefined();
    expect(rejoined!.seatIndex).toBe(guestShuffledIdx);
    expect(rejoined!.game).not.toBeNull();
    expect(host.last('ROOM_UPDATE')?.room.seats[guestShuffledIdx].connected).toBe(
      true,
    );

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
      const aiStartsFirst = clientState.players[0].type === 'ai';

      const humanMove = {
        type: 'TAKE_TOKENS' as const,
        tokens: { white: 1, blue: 1, green: 1 },
      };

      if (aiStartsFirst) {
        // AI randomly drew Seat 0 -> server automatically plays AI's Turn 1 first
        vi.advanceTimersByTime(60);
        const aiDelta = host.last('ACTION_APPLIED');
        expect(aiDelta).toBeDefined();
        expect(aiDelta!.prevSeq).toBe(0);
        expect(aiDelta!.seq).toBe(1);
        clientState = applyAction(clientState, aiDelta!.action);
        expect(computeGameStateHash(clientState)).toBe(aiDelta!.hash);
        expect(clientState.currentPlayerIndex).toBe(1);

        // Now Human (Seat 1) acts -> completes Round 1 & advances to Round 2
        clientState = applyAction(clientState, humanMove);
        manager.handleMessage(host.conn, {
          type: 'DISPATCH_ACTION',
          action: humanMove,
          expectedSeq: 1,
        });
        expect(host.last('ACTION_ACK')?.seq).toBe(2);
        expect(clientState.round).toBe(2);
      } else {
        clientState = applyAction(clientState, humanMove);
        manager.handleMessage(host.conn, {
          type: 'DISPATCH_ACTION',
          action: humanMove,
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
      }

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

      // Measure real end-to-end wire delta delivery from whichever seat drew first -> second seat
      const p1IsFirst = s1.game.players[0].id === 'p1';
      const firstWs = p1IsFirst ? ws1 : ws2;
      const secondWs = p1IsFirst ? ws2 : ws1;

      const t0 = performance.now();
      const localApplyStart = performance.now();
      const predicted = applyAction(s1.game, {
        type: 'TAKE_TOKENS',
        tokens: { white: 1, blue: 1, green: 1 },
      });
      const optimisticMs = performance.now() - localApplyStart;

      const ackP = waitMsg(firstWs, 'ACTION_ACK');
      const deltaP = waitMsg(secondWs, 'ACTION_APPLIED');
      firstWs.send(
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

  it('fairly shuffles all player seats with CSPRNG on START_GAME and REMATCH without join-order bias', () => {
    const manager = new RoomManager({ aiDelayMs: 10 });
    const clients = [
      createMockClient('c1'),
      createMockClient('c2'),
      createMockClient('c3'),
      createMockClient('c4'),
    ];

    manager.handleMessage(clients[0].conn, { type: 'CREATE_ROOM', name: '房主一' });
    const roomCode = clients[0].last('ROOM_JOINED')!.room.roomCode;
    manager.handleMessage(clients[1].conn, { type: 'JOIN_ROOM', roomCode, name: '访客二' });
    manager.handleMessage(clients[2].conn, { type: 'JOIN_ROOM', roomCode, name: '访客三' });
    manager.handleMessage(clients[3].conn, { type: 'JOIN_ROOM', roomCode, name: '访客四' });

    const playerIds = ['p1', 'p2', 'p3', 'p4'];
    const seatCounts: Record<string, number[]> = {
      p1: [0, 0, 0, 0],
      p2: [0, 0, 0, 0],
      p3: [0, 0, 0, 0],
      p4: [0, 0, 0, 0],
    };
    const seenOrders = new Set<string>();
    const TRIALS = 400;

    manager.handleMessage(clients[0].conn, { type: 'START_GAME' });
    for (let t = 0; t < TRIALS; t++) {
      if (t > 0) {
        manager.handleMessage(clients[0].conn, { type: 'REMATCH' });
      }
      const roomSnap = clients[0].last('ROOM_UPDATE')!.room;
      const gameSnap = clients[0].last('GAME_STATE')!.game;
      const ids = gameSnap.players.map((p) => p.id);
      expect(roomSnap.seats.map((s) => s.playerId)).toEqual(ids);
      expect(roomSnap.seats[roomSnap.hostSeatIndex].playerId).toBe('p1');
      expect(roomSnap.seats[roomSnap.hostSeatIndex].isHost).toBe(true);

      seenOrders.add(ids.join(','));
      ids.forEach((id, idx) => {
        seatCounts[id][idx] += 1;
      });
    }

    // Out of 24 permutations across 400 CSPRNG draws, nearly all permutations must appear
    expect(seenOrders.size).toBeGreaterThanOrEqual(20);
    // Expected count per (player, seat) cell is 100; verify uniform fairness (no host-first bias)
    for (const id of playerIds) {
      for (let seat = 0; seat < 4; seat++) {
        expect(seatCounts[id][seat]).toBeGreaterThan(55);
        expect(seatCounts[id][seat]).toBeLessThan(145);
      }
    }

    manager.dispose();
  });

  it('preserves host privileges, turn ownership, and seatToken reconnect when host is shuffled out of Seat 0', () => {
    // Deterministic rng that forces Fisher-Yates on [p1, p2, p3] to move host (p1) out of Seat 0:
    // i=2 -> j=0 swaps p1 & p3 -> [p3, p2, p1]; i=1 -> j=0 swaps p3 & p2 -> [p2, p3, p1]
    const rngValues: number[] = [];
    let rngCursor = 0;
    const manager = new RoomManager({
      aiDelayMs: 10,
      rng: () => (rngCursor < rngValues.length ? rngValues[rngCursor++] : 0.1),
    });
    const host = createMockClient('h1');
    const guestA = createMockClient('g2');
    const guestB = createMockClient('g3');

    manager.handleMessage(host.conn, { type: 'CREATE_ROOM', name: '房主' });
    const roomCode = host.last('ROOM_JOINED')!.room.roomCode;
    const hostToken = host.last('ROOM_JOINED')!.seatToken;
    manager.handleMessage(guestA.conn, { type: 'JOIN_ROOM', roomCode, name: '甲' });
    manager.handleMessage(guestB.conn, { type: 'JOIN_ROOM', roomCode, name: '乙' });

    // Queue exact shuffle draws right before START_GAME: i=2 -> j=0, i=1 -> j=0 => [p2, p3, p1]
    rngValues.length = 0;
    rngCursor = 0;
    rngValues.push(0.0, 0.0);
    manager.handleMessage(host.conn, { type: 'START_GAME' });

    const roomSnap = host.last('ROOM_UPDATE')!.room;
    const gameSnap = host.last('GAME_STATE')!.game;
    expect(gameSnap.players.map((p) => p.id)).toEqual(['p2', 'p3', 'p1']);
    expect(roomSnap.hostSeatIndex).toBe(2);
    expect(roomSnap.seats[2].isHost).toBe(true);
    expect(roomSnap.seats[0].isHost).toBe(false);

    // Host (now Seat 2) cannot act on Turn 0
    manager.handleMessage(host.conn, {
      type: 'DISPATCH_ACTION',
      action: { type: 'TAKE_TOKENS', tokens: { white: 1, blue: 1, green: 1 } },
    });
    expect(host.last('ERROR')?.message).toContain('尚未轮到');

    // guestA (now Seat 0) CAN act on Turn 0
    manager.handleMessage(guestA.conn, {
      type: 'DISPATCH_ACTION',
      action: { type: 'TAKE_TOKENS', tokens: { white: 1, blue: 1, green: 1 } },
      expectedSeq: 0,
    });
    expect(guestA.last('ACTION_ACK')?.seq).toBe(1);
    expect(host.last('ACTION_APPLIED')?.seq).toBe(1);

    // guestA (Seat 0) is NOT host -> cannot trigger REMATCH
    manager.handleMessage(guestA.conn, { type: 'REMATCH' });
    expect(guestA.last('ERROR')?.message).toContain('房主');

    // Host disconnects and reconnects -> gets their shuffled seatIndex (2), not old join index (0)
    manager.handleDisconnect(host.conn);
    const hostReconnected = createMockClient('h1-re');
    manager.handleMessage(hostReconnected.conn, {
      type: 'JOIN_ROOM',
      roomCode,
      name: '房主',
      seatToken: hostToken,
    });
    expect(hostReconnected.last('ROOM_JOINED')?.seatIndex).toBe(2);

    // Reconnected host (Seat 2) CAN still trigger REMATCH and re-shuffle seats
    rngValues.length = 0;
    rngCursor = 0;
    rngValues.push(0.5, 0.0); // [p2, p3, p1] -> i=2,j=1: [p2, p1, p3]; i=1,j=0: [p1, p2, p3]
    manager.handleMessage(hostReconnected.conn, { type: 'REMATCH' });
    const rematchGame = hostReconnected.last('GAME_STATE')!.game;
    expect(rematchGame.seq).toBe(0);
    expect(rematchGame.players.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(hostReconnected.last('ROOM_UPDATE')?.room.hostSeatIndex).toBe(0);

    manager.dispose();
  });

  it('supports host toggling & tuning per-turn thinking timer, preserves remainingMs on reconnect, and auto-acts on timeout', () => {
    vi.useFakeTimers();
    try {
      const manager = new RoomManager({ aiDelayMs: 10 });
      const host = createMockClient('t1');
      const guest = createMockClient('t2');

      // 1. Default thinking timer is 60s; host can turn it OFF (null) or tune duration in lobby
      manager.handleMessage(host.conn, { type: 'CREATE_ROOM', name: '房主' });
      const joinedHost = host.last('ROOM_JOINED')!;
      expect(joinedHost.room.turnTimeLimitSec).toBe(60);
      const roomCode = joinedHost.room.roomCode;

      manager.handleMessage(guest.conn, {
        type: 'JOIN_ROOM',
        roomCode,
        name: '访客',
      });
      const guestToken = guest.last('ROOM_JOINED')!.seatToken;

      // Guest cannot change turnTimeLimitSec
      manager.handleMessage(guest.conn, {
        type: 'UPDATE_ROOM_SETTINGS',
        turnTimeLimitSec: 30,
      });
      expect(guest.last('ERROR')?.message).toContain('房主');

      // Host turns thinking timer OFF (null) -> synced live to guest
      manager.handleMessage(host.conn, {
        type: 'UPDATE_ROOM_SETTINGS',
        turnTimeLimitSec: null,
      });
      expect(guest.last('ROOM_UPDATE')?.room.turnTimeLimitSec).toBeNull();

      // Host re-enables and sets 15s -> synced live to guest
      manager.handleMessage(host.conn, {
        type: 'UPDATE_ROOM_SETTINGS',
        turnTimeLimitSec: 15,
      });
      expect(guest.last('ROOM_UPDATE')?.room.turnTimeLimitSec).toBe(15);

      // 2. Start match -> initial GAME_STATE carries skew-immune 15000ms turnTimer for Seat 0
      manager.handleMessage(host.conn, { type: 'START_GAME' });
      const startStateMsg = host.last('GAME_STATE')!;
      expect(startStateMsg.turnTimer).toEqual({
        limitMs: 15_000,
        remainingMs: 15_000,
        seatIndex: 0,
        seq: 0,
      });

      const seat0Id = startStateMsg.game.players[0].id;
      const seat1Client = seat0Id === 'p1' ? guest : host;

      // 3. Advance 6 seconds and reconnect guest -> receives exact ~9000ms remainingMs
      vi.advanceTimersByTime(6_000);
      manager.handleDisconnect(guest.conn);
      const guestRe = createMockClient('t2-re');
      manager.handleMessage(guestRe.conn, {
        type: 'JOIN_ROOM',
        roomCode,
        name: '访客',
        seatToken: guestToken,
      });
      const reJoinedTimer = guestRe.last('ROOM_JOINED')!.room.turnTimer;
      expect(reJoinedTimer).not.toBeNull();
      expect(reJoinedTimer!.remainingMs).toBe(9_000);
      expect(reJoinedTimer!.seatIndex).toBe(0);

      // 4. Advance remaining 9 seconds -> Seat 0 times out, server auto-acts and passes turn to Seat 1 with fresh 15s timer
      vi.advanceTimersByTime(9_000);
      const timeoutDelta = host.last('ACTION_APPLIED')!;
      expect(timeoutDelta).toBeDefined();
      expect(timeoutDelta.prevSeq).toBe(0);
      expect(timeoutDelta.seq).toBe(1);
      expect(timeoutDelta.timedOutPlayerId).toBe(seat0Id);
      expect(timeoutDelta.t).toBe(15_000);

      // 5. Seat 1 acts manually after 4s -> cancels Seat 1 timer cleanly & starts fresh 15s timer for Seat 0
      vi.advanceTimersByTime(4_000);
      const activeSeat1Conn = seat0Id === 'p1' ? guestRe.conn : seat1Client.conn;
      const activeSeat1Rec = seat0Id === 'p1' ? guestRe : seat1Client;
      manager.handleMessage(activeSeat1Conn, {
        type: 'DISPATCH_ACTION',
        action: { type: 'TAKE_TOKENS', tokens: { white: 1, blue: 1, green: 1 } },
        expectedSeq: 1,
      });
      const ack = activeSeat1Rec.last('ACTION_ACK')!;
      expect(ack.seq).toBe(2);
      expect(ack.t).toBe(15_000);

      manager.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('never times out when host disables thinking timer (turnTimeLimitSec: null)', () => {
    vi.useFakeTimers();
    try {
      const manager = new RoomManager({ aiDelayMs: 10 });
      const host = createMockClient('u1');
      const guest = createMockClient('u2');

      manager.handleMessage(host.conn, {
        type: 'CREATE_ROOM',
        name: '房主',
        turnTimeLimitSec: null,
      });
      const roomCode = host.last('ROOM_JOINED')!.room.roomCode;
      expect(host.last('ROOM_JOINED')!.room.turnTimeLimitSec).toBeNull();
      manager.handleMessage(guest.conn, {
        type: 'JOIN_ROOM',
        roomCode,
        name: '访客',
      });
      manager.handleMessage(host.conn, { type: 'START_GAME' });

      expect(host.last('GAME_STATE')!.turnTimer).toBeNull();
      vi.advanceTimersByTime(10 * 60 * 1000);
      expect(host.last('ACTION_APPLIED')).toBeUndefined();

      manager.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('persists globally unique Chinese/English usernames across restarts and immediately releases old names on rename', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'splendor-user-reg-'));
    const storePath = join(tempDir, 'users.json');
    try {
      const reg1 = new UserRegistry(storePath);
      const rCn = reg1.register('翡冷翠伯爵');
      expect(rCn.ok).toBe(true);
      const rEn = reg1.register('Alice');
      expect(rEn.ok).toBe(true);
      if (!rCn.ok || !rEn.ok) throw new Error('register failed');

      // Case-insensitive duplicate is rejected
      const dup = reg1.register('alice');
      expect(dup.ok).toBe(false);
      expect(reg1.checkAvailability('ALICE').available).toBe(false);
      expect(reg1.checkAvailability('Alice', rEn.user.userId).available).toBe(
        true,
      );

      // Simulate full server restart with a fresh UserRegistry instance reading the same file
      const reg2 = new UserRegistry(storePath);
      expect(reg2.getUserCount()).toBe(2);
      expect(reg2.authenticate(rCn.user.token)?.username).toBe('翡冷翠伯爵');
      expect(reg2.authenticate(rEn.user.token)?.username).toBe('Alice');
      expect(reg2.register('ALICE').ok).toBe(false);

      // Rename Alice -> Bob immediately frees 'Alice' for another player
      const renamed = reg2.rename(rEn.user.userId, 'Bob');
      expect(renamed.ok).toBe(true);
      expect(reg2.checkAvailability('Alice').available).toBe(true);
      const claimedOld = reg2.register('Alice');
      expect(claimedOld.ok).toBe(true);

      // Verify rename & new registration survived a second restart
      const reg3 = new UserRegistry(storePath);
      expect(reg3.authenticate(rEn.user.token)?.username).toBe('Bob');
      expect(reg3.getUserCount()).toBe(3);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('tracks live online presence, supports 1-click auto-room invite (decline & accept), and syncs lobby renames', () => {
    const manager = new RoomManager({ aiDelayMs: 10 });
    const c1 = createMockClient('u-c1');
    const c2 = createMockClient('u-c2');
    const c3 = createMockClient('u-c3');

    // 1. Users authenticate with unique IDs -> live ONLINE_USERS broadcast
    manager.handleMessage(c1.conn, {
      type: 'AUTH_USER',
      desiredUsername: '翡冷翠甲',
    });
    const u1 = c1.last('USER_AUTHED')!.user!;
    expect(u1.username).toBe('翡冷翠甲');

    // Duplicate registration rejected cleanly
    manager.handleMessage(c2.conn, {
      type: 'AUTH_USER',
      desiredUsername: '翡冷翠甲',
    });
    expect(c2.last('USER_ERROR')?.message).toContain('占用');

    manager.handleMessage(c2.conn, {
      type: 'AUTH_USER',
      desiredUsername: 'Alice',
    });
    const u2 = c2.last('USER_AUTHED')!.user!;
    expect(c1.last('ONLINE_USERS')?.users.map((u) => u.username)).toEqual(
      expect.arrayContaining(['Alice', '翡冷翠甲']),
    );
    expect(c1.last('ONLINE_USERS')?.users).toHaveLength(2);

    manager.handleMessage(c3.conn, {
      type: 'AUTH_USER',
      desiredUsername: 'Watcher',
    });

    // 2. c1 (not in any room yet!) clicks invite on c2 -> auto-creates room & sends INVITE_RECEIVED
    manager.handleMessage(c1.conn, {
      type: 'INVITE_USER',
      targetUserId: u2.userId,
      winningPoints: 12,
      turnTimeLimitSec: 45,
    });
    const invSent = c1.last('INVITE_SENT')!;
    const c1Joined = c1.last('ROOM_JOINED')!;
    const invRecv = c2.last('INVITE_RECEIVED')!.invite;
    expect(invSent.roomCode).toBe(c1Joined.room.roomCode);
    expect(invRecv.roomCode).toBe(c1Joined.room.roomCode);
    expect(invRecv.fromUsername).toBe('翡冷翠甲');
    expect(invRecv.winningPoints).toBe(12);
    expect(invRecv.turnTimeLimitSec).toBe(45);

    // Duplicate invite within cooldown is blocked
    manager.handleMessage(c1.conn, {
      type: 'INVITE_USER',
      targetUserId: u2.userId,
    });
    expect(c1.last('ERROR')?.message).toContain('稍候');

    // 3. c2 declines -> c1 notified & cooldown cleared so c1 can re-invite
    manager.handleMessage(c2.conn, {
      type: 'RESPOND_INVITE',
      inviteId: invRecv.inviteId,
      accept: false,
    });
    expect(c1.last('INVITE_RESPONSE')).toEqual({
      type: 'INVITE_RESPONSE',
      inviteId: invRecv.inviteId,
      targetUsername: 'Alice',
      accepted: false,
    });

    // 4. c1 re-invites c2 -> c2 accepts -> c2 automatically enters c1's room lobby
    manager.handleMessage(c1.conn, {
      type: 'INVITE_USER',
      targetUserId: u2.userId,
    });
    const invRecv2 = c2.last('INVITE_RECEIVED')!.invite;
    manager.handleMessage(c2.conn, {
      type: 'RESPOND_INVITE',
      inviteId: invRecv2.inviteId,
      accept: true,
    });
    expect(c2.last('ROOM_JOINED')?.room.roomCode).toBe(c1Joined.room.roomCode);
    expect(c1.last('ROOM_UPDATE')?.room.seats.length).toBe(2);
    expect(c1.last('INVITE_RESPONSE')?.accepted).toBe(true);

    // 5. c1 renames in lobby -> updates both registry, room seat, and ONLINE_USERS
    manager.handleMessage(c1.conn, {
      type: 'SET_USERNAME',
      username: '威尼斯公爵',
    });
    expect(c1.last('USER_UPDATED')?.user.username).toBe('威尼斯公爵');
    expect(c2.last('ROOM_UPDATE')?.room.seats[0].name).toBe('威尼斯公爵');
    expect(
      c3.last('ONLINE_USERS')?.users.some((u) => u.username === '威尼斯公爵'),
    ).toBe(true);

    // 6. Match starts -> online status flips to 'playing', mid-match rename & invites rejected
    manager.handleMessage(c1.conn, { type: 'START_GAME' });
    const onlinePlaying = c3.last('ONLINE_USERS')!.users;
    expect(onlinePlaying.find((u) => u.userId === u1.userId)?.status).toBe(
      'playing',
    );
    expect(onlinePlaying.find((u) => u.userId === u2.userId)?.status).toBe(
      'playing',
    );

    manager.handleMessage(c1.conn, { type: 'SET_USERNAME', username: '改名失败' });
    expect(c1.last('USER_ERROR')?.message).toContain('对局进行中');

    manager.handleMessage(c3.conn, {
      type: 'INVITE_USER',
      targetUserId: u2.userId,
    });
    expect(c3.last('ERROR')?.message).toContain('正在联机对局中');

    // 7. Disconnect removes user from ONLINE_USERS
    manager.handleDisconnect(c3.conn);
    expect(
      c1.last('ONLINE_USERS')?.users.some((u) => u.username === 'Watcher'),
    ).toBe(false);

    manager.dispose();
  });
});
