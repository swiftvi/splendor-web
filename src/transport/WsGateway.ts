import {
  ClientMessage,
  ServerMessage,
  UserProfile,
} from './multiplayerProtocol';

export const USER_PROFILE_STORAGE_KEY = 'splendor-user-profile-v1';

export function loadStoredUserProfile(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(USER_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    if (
      typeof parsed.userId === 'string' &&
      typeof parsed.username === 'string' &&
      typeof parsed.token === 'string' &&
      parsed.username.trim().length > 0
    ) {
      return {
        userId: parsed.userId,
        username: parsed.username,
        token: parsed.token,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredUserProfile(profile: UserProfile | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!profile) {
      window.localStorage.removeItem(USER_PROFILE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        USER_PROFILE_STORAGE_KEY,
        JSON.stringify(profile),
      );
    }
  } catch {
    // Ignore private-mode storage restrictions
  }
}

function defaultWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:5173/ws';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export type JsonMessageListener = (
  msg: ServerMessage,
  byteLength: number,
) => void;
export type BinaryMessageListener = (packet: Uint8Array) => void;
export type ConnectionStateListener = (connected: boolean) => void;

/**
 * Single persistent tab-wide WebSocket gateway (`/ws`).
 * Shared seamlessly by global user presence, real-time invites, online room sync,
 * and server-relayed binary voice frames — eliminating duplicate connections and
 * ensuring players stay visible online even in the Main Hall or Local AI games.
 */
class WsGateway {
  private ws: WebSocket | null = null;
  private wsUrl: string = defaultWsUrl();
  private outbox: ClientMessage[] = [];
  private jsonListeners = new Set<JsonMessageListener>();
  private binaryListeners = new Set<BinaryMessageListener>();
  private stateListeners = new Set<ConnectionStateListener>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private started = false;

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  connect(customUrl?: string): void {
    if (typeof window === 'undefined') return;
    if (customUrl) {
      this.wsUrl = customUrl;
    } else {
      this.wsUrl = defaultWsUrl();
    }
    this.started = true;
    this.ensureSocket();
  }

  sendJson(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return;
    }
    this.outbox.push(msg);
    if (this.outbox.length > 64) {
      this.outbox.shift();
    }
    this.started = true;
    this.ensureSocket();
  }

  sendBinary(packet: Uint8Array): void {
    if (
      !this.ws ||
      this.ws.readyState !== WebSocket.OPEN ||
      this.ws.bufferedAmount > 32_768
    ) {
      return;
    }
    const payload =
      packet.byteOffset === 0 &&
      packet.byteLength === packet.buffer.byteLength
        ? packet.buffer
        : packet.slice().buffer;
    this.ws.send(payload);
  }

  subscribeJson(listener: JsonMessageListener): () => void {
    this.jsonListeners.add(listener);
    return () => {
      this.jsonListeners.delete(listener);
    };
  }

  subscribeBinary(listener: BinaryMessageListener): () => void {
    this.binaryListeners.add(listener);
    return () => {
      this.binaryListeners.delete(listener);
    };
  }

  subscribeState(listener: ConnectionStateListener): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private emitState(connected: boolean): void {
    for (const listener of this.stateListeners) {
      listener(connected);
    }
  }

  private ensureSocket(): void {
    if (typeof window === 'undefined') return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempts = 0;

      // Always re-authenticate persisted unique user first on every socket open
      const stored = loadStoredUserProfile();
      ws.send(
        JSON.stringify({
          type: 'AUTH_USER',
          ...(stored?.token ? { token: stored.token } : {}),
        } satisfies ClientMessage),
      );

      // Flush any queued messages (avoiding duplicate AUTH_USER)
      if (this.outbox.length > 0) {
        const queued = this.outbox.splice(0, this.outbox.length);
        for (const msg of queued) {
          if (msg.type === 'AUTH_USER' && !msg.desiredUsername && stored?.token) {
            continue;
          }
          ws.send(JSON.stringify(msg));
        }
      }

      this.emitState(true);
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws) return;
      if (event.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(event.data);
        for (const listener of this.binaryListeners) {
          listener(bytes);
        }
        return;
      }
      if (typeof Blob !== 'undefined' && event.data instanceof Blob) {
        void event.data.arrayBuffer().then((buf) => {
          if (this.ws === ws) {
            const bytes = new Uint8Array(buf);
            for (const listener of this.binaryListeners) {
              listener(bytes);
            }
          }
        });
        return;
      }
      const rawText = String(event.data);
      try {
        const msg = JSON.parse(rawText) as ServerMessage;
        for (const listener of this.jsonListeners) {
          listener(msg, rawText.length);
        }
      } catch {
        // Ignore unparseable frames
      }
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.emitState(false);
      if (this.started) {
        this.scheduleReconnect();
      }
    });

    ws.addEventListener('error', () => {
      // Close event handles reconnect scheduling cleanly
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectAttempts += 1;
    const delayMs = Math.min(
      5000,
      500 * Math.pow(1.6, Math.min(this.reconnectAttempts - 1, 6)),
    );
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.started) {
        this.ensureSocket();
      }
    }, delayMs);
  }
}

export const wsGateway = new WsGateway();
