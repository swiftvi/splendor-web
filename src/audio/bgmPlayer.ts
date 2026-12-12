function isMobileVoiceSessionPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)
  );
}

/**
 * Dedicated looping BGM controller with smooth fade-in/fade-out
 * and automatic browser autoplay-policy unlock on first user gesture.
 */
class BgmPlayer {
  private audio: HTMLAudioElement | null = null;
  private enabled = true;
  private playing = false;
  private bgmVolume = 0.55;
  private voiceDucking = false;
  private pausedForVoice = false;
  private fadeFrame: number | null = null;
  private unlockBound = false;
  private listeners = new Set<(playing: boolean) => void>();

  private getEffectiveVolume(): number {
    if (!this.enabled) return 0;
    const clamped = Math.max(0, Math.min(1, this.bgmVolume));
    const duckFactor = this.voiceDucking ? 0.35 : 1.0;
    // Gentle acoustic taper capped at 0.48 so BGM stays lush without overwhelming tabletop SFX or voice AEC
    return Math.pow(clamped, 1.2) * 0.48 * duckFactor;
  }

  private ensureAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (!this.audio) {
      const audio = new Audio('/audio/bgm.m4a');
      audio.loop = true;
      audio.preload = 'metadata';
      audio.volume = 0;
      audio.addEventListener('play', () => {
        this.playing = true;
        this.emit();
      });
      audio.addEventListener('pause', () => {
        this.playing = false;
        this.emit();
      });
      this.audio = audio;
    }
    return this.audio;
  }

  /** Attach one-time gesture unlock so BGM fades in naturally on first tabletop interaction */
  armAutoplayUnlock(): void {
    if (typeof window === 'undefined' || this.unlockBound) return;
    this.unlockBound = true;

    const unlock = () => {
      if (this.enabled && !this.playing) {
        void this.play();
      }
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };

    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  subscribe(listener: (playing: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.playing);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const l of this.listeners) l(this.playing);
  }

  private cancelFade(): void {
    if (this.fadeFrame !== null) {
      cancelAnimationFrame(this.fadeFrame);
      this.fadeFrame = null;
    }
  }

  private fadeTo(target: number, durationMs: number, onDone?: () => void): void {
    const audio = this.audio;
    if (!audio) return;
    this.cancelFade();
    const startVol = audio.volume;
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      audio.volume = Math.max(0, Math.min(1, startVol + (target - startVol) * t));
      if (t < 1) {
        this.fadeFrame = requestAnimationFrame(step);
      } else {
        this.fadeFrame = null;
        onDone?.();
      }
    };
    this.fadeFrame = requestAnimationFrame(step);
  }

  async play(): Promise<void> {
    this.enabled = true;
    const audio = this.ensureAudio();
    if (!audio) return;
    try {
      await audio.play();
      this.fadeTo(this.getEffectiveVolume(), 900);
    } catch {
      // Blocked until user interacts; gesture unlock listener will start it
    }
  }

  pause(): void {
    this.enabled = false;
    const audio = this.audio;
    if (!audio) return;
    this.fadeTo(0, 350, () => {
      audio.pause();
    });
  }

  setEnabled(enabled: boolean): void {
    if (enabled) {
      void this.play();
    } else {
      this.pause();
    }
  }

  private syncLiveVolume(): void {
    if (!this.audio) return;
    this.cancelFade();
    this.audio.volume = this.getEffectiveVolume();
  }

  setVolume(volume: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, volume));
    this.syncLiveVolume();
  }

  /**
   * Smoothly attenuates BGM while voice chat is active so mic AEC has clean headroom.
   * On iOS / mobile browsers where HTMLAudioElement.volume is hardware-locked (and media
   * playback can conflict with PlayAndRecord voice routing), cleanly pauses BGM during voice
   * and resumes automatically on leaving voice.
   */
  setVoiceDucking(active: boolean): void {
    if (this.voiceDucking === active) return;
    this.voiceDucking = active;

    if (isMobileVoiceSessionPlatform()) {
      if (active) {
        if (this.audio && this.playing && this.enabled) {
          this.pausedForVoice = true;
          this.cancelFade();
          this.audio.pause();
        }
      } else if (this.pausedForVoice) {
        this.pausedForVoice = false;
        if (this.enabled) {
          void this.play();
        }
      }
      return;
    }

    if (this.audio && this.playing && this.enabled) {
      this.fadeTo(this.getEffectiveVolume(), 260);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }
}

export const bgmPlayer = new BgmPlayer();
