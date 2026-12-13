import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { ClientMessage, ServerMessage } from '../src/transport/multiplayerProtocol';
import { ClientConnection, RoomManager } from './roomManager';
import { UserRegistry, getDefaultUserStorePath } from './userRegistry';

const ATTACHED_FLAG = Symbol('splendor-ws-attached');

/**
 * Attaches the ultra-low-latency Splendor multiplayer WebSocket endpoint (`/ws`)
 * to any Node HTTP server without interfering with Vite HMR or other upgrade paths.
 * Disables Nagle's algorithm (`TCP_NODELAY`) and `perMessageDeflate` to eliminate
 * 40ms-200ms packet coalescing stalls and zlib CPU overhead on tiny real-time frames.
 */
export function attachMultiplayerWebSocket(
  httpServer: HttpServer | null | undefined,
  path = '/ws',
): RoomManager | null {
  if (!httpServer) return null;

  const tagged = httpServer as unknown as Record<symbol, RoomManager | undefined>;
  if (tagged[ATTACHED_FLAG]) {
    return tagged[ATTACHED_FLAG]!;
  }

  const userRegistry = new UserRegistry(getDefaultUserStorePath());
  const roomManager = new RoomManager({ userRegistry });
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
  });
  let nextConnId = 0;

  const onUpgrade = (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) => {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      return;
    }
    if (pathname !== path) {
      return;
    }

    // Disable Nagle's algorithm immediately so every sub-100B delta flushes on the wire in microseconds
    const tcpSocket = socket as Socket;
    if (typeof tcpSocket.setNoDelay === 'function') {
      tcpSocket.setNoDelay(true);
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  };

  httpServer.on('upgrade', onUpgrade);

  wss.on('connection', (ws: WebSocket) => {
    const connId = `ws-${++nextConnId}`;
    const conn: ClientConnection = {
      id: connId,
      send(message: ServerMessage) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(message));
        }
      },
      sendRaw(serialized: string) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(serialized);
        }
      },
      sendBinary(payload: Uint8Array) {
        // Backpressure guard: drop voice packets for congested sockets so slow listeners
        // never bloat server memory or stall real-time board game actions.
        if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 65_536) {
          ws.send(payload, { binary: true });
        }
      },
    };

    roomManager.handleConnect(conn);

    ws.on('message', (raw, isBinary) => {
      if (isBinary) {
        let bytes: Uint8Array;
        if (raw instanceof Uint8Array) {
          bytes = raw;
        } else if (Array.isArray(raw)) {
          bytes = Buffer.concat(raw);
        } else if (raw instanceof ArrayBuffer) {
          bytes = new Uint8Array(raw);
        } else {
          return;
        }
        roomManager.handleVoiceBinary(conn, bytes);
        return;
      }

      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        const parsed = JSON.parse(text) as ClientMessage;
        if (!parsed || typeof parsed.type !== 'string') {
          conn.send({ type: 'ERROR', message: '无效消息格式' });
          return;
        }
        roomManager.handleMessage(conn, parsed);
      } catch {
        conn.send({ type: 'ERROR', message: '消息解析失败' });
      }
    });

    ws.on('close', () => {
      roomManager.handleDisconnect(conn);
    });

    ws.on('error', () => {
      roomManager.handleDisconnect(conn);
    });
  });

  httpServer.on('close', () => {
    httpServer.off('upgrade', onUpgrade);
    wss.close();
    roomManager.dispose();
  });

  tagged[ATTACHED_FLAG] = roomManager;
  return roomManager;
}
