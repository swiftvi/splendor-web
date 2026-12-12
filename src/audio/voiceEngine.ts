import type { SeatVoiceState } from '../transport/multiplayerProtocol';
import { bgmPlayer } from './bgmPlayer';
import {
  VOICE_FRAME_SAMPLES,
  computeFrameRms,
  decodeVoiceFrame,
  downsampleTo16k,
  encodeVoiceFrame,
  upsampleFrom16k,
} from './voiceCodec';

export interface PeerAudioPref {
  volume: number; // 0..1
  muted: boolean;
}

export type PeerConnectionStatus = 'connecting' | 'connected' | 'failed';

export interface VoiceEngineSnapshot {
  joined: boolean;
  selfMuted: boolean;
  listenOnly: boolean;
  audioSuspended: boolean;
  error: string | null;
  speakingIds: Record<string, boolean>;
  connectedPeerIds: Record<string, boolean>;
  peerStatuses: Record<string, PeerConnectionStatus>;
  autoMutedPeerIds: Record<string, 'same-device' | 'howling'>;
}

interface RemotePeerPlayback {
  playerId: string;
  gainNode: GainNode;
  upsampleState: { lastSample: number };
  nextPlayTime: number;
  lastPacketAt: number;
  lastVoiceAt: number;
  lastRms: number;
  howlingTicks: number;
}

type FrameSender = (packet: Uint8Array) => void;
type VoiceStateSender = (joined: boolean, muted: boolean) => void;
type SnapshotListener = (snapshot: VoiceEngineSnapshot) => void;

const AUDIO_SINK_ID = 'splendor-voice-relay-audio-sink';
const SAME_HOST_CHANNEL = 'splendor-voice-same-host-v2';

// Speech VAD & bandwidth-saving DTX thresholds (tuned for soft mobile & MacBook mics)
const MIC_VAD_OPEN_RMS = 0.004;
const MIC_VAD_HOLD_MS = 480;
const REMOTE_SPEAKING_RMS = 0.006;
const REMOTE_SPEAKING_HOLD_MS = 380;

// Adaptive per-peer jitter buffer timing (smooth playback + low latency + anti-drift)
const JITTER_TARGET_SEC = 0.065; // 65 ms playout cushion
const JITTER_MAX_DRIFT_SEC = 0.25; // snap back if TCP stall queued >250ms
const BURST_FADE_SEC = 0.003; // 3 ms cosine fade-in on new speech burst (zero pop)

// Acoustic feedback circuit breaker (sustained near-clipping on both local mic & remote speaker)
const HOWLING_RMS_THRESHOLD = 0.34;
const HOWLING_TRIP_TICKS = 4; // ~480 ms sustained dual-end saturation

// Fallback inline worklet source (only used if static `/voice-capture-worklet.js` cannot load)
const FALLBACK_WORKLET_CODE = `
class SplendorMicCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(1024);
    this._len = 0;
  }
  process(inputs, outputs) {
    const input = inputs[0];
    if (input && input.length > 0 && input[0]) {
      const ch0 = input[0];
      const ch1 = input.length > 1 ? input[1] : null;
      for (let i = 0; i < ch0.length; i++) {
        this._buf[this._len++] = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
        if (this._len >= this._buf.length) {
          const out = this._buf;
          this.port.postMessage(out.buffer, [out.buffer]);
          this._buf = new Float32Array(1024);
          this._len = 0;
        }
      }
    }
    const output = outputs[0];
    if (output && output[0]) output[0].fill(0);
    return true;
  }
}
registerProcessor('splendor-mic-capture', SplendorMicCaptureProcessor);
`;

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 0.85;
  return Math.max(0, Math.min(1, v));
}

/**
 * Only Desktop Chromium (Chrome / Edge / Brave / Opera on desktop OS) benefits from
 * routing Web Audio through `MediaStreamAudioDestinationNode -> <audio>` for hardware AEC3.
 *
 * On Safari (macOS/iOS WebKit), Firefox, and ALL Android / mobile browsers, routing
 * `MediaStreamAudioDestinationNode` into `<audio>` frequently resolves `play()` yet
 * outputs 100% SILENCE; direct `AudioContext.destination` is native, reliable, and uses
 * the OS communication audio session's built-in hardware AEC directly!
 */
function shouldUseDesktopChromiumAecSink(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobileOrTablet =
    /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger|QQBrowser|UCBrowser|Quark|MiuiBrowser|HuaweiBrowser|SamsungBrowser|wv\)/i.test(
      ua,
    ) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1);
  if (isMobileOrTablet) return false;

  const isChromium = /Chrome\/|Chromium\/|Edg\//i.test(ua);
  const isFirefox = /Firefox\//i.test(ua);
  return isChromium && !isFirefox;
}

function getOrCreateAudioSink(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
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

/**
 * Configures Safari 17+ Web AudioSession API when available so iOS/macOS routes
 * full-duplex voice cleanly even if the physical iPhone mute switch is on.
 */
function configureBrowserAudioSession(mode: 'play-and-record' | 'auto'): void {
  if (typeof navigator === 'undefined') return;
  try {
    const audioSession = (
      navigator as unknown as { audioSession?: { type?: string } }
    ).audioSession;
    if (audioSession && 'type' in audioSession) {
      audioSession.type = mode;
    }
  } catch {
    // Ignore unsupported audioSession values
  }
}

/**
 * 100% Server-Relayed WebSocket Binary Voice Engine.
 *
 * Cross-browser hardened for Desktop Chrome, macOS/iOS Safari (WebKit), Firefox,
 * and Android mobile browsers:
 * - Zero RTCPeerConnection, zero STUN/ICE/SDP, zero P2P NAT failures.
 * - Unlocks AudioContext synchronously inside the click gesture, re-resumes immediately
 *   after `getUserMedia()` switches OS audio route, and monitors `statechange` /
 *   `interrupted` / `visibilitychange` + pointer gestures so Safari & Android never freeze.
 * - Uses direct `ctx.destination` on Safari & Android (fixing WebKit/Android silent
 *   `<audio srcObject=MediaStreamDestination>` bug) while preserving Desktop Chromium AEC3.
 * - Loads same-origin `/voice-capture-worklet.js` with realm-safe `ArrayBuffer` transfers,
 *   `-120 dB` keep-alive sink (preventing WebKit/Android dead-graph culling), and an
 *   automatic 1.2s live watchdog fallback to `ScriptProcessorNode`.
 * - Resamples decoded 16 kHz IMA-ADPCM frames to the AudioContext's native hardware
 *   `sampleRate` before `createBuffer`, eliminating non-native rate errors & clicks.
 */
class ServerRelayedVoiceEngine {
  private roomCode: string | null = null;
  private selfPlayerId: string | null = null;
  private sendVoiceFrame: FrameSender | null = null;
  private sendVoiceState: VoiceStateSender | null = null;

  private joined = false;
  private selfMuted = false;
  private listenOnly = false;
  private audioSuspended = false;
  private error: string | null = null;
  private joining = false;

  private audioCtx: AudioContext | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private outputDestNode: MediaStreamAudioDestinationNode | null = null;
  private outputAudioEl: HTMLAudioElement | null = null;
  private directSpeakerFallback = false;

  private localStream: MediaStream | null = null;
  private micSourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private keepAliveGain: GainNode | null = null;
  private workletLoadedCtx = new WeakSet<AudioContext>();
  private captureWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private capturedChunkCount = 0;

  // Capture DSP & DTX state
  private downsampleFilter = { lpY: 0, phase: 0, prevSample: 0 };
  private pcmQueue = new Float32Array(VOICE_FRAME_SAMPLES * 4);
  private pcmQueueLen = 0;
  private txSeq = 0;
  private lastLocalVoiceAt = 0;
  private lastLocalRms = 0;
  private wasTransmitting = false;

  // Per-peer playback & preferences
  private roster: Record<string, SeatVoiceState> = {};
  private peerPrefs = new Map<string, PeerAudioPref>();
  private peers = new Map<string, RemotePeerPlayback>();
  private speakingIds: Record<string, boolean> = {};
  private autoMutedPeers = new Map<string, 'same-device' | 'howling'>();
  private userUnmutedOverrides = new Set<string>();
  private sameDevicePeerIds = new Set<string>();

  private monitorTimer: ReturnType<typeof setInterval> | null = null;
  private broadcastChannel: BroadcastChannel | null = null;
  private gestureResumeBound = false;
  private listeners = new Set<SnapshotListener>();

  private readonly onUserGestureResume = () => {
    if (!this.joined || !this.audioCtx) return;
    if (this.audioCtx.state !== 'running') {
      void this.ensureAudioRunning();
    } else if (this.outputAudioEl?.paused) {
      void this.outputAudioEl.play().catch(() => {
        this.switchToDirectSpeakerFallback();
      });
    }
  };

  private readonly onVisibilityChange = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      this.joined &&
      this.audioCtx
    ) {
      void this.ensureAudioRunning();
    }
  };

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): VoiceEngineSnapshot {
    const connectedPeerIds: Record<string, boolean> = {};
    const peerStatuses: Record<string, PeerConnectionStatus> = {};
    if (this.joined) {
      for (const [peerId, st] of Object.entries(this.roster)) {
        if (peerId === this.selfPlayerId || !st.joined) continue;
        connectedPeerIds[peerId] = true;
        peerStatuses[peerId] = 'connected';
      }
    }

    const autoMutedPeerIds: Record<string, 'same-device' | 'howling'> = {};
    for (const [id, reason] of this.autoMutedPeers) {
      autoMutedPeerIds[id] = reason;
    }

    return {
      joined: this.joined,
      selfMuted: this.selfMuted,
      listenOnly: this.listenOnly,
      audioSuspended: this.audioSuspended,
      error: this.error,
      speakingIds: { ...this.speakingIds },
      connectedPeerIds,
      peerStatuses,
      autoMutedPeerIds,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  getPeerPref(playerId: string): PeerAudioPref {
    return this.peerPrefs.get(playerId) ?? { volume: 0.85, muted: false };
  }

  setPeerVolume(playerId: string, volume: number): void {
    const prev = this.getPeerPref(playerId);
    const next: PeerAudioPref = {
      volume: clampVolume(volume),
      muted: prev.muted,
    };
    this.peerPrefs.set(playerId, next);
    this.applyPeerGain(playerId);
  }

  setPeerMuted(playerId: string, muted: boolean): void {
    const prev = this.getPeerPref(playerId);
    const next: PeerAudioPref = {
      volume: prev.volume,
      muted: Boolean(muted),
    };
    this.peerPrefs.set(playerId, next);

    let autoChanged = false;
    if (!next.muted) {
      this.userUnmutedOverrides.add(playerId);
      if (this.autoMutedPeers.delete(playerId)) {
        autoChanged = true;
      }
      const peer = this.peers.get(playerId);
      if (peer) peer.howlingTicks = 0;
    } else {
      this.userUnmutedOverrides.delete(playerId);
    }

    this.applyPeerGain(playerId);
    if (autoChanged) {
      this.emit();
    }
  }

  /** Manually revives an OS-interrupted AudioContext (e.g. after an iOS phone call / app switch) */
  async resumeAudio(): Promise<void> {
    if (!this.joined || !this.audioCtx) return;
    await this.ensureAudioRunning();
  }

  configureSession(
    roomCode: string | null,
    selfPlayerId: string | null,
    sendVoiceFrame: FrameSender | null,
    sendVoiceState: VoiceStateSender | null,
  ): void {
    const roomChanged =
      this.roomCode !== roomCode || this.selfPlayerId !== selfPlayerId;

    this.roomCode = roomCode;
    this.selfPlayerId = selfPlayerId;
    this.sendVoiceFrame = sendVoiceFrame;
    this.sendVoiceState = sendVoiceState;

    if (!roomCode || !selfPlayerId) {
      this.leave();
      this.roster = {};
      return;
    }

    if (roomChanged && this.joined) {
      this.leave();
      return;
    }

    // On seamless WebSocket reconnect into the same room while joined,
    // immediately restore server-side voiceJoined / voiceMuted state!
    if (this.joined && this.sendVoiceState) {
      this.sendVoiceState(true, this.selfMuted);
    }
  }

  syncPeersWithRoster(roster: Record<string, SeatVoiceState>): void {
    this.roster = { ...roster };
    if (!this.joined) return;

    // Clean up playback nodes for peers who left the room or left voice
    for (const [peerId, peer] of [...this.peers.entries()]) {
      const st = this.roster[peerId];
      if (!st || !st.joined) {
        try {
          peer.gainNode.disconnect();
        } catch {
          // ignore
        }
        this.peers.delete(peerId);
        delete this.speakingIds[peerId];
        this.autoMutedPeers.delete(peerId);
      }
    }

    // Pre-create gain nodes for newly joined voice peers
    for (const [peerId, st] of Object.entries(this.roster)) {
      if (peerId === this.selfPlayerId || !st.joined) continue;
      this.ensurePeerPlayback(peerId);
    }

    this.emit();
  }

  async join(): Promise<void> {
    if (this.joined || this.joining) return;
    if (!this.roomCode || !this.selfPlayerId || !this.sendVoiceState) {
      this.error = '请先加入在线联机房间';
      this.emit();
      return;
    }

    this.joining = true;
    this.error = null;
    this.listenOnly = false;
    this.audioSuspended = false;
    this.autoMutedPeers.clear();
    this.userUnmutedOverrides.clear();
    this.sameDevicePeerIds.clear();
    this.pcmQueueLen = 0;
    this.downsampleFilter = { lpY: 0, phase: 0, prevSample: 0 };
    this.wasTransmitting = false;
    this.capturedChunkCount = 0;

    try {
      // 1. Configure Safari 17+ audioSession & create/unlock AudioContext SYNCHRONOUSLY inside click gesture!
      configureBrowserAudioSession('play-and-record');
      this.initAudioContextSync();

      // 2. Request local microphone (gracefully fall back to listen-only if unavailable/denied)
      const micReady = await this.initMicrophoneCapture();
      if (!micReady) {
        this.listenOnly = true;
        this.selfMuted = true;
      } else {
        this.listenOnly = false;
        this.selfMuted = false;
      }

      // 3. CRITICAL for Safari & Android: re-resume AudioContext AFTER getUserMedia()
      // because OS permission dialogs & PlayAndRecord route switches suspend/interrupt AudioContext!
      await this.finalizePlaybackOutput();
      await this.ensureAudioRunning();

      this.joined = true;
      this.bindResumeListeners();
      bgmPlayer.setVoiceDucking(true);
      this.startSameDeviceChannel();
      this.startMonitorLoop();

      // Ensure playback nodes exist for peers already in voice
      for (const [peerId, st] of Object.entries(this.roster)) {
        if (peerId !== this.selfPlayerId && st.joined) {
          this.ensurePeerPlayback(peerId);
        }
      }

      this.sendVoiceState(true, this.selfMuted);
      this.emit();
    } catch (err) {
      this.cleanupAllAudio();
      this.joined = false;
      this.audioSuspended = false;
      this.error =
        err instanceof Error ? err.message : '语音初始化失败，请重试';
      this.emit();
    } finally {
      this.joining = false;
    }
  }

  leave(): void {
    const wasJoined = this.joined;
    this.joined = false;
    this.joining = false;
    this.selfMuted = false;
    this.listenOnly = false;
    this.audioSuspended = false;
    this.error = null;
    this.speakingIds = {};
    this.lastLocalVoiceAt = 0;
    this.lastLocalRms = 0;
    this.wasTransmitting = false;
    this.pcmQueueLen = 0;
    this.capturedChunkCount = 0;
    this.autoMutedPeers.clear();
    this.userUnmutedOverrides.clear();
    this.sameDevicePeerIds.clear();

    this.unbindResumeListeners();
    this.stopMonitorLoop();
    this.stopSameDeviceChannel();
    this.cleanupAllAudio();
    configureBrowserAudioSession('auto');
    bgmPlayer.setVoiceDucking(false);

    if (wasJoined && this.sendVoiceState) {
      this.sendVoiceState(false, false);
    }
    this.emit();
  }

  async toggleSelfMute(): Promise<void> {
    if (!this.joined) return;

    await this.ensureAudioRunning();

    if (this.listenOnly) {
      // Retry acquiring microphone if previously in listen-only mode
      this.error = null;
      const micReady = await this.initMicrophoneCapture();
      await this.ensureAudioRunning();
      if (!micReady) {
        this.emit();
        return;
      }
      this.listenOnly = false;
      this.selfMuted = false;
      this.sendVoiceState?.(true, false);
      this.emit();
      return;
    }

    this.selfMuted = !this.selfMuted;
    this.pcmQueueLen = 0;
    this.downsampleFilter = { lpY: 0, phase: 0, prevSample: 0 };
    this.wasTransmitting = false;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !this.selfMuted;
      }
    }
    if (this.selfMuted && this.selfPlayerId && this.speakingIds[this.selfPlayerId]) {
      this.speakingIds[this.selfPlayerId] = false;
    }
    this.sendVoiceState?.(true, this.selfMuted);
    this.emit();
  }

  /**
   * Handles a binary voice audio packet relayed from the WebSocket server.
   */
  handleIncomingFrame(packet: Uint8Array): void {
    if (!this.joined || !this.audioCtx) return;

    const decoded = decodeVoiceFrame(packet);
    if (!decoded) return;
    const { fromPlayerId, rms, samples } = decoded;
    if (!fromPlayerId || fromPlayerId === this.selfPlayerId) return;

    const peer = this.ensurePeerPlayback(fromPlayerId);
    if (!peer) return;

    const nowMs = performance.now();
    peer.lastPacketAt = nowMs;
    peer.lastRms = rms;
    if (rms >= REMOTE_SPEAKING_RMS) {
      peer.lastVoiceAt = nowMs;
      if (!this.speakingIds[fromPlayerId]) {
        this.speakingIds[fromPlayerId] = true;
        this.emit();
      }
    }

    // Skip scheduling work if locally muted or auto-muted
    if (this.isPeerEffectivelyMuted(fromPlayerId)) {
      return;
    }

    const ctx = this.audioCtx;
    if (ctx.state !== 'running') {
      if (!this.audioSuspended) {
        this.audioSuspended = true;
        this.emit();
      }
      void this.ensureAudioRunning();
      return;
    }

    // Resample 16 kHz decoded speech up to the AudioContext's exact native hardware sampleRate
    // so createBuffer() NEVER throws NotSupportedError or clicks on Safari & Android browsers!
    const nativeRate = Math.max(8000, Math.round(ctx.sampleRate || 48000));
    const nativeSamples = upsampleFrom16k(
      samples,
      nativeRate,
      peer.upsampleState,
    );
    if (nativeSamples.length === 0) return;

    const audioBuf = ctx.createBuffer(1, nativeSamples.length, nativeRate);
    const channelData = audioBuf.getChannelData(0);

    const nowSec = ctx.currentTime;
    const isFreshBurst = peer.nextPlayTime < nowSec + 0.002;

    if (isFreshBurst) {
      // Smooth 3ms cosine fade-in on start of a new speech burst -> zero click/pop
      const fadeLen = Math.min(
        Math.max(16, Math.round(nativeRate * BURST_FADE_SEC)),
        nativeSamples.length,
      );
      for (let i = 0; i < fadeLen; i++) {
        const gain = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeLen);
        channelData[i] = nativeSamples[i] * gain;
      }
      for (let i = fadeLen; i < nativeSamples.length; i++) {
        channelData[i] = nativeSamples[i];
      }
      peer.nextPlayTime = nowSec + JITTER_TARGET_SEC;
    } else {
      channelData.set(nativeSamples);
      // Guard against runaway TCP queue latency after brief network pauses
      if (peer.nextPlayTime > nowSec + JITTER_MAX_DRIFT_SEC) {
        peer.nextPlayTime = nowSec + JITTER_TARGET_SEC + 0.02;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(peer.gainNode);
    src.start(peer.nextPlayTime);
    peer.nextPlayTime += audioBuf.duration;
  }

  private isPeerEffectivelyMuted(playerId: string): boolean {
    if (this.autoMutedPeers.has(playerId)) return true;
    const pref = this.getPeerPref(playerId);
    return pref.muted || pref.volume <= 0.001;
  }

  private ensurePeerPlayback(playerId: string): RemotePeerPlayback | null {
    const existing = this.peers.get(playerId);
    if (existing) return existing;
    if (!this.audioCtx || !this.masterCompressor) return null;

    const gainNode = this.audioCtx.createGain();
    gainNode.connect(this.masterCompressor);

    const entry: RemotePeerPlayback = {
      playerId,
      gainNode,
      upsampleState: { lastSample: 0 },
      nextPlayTime: 0,
      lastPacketAt: 0,
      lastVoiceAt: 0,
      lastRms: 0,
      howlingTicks: 0,
    };
    this.peers.set(playerId, entry);

    // If we already detected this peer lives on the exact same machine/browser, auto-mute it
    if (
      this.sameDevicePeerIds.has(playerId) &&
      !this.userUnmutedOverrides.has(playerId)
    ) {
      this.autoMutedPeers.set(playerId, 'same-device');
    }

    this.applyPeerGain(playerId);
    return entry;
  }

  private applyPeerGain(playerId: string): void {
    const peer = this.peers.get(playerId);
    if (!peer || !this.audioCtx) return;

    const muted = this.isPeerEffectivelyMuted(playerId);
    const pref = this.getPeerPref(playerId);
    // Gentle perceptual loudness curve up to 1.35x so quiet mobile/laptop mics are easy to hear
    const targetGain = muted ? 0 : Math.pow(pref.volume, 1.12) * 1.35;
    const now = this.audioCtx.currentTime;
    try {
      peer.gainNode.gain.cancelScheduledValues(now);
      peer.gainNode.gain.setTargetAtTime(targetGain, now, 0.015);
    } catch {
      peer.gainNode.gain.value = targetGain;
    }
  }

  /**
   * Synchronously initializes and unlocks the Web Audio graph inside the user's tap/click
   * call stack BEFORE any `await` (essential for iOS/macOS Safari and Android gesture gates).
   */
  private initAudioContextSync(): void {
    if (typeof window === 'undefined') return;
    if (this.audioCtx) {
      this.unlockContextSync(this.audioCtx);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('当前浏览器不支持 Web Audio 语音播放');
    }

    let ctx: AudioContext;
    try {
      ctx = new AudioCtx({ latencyHint: 'interactive' });
    } catch {
      ctx = new AudioCtx();
    }

    // Soft speech limiter prevents multi-speaker clipping and protects ears
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 16;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;

    ctx.onstatechange = () => {
      const suspended = ctx.state !== 'running';
      if (this.audioSuspended !== suspended) {
        this.audioSuspended = suspended;
        if (this.joined) this.emit();
      }
      if (this.joined && suspended) {
        void ctx.resume().catch(() => {});
      }
    };

    this.audioCtx = ctx;
    this.masterCompressor = compressor;
    this.directSpeakerFallback = false;

    // Unlock immediately inside the synchronous user gesture!
    this.unlockContextSync(ctx);
  }

  private unlockContextSync(ctx: AudioContext): void {
    try {
      const silent = ctx.createBuffer(1, 1, Math.max(8000, ctx.sampleRate || 48000));
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => {});
    }
  }

  /**
   * Connects the master speech compressor to the most reliable output path for this browser:
   * - Safari (macOS/iOS), Firefox & ALL Android/mobile browsers -> direct `ctx.destination`
   *   (avoids the well-known WebKit & Android silent `<audio srcObject=MediaStreamDestination>` bug).
   * - Desktop Chromium -> `MediaStreamAudioDestination -> hidden <audio>` for hardware AEC3,
   *   with automatic fallback to direct `ctx.destination`.
   */
  private async finalizePlaybackOutput(): Promise<void> {
    const ctx = this.audioCtx;
    const compressor = this.masterCompressor;
    if (!ctx || !compressor) return;

    if (this.directSpeakerFallback || this.outputDestNode) {
      if (this.outputAudioEl?.paused) {
        try {
          await this.outputAudioEl.play();
        } catch {
          this.switchToDirectSpeakerFallback();
        }
      }
      return;
    }

    if (
      shouldUseDesktopChromiumAecSink() &&
      typeof ctx.createMediaStreamDestination === 'function'
    ) {
      const dest = ctx.createMediaStreamDestination();
      compressor.connect(dest);
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', '');
      audioEl.muted = false;
      audioEl.volume = 1.0;
      audioEl.srcObject = dest.stream;

      const sink = getOrCreateAudioSink();
      sink?.appendChild(audioEl);

      this.outputDestNode = dest;
      this.outputAudioEl = audioEl;

      try {
        await audioEl.play();
        if (audioEl.paused) {
          this.switchToDirectSpeakerFallback();
        }
      } catch {
        this.switchToDirectSpeakerFallback();
      }
    } else {
      this.switchToDirectSpeakerFallback();
    }
  }

  private async ensureAudioRunning(): Promise<void> {
    const ctx = this.audioCtx;
    if (!ctx) return;

    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        // Will retry on next user pointer/touch gesture
      }
    }

    if (this.outputAudioEl?.paused) {
      try {
        await this.outputAudioEl.play();
      } catch {
        this.switchToDirectSpeakerFallback();
      }
    }

    const nowSuspended = ctx.state !== 'running';
    if (this.audioSuspended !== nowSuspended) {
      this.audioSuspended = nowSuspended;
      if (this.joined) this.emit();
    }
  }

  private bindResumeListeners(): void {
    if (typeof window === 'undefined' || this.gestureResumeBound) return;
    this.gestureResumeBound = true;
    window.addEventListener('pointerdown', this.onUserGestureResume, { passive: true });
    window.addEventListener('touchend', this.onUserGestureResume, { passive: true });
    window.addEventListener('keydown', this.onUserGestureResume, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private unbindResumeListeners(): void {
    if (typeof window === 'undefined' || !this.gestureResumeBound) return;
    this.gestureResumeBound = false;
    window.removeEventListener('pointerdown', this.onUserGestureResume);
    window.removeEventListener('touchend', this.onUserGestureResume);
    window.removeEventListener('keydown', this.onUserGestureResume);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  private switchToDirectSpeakerFallback(): void {
    if (this.directSpeakerFallback || !this.audioCtx || !this.masterCompressor) {
      return;
    }
    this.directSpeakerFallback = true;
    if (this.outputAudioEl) {
      try {
        this.outputAudioEl.pause();
        this.outputAudioEl.srcObject = null;
        this.outputAudioEl.remove();
      } catch {
        // ignore
      }
      this.outputAudioEl = null;
    }
    if (this.outputDestNode) {
      try {
        this.masterCompressor.disconnect(this.outputDestNode);
      } catch {
        // ignore
      }
      this.outputDestNode = null;
    }
    this.masterCompressor.connect(this.audioCtx.destination);
  }

  private async requestMicrophoneStream(): Promise<MediaStream> {
    try {
      // Omit rigid `channelCount: 1` so stereo-only Android HAL & Safari USB mics never fail
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'NotFoundError') {
        throw err;
      }
      // Graceful retry with bare `{ audio: true }` for strict mobile / OEM browsers
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
    }
  }

  private async initMicrophoneCapture(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.error = '当前环境不支持麦克风（需 HTTPS 或 localhost），已进入仅收听模式';
      return false;
    }
    if (!this.audioCtx) return false;

    try {
      const stream = await this.requestMicrophoneStream();

      this.stopMicrophoneCapture();
      this.localStream = stream;
      this.capturedChunkCount = 0;

      const ctx = this.audioCtx;
      // Re-resume immediately before building mic graph in case permission modal suspended ctx
      if (ctx.state !== 'running') {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      this.micSourceNode = source;

      // Ultra-quiet (-120 dB, below 16-bit DAC quantization floor = exact digital silence at speakers)
      // non-zero keep-alive sink prevents WebKit/Safari & Android from optimizing away the mic branch!
      const keepAlive = ctx.createGain();
      keepAlive.gain.value = 1e-6;
      keepAlive.connect(ctx.destination);
      this.keepAliveGain = keepAlive;

      const attachedWorklet = await this.tryAttachCaptureWorklet(
        ctx,
        source,
        keepAlive,
      );
      if (attachedWorklet) {
        this.armWorkletWatchdog(ctx, source, keepAlive);
      } else {
        this.attachScriptProcessorFallback(ctx, source, keepAlive);
      }

      return true;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.error = '麦克风权限被拒绝，已进入仅收听模式';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.error = '未检测到麦克风设备，已进入仅收听模式';
      } else {
        this.error = '无法开启麦克风，已进入仅收听模式';
      }
      return false;
    }
  }

  /**
   * If AudioWorklet connects without throwing yet delivers 0 PCM buffers within 1200ms
   * (a known quirk on certain Safari versions & Android OEM WebViews), seamlessly hot-swap
   * to ScriptProcessorNode so outgoing microphone capture always works.
   */
  private armWorkletWatchdog(
    ctx: AudioContext,
    source: MediaStreamAudioSourceNode,
    keepAlive: GainNode,
  ): void {
    this.clearCaptureWatchdog();
    this.captureWatchdogTimer = setTimeout(() => {
      this.captureWatchdogTimer = null;
      if (
        !this.joined ||
        this.listenOnly ||
        !this.workletNode ||
        this.audioCtx !== ctx ||
        this.micSourceNode !== source ||
        this.capturedChunkCount > 0
      ) {
        return;
      }

      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
      this.attachScriptProcessorFallback(ctx, source, keepAlive);
    }, 1200);
  }

  private clearCaptureWatchdog(): void {
    if (this.captureWatchdogTimer !== null) {
      clearTimeout(this.captureWatchdogTimer);
      this.captureWatchdogTimer = null;
    }
  }

  private async tryAttachCaptureWorklet(
    ctx: AudioContext,
    source: MediaStreamAudioSourceNode,
    keepAlive: GainNode,
  ): Promise<boolean> {
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
      return false;
    }

    try {
      if (!this.workletLoadedCtx.has(ctx)) {
        const base =
          (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
        const staticUrl = `${base}voice-capture-worklet.js`;
        let loaded = false;
        try {
          await ctx.audioWorklet.addModule(staticUrl);
          loaded = true;
        } catch {
          // Fallback to inline Blob module if static path is unavailable in test/custom hosts
          if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
            const blob = new Blob([FALLBACK_WORKLET_CODE], {
              type: 'application/javascript',
            });
            const blobUrl = URL.createObjectURL(blob);
            try {
              await ctx.audioWorklet.addModule(blobUrl);
              loaded = true;
            } finally {
              // Delay revocation slightly so Safari finishes reading the module script
              setTimeout(() => {
                try {
                  URL.revokeObjectURL(blobUrl);
                } catch {
                  // ignore
                }
              }, 2000);
            }
          }
        }
        if (!loaded) return false;
        this.workletLoadedCtx.add(ctx);
      }

      if (!this.audioCtx || this.audioCtx !== ctx) {
        return false;
      }

      const worklet = new AudioWorkletNode(ctx, 'splendor-mic-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      worklet.port.onmessage = (e: MessageEvent<ArrayBuffer | ArrayBufferView>) => {
        const data = e.data;
        let pcm: Float32Array | null = null;
        if (data instanceof ArrayBuffer) {
          pcm = new Float32Array(data);
        } else if (ArrayBuffer.isView(data)) {
          // Realm-safe view extraction (never fails cross-realm instanceof Float32Array in WebKit)
          pcm = new Float32Array(
            data.buffer,
            data.byteOffset,
            Math.floor(data.byteLength / 4),
          );
        }
        if (pcm && pcm.length > 0) {
          this.capturedChunkCount += 1;
          this.handleCapturedPcmChunk(pcm, ctx.sampleRate);
        }
      };

      source.connect(worklet);
      worklet.connect(keepAlive);
      this.workletNode = worklet;
      return true;
    } catch {
      return false;
    }
  }

  private attachScriptProcessorFallback(
    ctx: AudioContext,
    source: MediaStreamAudioSourceNode,
    keepAlive: GainNode,
  ): void {
    if (typeof ctx.createScriptProcessor !== 'function') return;
    try {
      const proc = ctx.createScriptProcessor(2048, 2, 1);
      proc.onaudioprocess = (ev) => {
        const inBuf = ev.inputBuffer;
        const ch0 = inBuf.getChannelData(0);
        const ch1 = inBuf.numberOfChannels > 1 ? inBuf.getChannelData(1) : null;
        this.capturedChunkCount += 1;
        if (ch1) {
          const mixed = new Float32Array(ch0.length);
          for (let i = 0; i < ch0.length; i++) {
            mixed[i] = (ch0[i] + ch1[i]) * 0.5;
          }
          this.handleCapturedPcmChunk(mixed, ctx.sampleRate);
        } else {
          this.handleCapturedPcmChunk(ch0, ctx.sampleRate);
        }
        // Explicitly silence output channel so zero mic loopback ever reaches keepAlive
        ev.outputBuffer.getChannelData(0).fill(0);
      };
      source.connect(proc);
      proc.connect(keepAlive);
      this.scriptNode = proc;
    } catch {
      // ignore
    }
  }

  private handleCapturedPcmChunk(
    rawPcm: Float32Array,
    inputSampleRate: number,
  ): void {
    if (!this.joined || this.selfMuted || this.listenOnly) {
      this.lastLocalRms = 0;
      return;
    }

    const downsampled = downsampleTo16k(
      rawPcm,
      inputSampleRate,
      this.downsampleFilter,
    );
    if (downsampled.length === 0) return;

    // Append into contiguous ring buffer and emit exact 640-sample (40ms) IMA-ADPCM frames
    if (this.pcmQueueLen + downsampled.length > this.pcmQueue.length) {
      const nextBuf = new Float32Array(
        Math.max(this.pcmQueue.length * 2, this.pcmQueueLen + downsampled.length),
      );
      nextBuf.set(this.pcmQueue.subarray(0, this.pcmQueueLen), 0);
      this.pcmQueue = nextBuf;
    }
    this.pcmQueue.set(downsampled, this.pcmQueueLen);
    this.pcmQueueLen += downsampled.length;

    while (this.pcmQueueLen >= VOICE_FRAME_SAMPLES) {
      const frame = this.pcmQueue.slice(0, VOICE_FRAME_SAMPLES);
      this.pcmQueue.copyWithin(0, VOICE_FRAME_SAMPLES, this.pcmQueueLen);
      this.pcmQueueLen -= VOICE_FRAME_SAMPLES;
      this.processAndTransmitFrame(frame);
    }
  }

  private processAndTransmitFrame(frame: Float32Array): void {
    const now = performance.now();
    const rms = computeFrameRms(frame);
    this.lastLocalRms = rms;

    const voiceActive = rms >= MIC_VAD_OPEN_RMS;
    if (voiceActive) {
      this.lastLocalVoiceAt = now;
    }

    const withinHangover = now - this.lastLocalVoiceAt <= MIC_VAD_HOLD_MS;
    const isSelfSpeaking = withinHangover;

    if (this.selfPlayerId && Boolean(this.speakingIds[this.selfPlayerId]) !== isSelfSpeaking) {
      this.speakingIds[this.selfPlayerId] = isSelfSpeaking;
      this.emit();
    }

    if (!withinHangover) {
      if (this.wasTransmitting) {
        // Send one gentle 4ms fade-out tail frame so receiver closes burst with zero click
        const tailLen = Math.min(64, frame.length);
        for (let i = 0; i < tailLen; i++) {
          frame[i] *= 1 - i / tailLen;
        }
        for (let i = tailLen; i < frame.length; i++) {
          frame[i] = 0;
        }
        const tailPacket = encodeVoiceFrame(frame, this.txSeq++ & 0xffff);
        this.sendVoiceFrame?.(tailPacket);
        this.wasTransmitting = false;
      }
      return;
    }

    this.wasTransmitting = true;
    const packet = encodeVoiceFrame(frame, this.txSeq++ & 0xffff);
    this.sendVoiceFrame?.(packet);
  }

  private startSameDeviceChannel(): void {
    if (typeof BroadcastChannel === 'undefined' || !this.roomCode || !this.selfPlayerId) {
      return;
    }
    this.stopSameDeviceChannel();

    try {
      const ch = new BroadcastChannel(SAME_HOST_CHANNEL);
      this.broadcastChannel = ch;
      const roomCode = this.roomCode;
      const selfId = this.selfPlayerId;

      ch.onmessage = (ev: MessageEvent<{ kind?: string; roomCode?: string; playerId?: string }>) => {
        const data = ev.data;
        if (!data || data.roomCode !== roomCode || !data.playerId || data.playerId === selfId) {
          return;
        }
        if (data.kind === 'HELLO' || data.kind === 'ACK') {
          this.sameDevicePeerIds.add(data.playerId);
          if (!this.userUnmutedOverrides.has(data.playerId)) {
            const changed = this.autoMutedPeers.get(data.playerId) !== 'same-device';
            this.autoMutedPeers.set(data.playerId, 'same-device');
            this.applyPeerGain(data.playerId);
            if (changed) this.emit();
          }
          if (data.kind === 'HELLO') {
            ch.postMessage({ kind: 'ACK', roomCode, playerId: selfId });
          }
        }
      };

      ch.postMessage({ kind: 'HELLO', roomCode, playerId: selfId });
    } catch {
      // BroadcastChannel may be unavailable in restricted contexts
    }
  }

  private stopSameDeviceChannel(): void {
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.close();
      } catch {
        // ignore
      }
      this.broadcastChannel = null;
    }
  }

  private startMonitorLoop(): void {
    this.stopMonitorLoop();
    // Lightweight 8 Hz speaking-decay & anti-howling circuit breaker (zero audio-thread cost)
    this.monitorTimer = setInterval(() => {
      if (!this.joined) return;
      const now = performance.now();
      let changed = false;

      if (this.audioCtx) {
        const nowSuspended = this.audioCtx.state !== 'running';
        if (this.audioSuspended !== nowSuspended) {
          this.audioSuspended = nowSuspended;
          changed = true;
        }
      }

      if (this.selfPlayerId && this.speakingIds[this.selfPlayerId]) {
        if (this.selfMuted || now - this.lastLocalVoiceAt > MIC_VAD_HOLD_MS) {
          this.speakingIds[this.selfPlayerId] = false;
          changed = true;
        }
      }

      const localSaturated = !this.selfMuted && this.lastLocalRms >= HOWLING_RMS_THRESHOLD;

      for (const [peerId, peer] of this.peers) {
        if (this.speakingIds[peerId] && now - peer.lastVoiceAt > REMOTE_SPEAKING_HOLD_MS) {
          this.speakingIds[peerId] = false;
          changed = true;
        }

        const remoteRecent = now - peer.lastPacketAt < 250;
        const remoteSaturated =
          remoteRecent &&
          !this.isPeerEffectivelyMuted(peerId) &&
          peer.lastRms >= HOWLING_RMS_THRESHOLD;

        if (localSaturated && remoteSaturated) {
          peer.howlingTicks += 1;
          if (
            peer.howlingTicks >= HOWLING_TRIP_TICKS &&
            !this.userUnmutedOverrides.has(peerId)
          ) {
            this.autoMutedPeers.set(peerId, 'howling');
            this.applyPeerGain(peerId);
            peer.howlingTicks = 0;
            changed = true;
          }
        } else {
          peer.howlingTicks = Math.max(0, peer.howlingTicks - 1);
        }
      }

      if (changed) {
        this.emit();
      }
    }, 125);
  }

  private stopMonitorLoop(): void {
    if (this.monitorTimer) {
      clearInterval(this.monitorTimer);
      this.monitorTimer = null;
    }
  }

  private stopMicrophoneCapture(): void {
    this.clearCaptureWatchdog();
    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
    }
    if (this.scriptNode) {
      try {
        this.scriptNode.onaudioprocess = null;
        this.scriptNode.disconnect();
      } catch {
        // ignore
      }
      this.scriptNode = null;
    }
    if (this.micSourceNode) {
      try {
        this.micSourceNode.disconnect();
      } catch {
        // ignore
      }
      this.micSourceNode = null;
    }
    if (this.keepAliveGain) {
      try {
        this.keepAliveGain.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveGain = null;
    }
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.localStream = null;
    }
  }

  private cleanupAllAudio(): void {
    this.stopMicrophoneCapture();

    for (const peer of this.peers.values()) {
      try {
        peer.gainNode.disconnect();
      } catch {
        // ignore
      }
    }
    this.peers.clear();

    if (this.outputAudioEl) {
      try {
        this.outputAudioEl.pause();
        this.outputAudioEl.srcObject = null;
        this.outputAudioEl.remove();
      } catch {
        // ignore
      }
      this.outputAudioEl = null;
    }
    this.outputDestNode = null;
    this.masterCompressor = null;

    if (this.audioCtx) {
      try {
        this.audioCtx.onstatechange = null;
        void this.audioCtx.close();
      } catch {
        // ignore
      }
      this.audioCtx = null;
    }
  }
}

export const voiceEngine = new ServerRelayedVoiceEngine();
