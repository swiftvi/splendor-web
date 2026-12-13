import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  UserProfile,
  normalizeUsernameKey,
  validateUsername,
} from '../src/transport/multiplayerProtocol';

interface PersistedUserRecord {
  userId: string;
  token: string;
  username: string;
  createdAt: number;
  lastSeenAt: number;
}

interface PersistedUsersFile {
  version: 1;
  users: PersistedUserRecord[];
}

export type UserRegistryResult =
  | { ok: true; user: UserProfile }
  | { ok: false; reason: string };

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export function getDefaultUserStorePath(): string {
  if (process.env.SPLENDOR_USER_STORE_PATH) {
    return resolve(process.env.SPLENDOR_USER_STORE_PATH);
  }
  const dir = process.env.SPLENDOR_DATA_DIR
    ? resolve(process.env.SPLENDOR_DATA_DIR)
    : join(__dirname, 'data');
  return join(dir, 'users.json');
}

/**
 * Lightweight, atomic JSON-persisted unique username registry.
 * - Case-insensitive uniqueness across all registered users (Chinese, English, digits, etc.)
 * - Persists across page closes and server restarts via atomic tmp-file + rename writes
 * - Immediately releases old username whenever a user renames
 * - Supports in-memory mode (`storagePath = null`) for isolated unit tests
 */
export class UserRegistry {
  private readonly storagePath: string | null;
  private byToken = new Map<string, PersistedUserRecord>();
  private byUserId = new Map<string, PersistedUserRecord>();
  private byNameKey = new Map<string, PersistedUserRecord>();

  constructor(storagePath: string | null = null) {
    this.storagePath = storagePath;
    if (this.storagePath) {
      this.loadFromDisk();
    }
  }

  getUserCount(): number {
    return this.byUserId.size;
  }

  authenticate(token: string | undefined | null): UserProfile | null {
    if (!token || typeof token !== 'string') return null;
    const rec = this.byToken.get(token);
    if (!rec) return null;
    rec.lastSeenAt = Date.now();
    return this.toProfile(rec);
  }

  getByUserId(userId: string): UserProfile | null {
    const rec = this.byUserId.get(userId);
    return rec ? this.toProfile(rec) : null;
  }

  checkAvailability(
    rawUsername: string,
    excludeUserId?: string,
  ): { available: boolean; username: string; reason?: string } {
    const validated = validateUsername(rawUsername);
    if (!validated.valid) {
      return {
        available: false,
        username: rawUsername.trim(),
        reason: validated.reason,
      };
    }
    const key = normalizeUsernameKey(validated.name);
    const owner = this.byNameKey.get(key);
    if (owner && owner.userId !== excludeUserId) {
      return {
        available: false,
        username: validated.name,
        reason: '该 ID 已被其他玩家占用，请换一个',
      };
    }
    return { available: true, username: validated.name };
  }

  register(rawUsername: string): UserRegistryResult {
    const validated = validateUsername(rawUsername);
    if (!validated.valid) {
      return { ok: false, reason: validated.reason };
    }
    const key = normalizeUsernameKey(validated.name);
    if (this.byNameKey.has(key)) {
      return { ok: false, reason: '该 ID 已被其他玩家占用，请换一个' };
    }

    const now = Date.now();
    const record: PersistedUserRecord = {
      userId: `u_${randomBytes(6).toString('hex')}`,
      token: `ut_${randomBytes(16).toString('hex')}`,
      username: validated.name,
      createdAt: now,
      lastSeenAt: now,
    };

    this.byUserId.set(record.userId, record);
    this.byToken.set(record.token, record);
    this.byNameKey.set(key, record);
    this.persistToDisk();

    return { ok: true, user: this.toProfile(record) };
  }

  rename(userId: string, rawUsername: string): UserRegistryResult {
    const record = this.byUserId.get(userId);
    if (!record) {
      return { ok: false, reason: '用户身份无效，请重新确立名号' };
    }
    const validated = validateUsername(rawUsername);
    if (!validated.valid) {
      return { ok: false, reason: validated.reason };
    }

    const oldKey = normalizeUsernameKey(record.username);
    const newKey = normalizeUsernameKey(validated.name);
    const existing = this.byNameKey.get(newKey);
    if (existing && existing.userId !== userId) {
      return { ok: false, reason: '该 ID 已被其他玩家占用，请换一个' };
    }

    if (record.username === validated.name) {
      return { ok: true, user: this.toProfile(record) };
    }

    // Immediately release old username and bind new one
    if (oldKey !== newKey) {
      this.byNameKey.delete(oldKey);
    }
    record.username = validated.name;
    record.lastSeenAt = Date.now();
    this.byNameKey.set(newKey, record);
    this.persistToDisk();

    return { ok: true, user: this.toProfile(record) };
  }

  private toProfile(rec: PersistedUserRecord): UserProfile {
    return {
      userId: rec.userId,
      username: rec.username,
      token: rec.token,
    };
  }

  private loadFromDisk(): void {
    if (!this.storagePath || !existsSync(this.storagePath)) return;
    try {
      const raw = readFileSync(this.storagePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedUsersFile>;
      if (!Array.isArray(parsed.users)) return;
      for (const item of parsed.users) {
        if (
          !item ||
          typeof item.userId !== 'string' ||
          typeof item.token !== 'string' ||
          typeof item.username !== 'string'
        ) {
          continue;
        }
        const validated = validateUsername(item.username);
        if (!validated.valid) continue;
        const key = normalizeUsernameKey(validated.name);
        if (this.byNameKey.has(key) || this.byUserId.has(item.userId)) continue;
        const rec: PersistedUserRecord = {
          userId: item.userId,
          token: item.token,
          username: validated.name,
          createdAt:
            typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
          lastSeenAt:
            typeof item.lastSeenAt === 'number' ? item.lastSeenAt : Date.now(),
        };
        this.byUserId.set(rec.userId, rec);
        this.byToken.set(rec.token, rec);
        this.byNameKey.set(key, rec);
      }
    } catch (err) {
      console.warn('[Splendor] Failed to load persisted users.json:', err);
    }
  }

  private persistToDisk(): void {
    if (!this.storagePath) return;
    try {
      const dir = dirname(this.storagePath);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      const payload: PersistedUsersFile = {
        version: 1,
        users: Array.from(this.byUserId.values()),
      };
      const tmpPath = `${this.storagePath}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      renameSync(tmpPath, this.storagePath);
    } catch (err) {
      console.warn('[Splendor] Failed to persist users.json:', err);
    }
  }
}
