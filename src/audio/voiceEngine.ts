import type {
  SeatVoiceState,
  VoiceSignalPayload,
} from '../transport/multiplayerProtocol';
import { bgmPlayer } from './bgmPlayer';

export interface PeerAudioPref {
  volume: number; // 0..1
  muted: boolean;
}

export type PeerConnectionStatus = 'connecting' | 'connected' | 'failed';

export interface VoiceEngineSnapshot {
  joined: boolean;
  selfMuted: boolean;
  listenOnly: boolean;
  error: string | null;
  speakingIds: Record<string, boolean>;
  connectedPeerIds: Record<string, boolean>;
  peerStatuses: Record<string, PeerConnectionStatus>;
  autoMutedPeerIds: Record<string, 'same-device' | 'howling'>;
}

interface PeerEntry {
  playerId: string;
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  pendingIce: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  lastVoiceAt: number;
  fadeTimer: ReturnType<typeof setInterval> | null;
  fadeProgress: number; // 0..1 smooth anti-pop ramp
  howlingTicks: number;
  sameHostChecked: boolean;
}

type SignalSender = (targetPlayerId: string, signal: VoiceSignalPayload) => void;
type VoiceStateSender = (joined: boolean, muted: boolean) => void;
type SnapshotListener = (snapshot: VoiceEngineSnapshot) => void;

const AUDIO_SINK_ID = 'splendor-voice-audio-sink';
const SAME_HOST_CHANNEL = 'splendor-voice-same-host-v1';
const SPEECH_BITRATE_BPS = 40_000;
const VAD_AUDIO_LEVEL_THRESHOLD = 0.024;
const VAD_HOLD_MS = 340;
// Sustained simultaneous near-clipping energy on both local mic & remote playback => acoustic Larsen howling
const HOWLING_LEVEL_THRESHOLD = 0.36;
const HOWLING_TRIP_TICKS = 4; // ~480ms sustained dual-end saturation

function buildRtcConfig(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    {
      urls: [
        'stun:stun.qq.com:3478',
        'stun:stun.miwifi.com:3478',
        'stun:stun.cloudflare.com:3478',
        'stun:stun.l.google.com:19302',
      ],
    },
  ];

  const turnUrl = import.meta.env.VITE_TURN_URL as string | undefined;
  if (turnUrl) {
    const turnEntry: RTCIceServer = { urls: turnUrl };
    const turnUser = import.meta.env.VITE_TURN_USER as string | undefined;
    const turnCred = import.meta.env.VITE_TURN_CRED as string | undefined;
    if (turnUser) turnEntry.username = turnUser;
    if (turnCred) turnEntry.credential = turnCred;
    iceServers.push(turnEntry);
  }

  return { iceServers, iceCandidatePoolSize: 2 };
}

const RTC_CONFIG: RTCConfiguration = buildRtcConfig();

function upsertFmtpParam(params: string, key: string, value: string): string {
  const re = new RegExp(`(^|;)${key}=[^;\\r\\n]*`);
  if (re.test(params)) {
    return params.replace(re, `$1${key}=${value}`);
  }
  return params.length > 0 ? `${params};${key}=${value}` : `${key}=${value}`;
}

/**
 * Clean conservative Opus SDP tuning (matches Meet/Discord Web defaults):
 * - Pure mono (`stereo=0;sprop-stereo=0`) + in-band FEC (`useinbandfec=1`)
 * - Gentle 40 kbps speech bitrate (~5 KB/s) without overriding native CoreAudio capture/playback rates
 *   or conflicting with macOS hardware VPIO echo cancellation.
 */
export function tuneOpusSdp(sdp: string): string {
  const opusPtMatch = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000/i);
  if (!opusPtMatch) return sdp;
  const pt = opusPtMatch[1];

  const applyParams = (raw: string): string => {
    let next = raw.trim();
    next = upsertFmtpParam(next, 'stereo', '0');
    next = upsertFmtpParam(next, 'sprop-stereo', '0');
    next = upsertFmtpParam(next, 'useinbandfec', '1');
    next = upsertFmtpParam(next, 'maxaveragebitrate', String(SPEECH_BITRATE_BPS));
    return next;
  };

  const fmtpRe = new RegExp(`(a=fmtp:${pt}\\s+)([^\\r\\n]*)`);
  if (fmtpRe.test(sdp)) {
    return sdp.replace(fmtpRe, (_match, prefix: string, params: string) => {
      return `${prefix}${applyParams(params)}`;
    });
  }

  const rtpmapRe = new RegExp(`(a=rtpmap:${pt}\\s+opus\\/48000[^\\r\\n]*\\r?\\n)`, 'i');
  return sdp.replace(rtpmapRe, `$1a=fmtp:${pt} ${applyParams('minptime=10')}\r\n`);
}

/** Returns true when two ICE host candidates point to the exact same local IP address (same computer) */
export function isSameHostCandidatePair(
  localAddress: string | undefined,
  remoteAddress: string | undefined,
  localType?: string,
  remoteType?: string,
): boolean {
  if (!localAddress || !remoteAddress) return false;
  const normalize = (raw: string) =>
    raw
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, '')
      .replace(/%.*$/, '')
      .replace(/^::ffff:/, '');
  const normA = normalize(localAddress);
  const normB = normalize(remoteAddress);
  if (!normA || !normB) return false;
  if (normA === normB) {
    // Ignore public relay/srflx matches (e.g. two different devices behind the same home NAT router)
    if (
      localType === 'srflx' ||
      remoteType === 'srflx' ||
      localType === 'relay' ||
      remoteType === 'relay'
    ) {
      return false;
    }
    return true;
  }
  const isLoopback = (addr: string) =>
    addr === '127.0.0.1' || addr === '::1' || addr === 'localhost';
  return isLoopback(normA) && isLoopback(normB);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.85));
}

function getOrCreateAudioSink(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  let sink = document.getElementById(AUDIO_SINK_ID);
  if (!sink) {
    sink = document.createElement('div');
    sink.id = AUDIO_SINK_ID;
    sink.setAttribute('aria-hidden', 'true');
    sink.style.position = 'fixed';
    sink.style.width = '0';
    sink.style.height = '0';
    sink.style.overflow = 'hidden';
    sink.style.pointerEvents = 'none';
    document.body.appendChild(sink);
  }
  return sink;
}

interface SameHostMsg {
  kind: 'HELLO' | 'BYE';
  roomCode: string;
  playerId: string;
  tabId: string;
}

/**
 * Lightweight, anti-howling P2P WebRTC Voice Engine for 2-4 player Splendor rooms:
 * 1. Standard W3C getUserMedia constraints ONLY (`echoCancellation`, `noiseSuppression`,
 *    `autoGainControl`) — avoids macOS CoreAudio VPIO double-processing & sample-rate screeching!
 * 2. Zero Web Audio AudioContext tap on mic or remote tracks; remote <audio> mounted in DOM for 100% AEC3 reference.
 * 3. Instant Same-Machine Loopback Shield (BroadcastChannel across tabs + ICE host-IP check across
 *    Incognito / Safari) prevents instant MacBook speaker-to-mic Larsen howling ("鬼叫").
 * 4. Real-Time Anti-Howling Circuit Breaker protects even two separate devices placed side-by-side on speakerphone.
 */
export class VoiceEngine {
  private roomCode: string | null = null;
  private localPlayerId: string | null = null;
  private tabId = `tab-${Math.random().toString(36).slice(2, 10)}`;
  private sendSignal: SignalSender | null = null;
  private sendVoiceState: VoiceStateSender | null = null;
  private listeners = new Set<SnapshotListener>();

  private joined = false;
  private selfMuted = false;
  private listenOnly = false;
  private error: string | null = null;

  private localStream: MediaStream | null = null;
  private localLastVoiceAt = 0;
  private latestLocalLevel = 0;

  private peers = new Map<string, PeerEntry>();
  private peerPrefs = new Map<string, PeerAudioPref>();
  private userUnmutedOverride = new Set<string>();
  private sameHostPeerIds = new Set<string>();
  private autoMutedPeerIds: Record<string, 'same-device' | 'howling'> = {};

  private speakingIds: Record<string, boolean> = {};
  private connectedPeerIds: Record<string, boolean> = {};
  private peerStatuses: Record<string, PeerConnectionStatus> = {};
  private latestRoster: Record<string, SeatVoiceState> = {};

  private sameHostChannel: BroadcastChannel | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;
  private localStatsInFlight = false;

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): VoiceEngineSnapshot {
    return {
      joined: this.joined,
      selfMuted: this.selfMuted,
      listenOnly: this.listenOnly,
      error: this.error,
      speakingIds: { ...this.speakingIds },
      connectedPeerIds: { ...this.connectedPeerIds },
      peerStatuses: { ...this.peerStatuses },
      autoMutedPeerIds: { ...this.autoMutedPeerIds },
    };
  }

  /** Attaches current online room identity & signaling callbacks without activating mic */
  configureSession(
    roomCode: string | null,
    localPlayerId: string | null,
    sendSignal: SignalSender | null,
    sendVoiceState: VoiceStateSender | null,
  ): void {
    const changed =
      this.roomCode !== roomCode || this.localPlayerId !== localPlayerId;
    if (changed) {
      if (this.joined) {
        this.leave();
      }
      // Clear room-scoped preferences so same-device auto-mutes never bleed into a new room
      this.peerPrefs.clear();
      this.userUnmutedOverride.clear();
      this.sameHostPeerIds.clear();
      this.autoMutedPeerIds = {};
    }
    this.roomCode = roomCode;
    this.localPlayerId = localPlayerId;
    this.sendSignal = sendSignal;
    this.sendVoiceState = sendVoiceState;
  }

  getPeerPref(playerId: string): PeerAudioPref {
    return this.peerPrefs.get(playerId) ?? { volume: 0.85, muted: false };
  }

  setPeerVolume(playerId: string, volume: number): void {
    const prev = this.getPeerPref(playerId);
    const clamped = clamp01(volume);
    const unmuting = clamped > 0.005;
    if (unmuting && this.autoMutedPeerIds[playerId]) {
      this.clearAutoMuteForPeer(playerId, true);
    }
    const next: PeerAudioPref = {
      volume: clamped,
      muted: unmuting ? false : prev.muted,
    };
    this.peerPrefs.set(playerId, next);
    const entry = this.peers.get(playerId);
    if (
      unmuting &&
      entry &&
      entry.fadeProgress < 1 &&
      entry.fadeTimer === null &&
      entry.audioEl.srcObject
    ) {
      this.startSmoothFadeIn(entry);
    } else {
      this.applyPeerAudioOutput(playerId);
    }
  }

  setPeerMuted(playerId: string, muted: boolean): void {
    const prev = this.getPeerPref(playerId);
    const nextMuted = Boolean(muted);
    if (!nextMuted && this.autoMutedPeerIds[playerId]) {
      this.clearAutoMuteForPeer(playerId, true);
    }
    const next: PeerAudioPref = { ...prev, muted: nextMuted };
    this.peerPrefs.set(playerId, next);
    const entry = this.peers.get(playerId);
    if (
      !nextMuted &&
      entry &&
      entry.fadeProgress < 1 &&
      entry.fadeTimer === null &&
      entry.audioEl.srcObject
    ) {
      this.startSmoothFadeIn(entry);
    } else {
      this.applyPeerAudioOutput(playerId);
    }
  }

  async join(): Promise<void> {
    if (this.joined) return;
    if (!this.localPlayerId || !this.sendSignal || !this.sendVoiceState) {
      this.error = '请先加入联机房间再开启语音';
      this.emit();
      return;
    }
    if (typeof RTCPeerConnection === 'undefined') {
      this.error = '当前浏览器不支持 WebRTC 实时语音';
      this.emit();
      return;
    }

    this.error = null;
    this.listenOnly = false;
    this.selfMuted = false;
    this.userUnmutedOverride.clear();
    this.sameHostPeerIds.clear();
    this.autoMutedPeerIds = {};

    this.openSameHostChannel();
    // Probe same-browser tabs immediately while getUserMedia is initializing
    this.announceSameHost('HELLO');

    const micResult = await this.acquireMicrophone();
    if (!micResult.ok) {
      this.listenOnly = true;
      this.selfMuted = true;
      if (Object.keys(this.autoMutedPeerIds).length === 0) {
        this.error = micResult.reason;
      }
    }

    this.joined = true;
    bgmPlayer.setVoiceDucking(true);
    this.announceSameHost('HELLO');
    this.startVadLoop();
    this.sendVoiceState(true, this.selfMuted);
    this.syncPeersWithRoster(this.latestRoster);
    this.emit();
  }

  async toggleSelfMute(): Promise<void> {
    if (!this.joined) return;

    if (this.listenOnly && this.selfMuted) {
      const micResult = await this.acquireMicrophone();
      if (!micResult.ok) {
        this.error = micResult.reason;
        this.emit();
        return;
      }
      this.listenOnly = false;
      this.selfMuted = false;
      this.error = null;
      const track = this.localStream?.getAudioTracks()[0] ?? null;
      if (track && this.localStream) {
        for (const [remoteId, entry] of this.peers.entries()) {
          const sender = entry.pc
            .getSenders()
            .find((s) => s.track?.kind === 'audio');
          if (sender) {
            void sender.replaceTrack(track).then(() => this.capSenderBitrate(sender));
          } else {
            this.closePeer(remoteId);
            void this.createAndSendOffer(remoteId);
          }
        }
      }
      this.sendVoiceState?.(true, false);
      this.emit();
      return;
    }

    this.selfMuted = !this.selfMuted;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !this.selfMuted;
      }
    }
    if (this.selfMuted) {
      this.latestLocalLevel = 0;
      if (this.localPlayerId && this.speakingIds[this.localPlayerId]) {
        this.speakingIds = { ...this.speakingIds, [this.localPlayerId]: false };
      }
    }
    this.sendVoiceState?.(true, this.selfMuted);
    this.emit();
  }

  leave(): void {
    const wasJoined = this.joined;
    this.announceSameHost('BYE');
    this.closeSameHostChannel();

    this.joined = false;
    this.selfMuted = false;
    this.listenOnly = false;
    this.error = null;
    this.latestLocalLevel = 0;
    this.stopVadLoop();
    bgmPlayer.setVoiceDucking(false);

    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }

    // Restore peerPrefs that were only muted by automatic anti-howling guard
    for (const autoId of Object.keys(this.autoMutedPeerIds)) {
      const prev = this.peerPrefs.get(autoId);
      if (prev && prev.muted) {
        this.peerPrefs.set(autoId, { ...prev, muted: false });
      }
    }

    this.speakingIds = {};
    this.connectedPeerIds = {};
    this.peerStatuses = {};
    this.sameHostPeerIds.clear();
    this.userUnmutedOverride.clear();
    this.autoMutedPeerIds = {};

    if (wasJoined) {
      this.sendVoiceState?.(false, false);
    }
    this.emit();
  }

  syncPeersWithRoster(roster: Record<string, SeatVoiceState>): void {
    this.latestRoster = roster;
    if (!this.joined || !this.localPlayerId) return;

    const activeRemoteIds = new Set<string>();
    for (const [playerId, st] of Object.entries(roster)) {
      if (playerId === this.localPlayerId) continue;
      if (st.joined) {
        activeRemoteIds.add(playerId);
      }
    }

    for (const existingId of Array.from(this.peers.keys())) {
      if (!activeRemoteIds.has(existingId)) {
        this.closePeer(existingId);
      }
    }

    for (const remoteId of activeRemoteIds) {
      if (!this.peers.has(remoteId) && this.localPlayerId < remoteId) {
        void this.createAndSendOffer(remoteId);
      }
    }
  }

  async handleSignal(
    fromPlayerId: string,
    signal: VoiceSignalPayload,
  ): Promise<void> {
    if (!this.joined || !this.localPlayerId) return;

    try {
      if (signal.kind === 'offer') {
        if (this.peers.has(fromPlayerId)) {
          this.closePeer(fromPlayerId);
        }
        const entry = this.createPeer(fromPlayerId);
        await entry.pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
        if (this.peers.get(fromPlayerId) !== entry) return;

        entry.remoteDescSet = true;
        await this.flushPendingIce(entry);
        if (this.peers.get(fromPlayerId) !== entry) return;

        const answer = await entry.pc.createAnswer();
        if (this.peers.get(fromPlayerId) !== entry) return;

        const tunedSdp = answer.sdp ? tuneOpusSdp(answer.sdp) : answer.sdp;
        await entry.pc.setLocalDescription({ type: 'answer', sdp: tunedSdp });
        if (this.peers.get(fromPlayerId) !== entry) return;

        this.applyOutboundBitrate(entry.pc);
        if (tunedSdp) {
          this.sendSignal?.(fromPlayerId, { kind: 'answer', sdp: tunedSdp });
        }
      } else if (signal.kind === 'answer') {
        const entry = this.peers.get(fromPlayerId);
        if (!entry || entry.pc.signalingState !== 'have-local-offer') return;
        await entry.pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
        if (this.peers.get(fromPlayerId) !== entry) return;

        entry.remoteDescSet = true;
        this.applyOutboundBitrate(entry.pc);
        await this.flushPendingIce(entry);
      } else if (signal.kind === 'ice') {
        const entry = this.peers.get(fromPlayerId);
        if (!entry) return;
        const cand: RTCIceCandidateInit = {
          candidate: signal.candidate,
          sdpMid: signal.sdpMid,
          sdpMLineIndex: signal.sdpMLineIndex,
        };
        if (entry.remoteDescSet) {
          await entry.pc.addIceCandidate(cand);
        } else {
          entry.pendingIce.push(cand);
        }
      }
    } catch {
      // Ignore transient signaling races on fast leave/rejoin
    }
  }

  private openSameHostChannel(): void {
    this.closeSameHostChannel();
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const ch = new BroadcastChannel(SAME_HOST_CHANNEL);
      ch.onmessage = (ev: MessageEvent<SameHostMsg>) => {
        const msg = ev.data;
        if (!msg || !this.roomCode || !this.localPlayerId) return;
        if (msg.roomCode !== this.roomCode || msg.tabId === this.tabId) return;
        if (msg.playerId === this.localPlayerId) return;

        if (msg.kind === 'HELLO') {
          const isNew = !this.sameHostPeerIds.has(msg.playerId);
          this.sameHostPeerIds.add(msg.playerId);
          if (isNew) {
            // Reply so the newly opened tab also knows about us immediately
            this.announceSameHost('HELLO');
          }
          this.engageAutoMute(msg.playerId, 'same-device');
        } else if (msg.kind === 'BYE') {
          this.sameHostPeerIds.delete(msg.playerId);
        }
      };
      this.sameHostChannel = ch;
    } catch {
      // BroadcastChannel unavailable in restricted contexts
    }
  }

  private closeSameHostChannel(): void {
    if (this.sameHostChannel) {
      try {
        this.sameHostChannel.close();
      } catch {
        // Ignore
      }
      this.sameHostChannel = null;
    }
  }

  private announceSameHost(kind: 'HELLO' | 'BYE'): void {
    if (!this.sameHostChannel || !this.roomCode || !this.localPlayerId) return;
    try {
      const payload: SameHostMsg = {
        kind,
        roomCode: this.roomCode,
        playerId: this.localPlayerId,
        tabId: this.tabId,
      };
      this.sameHostChannel.postMessage(payload);
    } catch {
      // Ignore
    }
  }

  private engageAutoMute(playerId: string, reason: 'same-device' | 'howling'): void {
    if (reason === 'same-device' && this.userUnmutedOverride.has(playerId)) {
      return;
    }
    const alreadySame = this.autoMutedPeerIds[playerId] === reason;
    this.autoMutedPeerIds = { ...this.autoMutedPeerIds, [playerId]: reason };

    // Immediately silence audioEl to halt acoustic howling in <1ms
    const prev = this.getPeerPref(playerId);
    if (!prev.muted) {
      this.peerPrefs.set(playerId, { ...prev, muted: true });
    }
    const entry = this.peers.get(playerId);
    if (entry) {
      if (entry.fadeTimer !== null) {
        clearInterval(entry.fadeTimer);
        entry.fadeTimer = null;
      }
      entry.audioEl.muted = true;
      entry.audioEl.volume = 0;
      entry.howlingTicks = 0;
    }

    this.error =
      reason === 'same-device'
        ? '检测到同设备多窗口已自动静音以防回音啸叫（佩戴耳机后可在下方单独取消闭麦）'
        : '检测到扬声器与麦克风回授啸叫，已自动静音保护（请佩戴耳机或拉开设备距离后再取消闭麦）';

    if (!alreadySame || !prev.muted) {
      this.emit();
    }
  }

  private clearAutoMuteForPeer(playerId: string, byUser: boolean): void {
    if (byUser) {
      this.userUnmutedOverride.add(playerId);
    }
    if (this.autoMutedPeerIds[playerId]) {
      const next = { ...this.autoMutedPeerIds };
      delete next[playerId];
      this.autoMutedPeerIds = next;
      if (Object.keys(next).length === 0) {
        this.error = null;
      }
      this.emit();
    }
  }

  private applyPeerAudioOutput(playerId: string): void {
    const entry = this.peers.get(playerId);
    if (!entry) return;
    const pref = this.getPeerPref(playerId);
    const shouldMute = pref.muted || Boolean(this.autoMutedPeerIds[playerId]);
    entry.audioEl.muted = shouldMute;
    entry.audioEl.volume = shouldMute ? 0 : pref.volume * entry.fadeProgress;
  }

  private startSmoothFadeIn(entry: PeerEntry): void {
    if (this.autoMutedPeerIds[entry.playerId]) {
      entry.audioEl.muted = true;
      entry.audioEl.volume = 0;
      return;
    }
    if (entry.fadeTimer !== null) {
      clearInterval(entry.fadeTimer);
      entry.fadeTimer = null;
    }
    if (entry.audioEl.paused && entry.audioEl.srcObject) {
      void entry.audioEl.play().catch(() => {});
    }
    entry.fadeProgress = 0;
    this.applyPeerAudioOutput(entry.playerId);

    // 210ms smooth anti-pop ramp once ICE host-IP safety check has cleared
    entry.fadeTimer = setInterval(() => {
      if (this.peers.get(entry.playerId) !== entry) {
        if (entry.fadeTimer !== null) clearInterval(entry.fadeTimer);
        return;
      }
      if (this.autoMutedPeerIds[entry.playerId]) {
        entry.audioEl.muted = true;
        entry.audioEl.volume = 0;
        if (entry.fadeTimer !== null) {
          clearInterval(entry.fadeTimer);
          entry.fadeTimer = null;
        }
        return;
      }
      entry.fadeProgress = Math.min(1, entry.fadeProgress + 0.14);
      this.applyPeerAudioOutput(entry.playerId);
      if (entry.fadeProgress >= 1 && entry.fadeTimer !== null) {
        clearInterval(entry.fadeTimer);
        entry.fadeTimer = null;
      }
    }, 30);
  }

  private async inspectPeerSameHostIce(entry: PeerEntry): Promise<boolean> {
    if (this.sameHostPeerIds.has(entry.playerId)) {
      this.engageAutoMute(entry.playerId, 'same-device');
      return true;
    }
    if (entry.sameHostChecked || typeof entry.pc.getStats !== 'function') {
      return false;
    }
    try {
      const stats = await entry.pc.getStats();
      if (this.peers.get(entry.playerId) !== entry) return false;
      const locals = new Map<string, { address?: string; candidateType?: string }>();
      const remotes = new Map<string, { address?: string; candidateType?: string }>();
      let activePair: { localCandidateId?: string; remoteCandidateId?: string } | null = null;

      stats.forEach((report) => {
        const r = report as unknown as {
          id?: string;
          type?: string;
          state?: string;
          nominated?: boolean;
          address?: string;
          ip?: string;
          candidateType?: string;
          localCandidateId?: string;
          remoteCandidateId?: string;
        };
        if (r.type === 'local-candidate' && r.id) {
          locals.set(r.id, { address: r.address ?? r.ip, candidateType: r.candidateType });
        } else if (r.type === 'remote-candidate' && r.id) {
          remotes.set(r.id, { address: r.address ?? r.ip, candidateType: r.candidateType });
        } else if (
          r.type === 'candidate-pair' &&
          (r.nominated || r.state === 'succeeded')
        ) {
          activePair = {
            localCandidateId: r.localCandidateId,
            remoteCandidateId: r.remoteCandidateId,
          };
        }
      });

      if (!activePair) return false;
      const pair = activePair as { localCandidateId?: string; remoteCandidateId?: string };
      const loc = pair.localCandidateId ? locals.get(pair.localCandidateId) : undefined;
      const rem = pair.remoteCandidateId ? remotes.get(pair.remoteCandidateId) : undefined;
      if (!loc?.address || !rem?.address) return false;

      // Only mark checked once we actually inspected concrete candidate addresses
      entry.sameHostChecked = true;
      if (
        isSameHostCandidatePair(
          loc.address,
          rem.address,
          loc.candidateType,
          rem.candidateType,
        )
      ) {
        this.sameHostPeerIds.add(entry.playerId);
        this.engageAutoMute(entry.playerId, 'same-device');
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  private async acquireMicrophone(): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      return {
        ok: false,
        reason: '当前环境无麦克风接口，已进入仅收听模式',
      };
    }

    try {
      // Strictly clean W3C audio triad — NO experimental voiceIsolation or forced sampleRate/latency
      // which conflict with macOS CoreAudio VoiceProcessingIO and cause digital screeching!
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      this.localStream = stream;
      return { ok: true };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return {
          ok: false,
          reason: '未授予麦克风权限，已进入仅收听模式',
        };
      }
      return {
        ok: false,
        reason: '未检测到可用麦克风，已进入仅收听模式',
      };
    }
  }

  private createPeer(remotePlayerId: string): PeerEntry {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.preload = 'none';
    audioEl.volume = 0;
    audioEl.muted = true;

    const sink = getOrCreateAudioSink();
    if (sink) {
      sink.appendChild(audioEl);
    }

    const entry: PeerEntry = {
      playerId: remotePlayerId,
      pc,
      audioEl,
      pendingIce: [],
      remoteDescSet: false,
      lastVoiceAt: 0,
      fadeTimer: null,
      fadeProgress: 0,
      howlingTicks: 0,
      sameHostChecked: false,
    };

    if (this.sameHostPeerIds.has(remotePlayerId)) {
      this.engageAutoMute(remotePlayerId, 'same-device');
    }

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onicecandidate = (event) => {
      if (this.peers.get(remotePlayerId) !== entry) return;
      if (event.candidate) {
        this.sendSignal?.(remotePlayerId, {
          kind: 'ice',
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
        });
      }
    };

    pc.ontrack = (event) => {
      if (this.peers.get(remotePlayerId) !== entry) return;
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      if (entry.audioEl.srcObject !== stream) {
        entry.audioEl.srcObject = stream;
      }
      // Keep audioEl muted during ICE handshake so autoplay unlocks silently and same-device
      // host IP checks complete BEFORE a single frame of speaker audio can loop into the mic!
      void entry.audioEl.play().catch(() => {});
      if (this.sameHostPeerIds.has(remotePlayerId)) {
        this.engageAutoMute(remotePlayerId, 'same-device');
      } else if (
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed'
      ) {
        void this.inspectPeerSameHostIce(entry).then((isSame) => {
          if (this.peers.get(remotePlayerId) === entry && !isSame && entry.fadeProgress === 0) {
            this.startSmoothFadeIn(entry);
          }
        });
      }
    };

    const handleConnectedMediaGate = () => {
      if (this.peers.get(remotePlayerId) !== entry) return;
      void this.inspectPeerSameHostIce(entry).then((isSame) => {
        if (this.peers.get(remotePlayerId) !== entry) return;
        if (!isSame && entry.fadeProgress === 0 && entry.fadeTimer === null) {
          this.startSmoothFadeIn(entry);
        }
      });
    };

    pc.oniceconnectionstatechange = () => {
      if (this.peers.get(remotePlayerId) !== entry) return;
      if (
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed'
      ) {
        handleConnectedMediaGate();
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.peers.get(remotePlayerId) !== entry) return;
      const st = pc.connectionState;
      const isConn = st === 'connected';
      const nextStatus: PeerConnectionStatus =
        st === 'connected'
          ? 'connected'
          : st === 'failed'
            ? 'failed'
            : 'connecting';

      if (isConn) {
        handleConnectedMediaGate();
      }

      let dirty = false;
      if (Boolean(this.connectedPeerIds[remotePlayerId]) !== isConn) {
        this.connectedPeerIds = {
          ...this.connectedPeerIds,
          [remotePlayerId]: isConn,
        };
        dirty = true;
      }
      if (this.peerStatuses[remotePlayerId] !== nextStatus) {
        this.peerStatuses = {
          ...this.peerStatuses,
          [remotePlayerId]: nextStatus,
        };
        dirty = true;
      }
      if (st === 'failed') {
        this.error =
          '部分玩家处于严格对称型 NAT 网络，直连受阻（需在同一局域网或配置 TURN 中继）';
        dirty = true;
      }
      if (dirty) {
        this.emit();
      }
      if (st === 'closed') {
        this.closePeer(remotePlayerId);
      }
    };

    this.peerStatuses = {
      ...this.peerStatuses,
      [remotePlayerId]: 'connecting',
    };
    this.peers.set(remotePlayerId, entry);
    return entry;
  }

  private applyOutboundBitrate(pc: RTCPeerConnection): void {
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind === 'audio') {
        void this.capSenderBitrate(sender);
      }
    }
  }

  private async capSenderBitrate(sender: RTCRtpSender): Promise<void> {
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = SPEECH_BITRATE_BPS;
      await sender.setParameters(params);
    } catch {
      // Ignore browser bitrate cap errors
    }
  }

  private async createAndSendOffer(remotePlayerId: string): Promise<void> {
    const entry = this.createPeer(remotePlayerId);
    try {
      const offer = await entry.pc.createOffer({ offerToReceiveAudio: true });
      if (this.peers.get(remotePlayerId) !== entry) return;

      const tunedSdp = offer.sdp ? tuneOpusSdp(offer.sdp) : offer.sdp;
      await entry.pc.setLocalDescription({ type: 'offer', sdp: tunedSdp });
      if (this.peers.get(remotePlayerId) !== entry) return;

      if (tunedSdp) {
        this.sendSignal?.(remotePlayerId, { kind: 'offer', sdp: tunedSdp });
      }
    } catch {
      if (this.peers.get(remotePlayerId) === entry) {
        this.closePeer(remotePlayerId);
      }
    }
  }

  private async flushPendingIce(entry: PeerEntry): Promise<void> {
    if (entry.pendingIce.length === 0) return;
    const queued = entry.pendingIce.splice(0, entry.pendingIce.length);
    for (const cand of queued) {
      try {
        await entry.pc.addIceCandidate(cand);
      } catch {
        // Ignore stale candidates
      }
    }
  }

  private closePeer(playerId: string): void {
    const entry = this.peers.get(playerId);
    if (!entry) return;
    this.peers.delete(playerId);

    if (entry.fadeTimer !== null) {
      clearInterval(entry.fadeTimer);
      entry.fadeTimer = null;
    }

    entry.audioEl.muted = true;
    entry.audioEl.volume = 0;
    entry.audioEl.pause();
    entry.audioEl.srcObject = null;
    if (entry.audioEl.parentNode) {
      entry.audioEl.parentNode.removeChild(entry.audioEl);
    }
    try {
      entry.pc.close();
    } catch {
      // Ignore
    }

    let changed = false;
    if (this.speakingIds[playerId]) {
      const next = { ...this.speakingIds };
      delete next[playerId];
      this.speakingIds = next;
      changed = true;
    }
    if (this.connectedPeerIds[playerId]) {
      const next = { ...this.connectedPeerIds };
      delete next[playerId];
      this.connectedPeerIds = next;
      changed = true;
    }
    if (this.peerStatuses[playerId]) {
      const next = { ...this.peerStatuses };
      delete next[playerId];
      this.peerStatuses = next;
      changed = true;
    }
    if (this.autoMutedPeerIds[playerId]) {
      const next = { ...this.autoMutedPeerIds };
      delete next[playerId];
      this.autoMutedPeerIds = next;
      changed = true;
    }
    if (changed) {
      this.emit();
    }
  }

  private readRemoteAudioLevel(pc: RTCPeerConnection): number {
    let maxLevel = 0;
    for (const receiver of pc.getReceivers()) {
      if (receiver.track?.kind !== 'audio') continue;
      if (typeof receiver.getSynchronizationSources !== 'function') continue;
      try {
        const sources = receiver.getSynchronizationSources();
        for (const src of sources) {
          const level = typeof src.audioLevel === 'number' ? src.audioLevel : 0;
          if (level > maxLevel) maxLevel = level;
        }
      } catch {
        // Ignore transient receiver state
      }
    }
    return maxLevel;
  }

  private pollLocalAudioLevel(now: number): void {
    if (this.localStatsInFlight || this.selfMuted || !this.localPlayerId) return;
    const activePeer = Array.from(this.peers.values()).find(
      (entry) =>
        entry.pc.connectionState === 'connected' ||
        entry.pc.iceConnectionState === 'connected' ||
        entry.pc.iceConnectionState === 'completed',
    );
    if (!activePeer || typeof activePeer.pc.getStats !== 'function') return;

    this.localStatsInFlight = true;
    void activePeer.pc
      .getStats()
      .then((stats) => {
        if (!this.joined || this.selfMuted || !this.localPlayerId) return;
        let maxLevel = 0;
        stats.forEach((report) => {
          const rec = report as unknown as {
            type?: string;
            kind?: string;
            audioLevel?: number;
          };
          if (
            rec.type === 'media-source' &&
            rec.kind === 'audio' &&
            typeof rec.audioLevel === 'number' &&
            rec.audioLevel > maxLevel
          ) {
            maxLevel = rec.audioLevel;
          }
        });
        this.latestLocalLevel = maxLevel;
        if (maxLevel > VAD_AUDIO_LEVEL_THRESHOLD) {
          this.localLastVoiceAt = now;
        }
        const isSpeaking = now - this.localLastVoiceAt < VAD_HOLD_MS;
        if (Boolean(this.speakingIds[this.localPlayerId]) !== isSpeaking) {
          this.speakingIds = {
            ...this.speakingIds,
            [this.localPlayerId]: isSpeaking,
          };
          this.emit();
        }
      })
      .catch(() => {})
      .finally(() => {
        this.localStatsInFlight = false;
      });
  }

  private startVadLoop(): void {
    this.stopVadLoop();
    // 8 Hz zero-AudioContext native WebRTC VAD + Real-Time Anti-Howling Circuit Breaker
    this.vadTimer = setInterval(() => {
      if (!this.joined) return;
      const now = performance.now();
      let changed = false;
      let nextSpeaking: Record<string, boolean> | null = null;

      const updateFlag = (id: string, isNowSpeaking: boolean) => {
        const prev = Boolean(this.speakingIds[id]);
        if (prev !== isNowSpeaking) {
          if (!nextSpeaking) nextSpeaking = { ...this.speakingIds };
          nextSpeaking[id] = isNowSpeaking;
          changed = true;
        }
      };

      if (this.localPlayerId) {
        if (this.selfMuted) {
          this.latestLocalLevel = 0;
          updateFlag(this.localPlayerId, false);
        } else {
          this.pollLocalAudioLevel(now);
        }
      }

      for (const entry of this.peers.values()) {
        if (
          !entry.sameHostChecked &&
          (entry.pc.connectionState === 'connected' ||
            entry.pc.iceConnectionState === 'connected' ||
            entry.pc.iceConnectionState === 'completed')
        ) {
          void this.inspectPeerSameHostIce(entry);
        }
        const pref = this.getPeerPref(entry.playerId);
        const isMuted = pref.muted || Boolean(this.autoMutedPeerIds[entry.playerId]);
        if (!isMuted && pref.volume > 0.01) {
          const remoteLevel = this.readRemoteAudioLevel(entry.pc);
          if (remoteLevel > VAD_AUDIO_LEVEL_THRESHOLD) {
            entry.lastVoiceAt = now;
          }
          updateFlag(entry.playerId, now - entry.lastVoiceAt < VAD_HOLD_MS);

          // Anti-Howling Circuit Breaker: sustained simultaneous high saturation on both mic & speaker
          if (
            !this.selfMuted &&
            remoteLevel > HOWLING_LEVEL_THRESHOLD &&
            this.latestLocalLevel > HOWLING_LEVEL_THRESHOLD
          ) {
            entry.howlingTicks += 1;
            if (entry.howlingTicks >= HOWLING_TRIP_TICKS) {
              this.engageAutoMute(entry.playerId, 'howling');
              updateFlag(entry.playerId, false);
            }
          } else {
            entry.howlingTicks = Math.max(0, entry.howlingTicks - 1);
          }
        } else {
          entry.howlingTicks = 0;
          updateFlag(entry.playerId, false);
        }
      }

      if (changed && nextSpeaking) {
        this.speakingIds = nextSpeaking;
        this.emit();
      }
    }, 120);
  }

  private stopVadLoop(): void {
    if (this.vadTimer !== null) {
      clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
    this.localStatsInFlight = false;
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

export const voiceEngine = new VoiceEngine();
