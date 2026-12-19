let audioCtx: AudioContext | null = null;
let mediaMasterGain: GainNode | null = null;
let sfxMuted = false;
let mediaAlertVolume = 0.8;
let mediaAlertMuted = false;
const activeMediaElements = new Set<HTMLAudioElement>();
const decodedBufferCache = new Map<string, AudioBuffer>();
let audioUnlockInstalled = false;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
    mediaMasterGain = audioCtx.createGain();
    mediaMasterGain.gain.value = sfxMuted || mediaAlertMuted ? 0 : mediaAlertVolume;
    mediaMasterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

if (typeof window !== 'undefined' && !audioUnlockInstalled) {
  audioUnlockInstalled = true;
  const unlock = () => {
    const ctx = ensureAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || sfxMuted) return null;
  return ensureAudioContext();
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function setCardSoundsMuted(muted: boolean): void {
  sfxMuted = muted;
}

export function isCardSoundsMuted(): boolean {
  return sfxMuted;
}

function syncActiveMediaVolumes(): void {
  const effective = sfxMuted || mediaAlertMuted ? 0 : mediaAlertVolume;
  if (mediaMasterGain) {
    mediaMasterGain.gain.value = effective;
  }
  for (const audio of activeMediaElements) {
    audio.volume = effective;
  }
}

export function setMediaAlertVolume(volume: number): void {
  mediaAlertVolume = Math.min(1, Math.max(0, volume));
  syncActiveMediaVolumes();
}

export function setMediaAlertMuted(muted: boolean): void {
  mediaAlertMuted = muted;
  syncActiveMediaVolumes();
}

/**
 * Riffle-shuffle sound: rapid sequence of crisp paper snaps + soft deck tap.
 */
export function playCardShuffle(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const riffleCount = 14;

  for (let i = 0; i < riffleCount; i++) {
    const t = Math.max(now, now + i * 0.028 + (Math.random() * 0.006 - 0.003));
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, 0.025);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200 + Math.random() * 1400, t);
    filter.Q.setValueAtTime(2.2, t);

    const gain = ctx.createGain();
    const peak = 0.14 + Math.random() * 0.08;
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.022);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.025);
  }

  // Soft deck square-up tap at the end
  const tapTime = now + riffleCount * 0.028 + 0.04;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(160, tapTime);
  osc.frequency.exponentialRampToValueAtTime(75, tapTime + 0.05);

  const tapGain = ctx.createGain();
  tapGain.gain.setValueAtTime(0.12, tapTime);
  tapGain.gain.exponentialRampToValueAtTime(0.001, tapTime + 0.055);

  osc.connect(tapGain).connect(ctx.destination);
  osc.start(tapTime);
  osc.stop(tapTime + 0.06);
}

/**
 * Staggered card-dealing flicks matching the hand deal animation.
 */
export function playCardDeal(cardCount = 8, startDelaySec = 0.25): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + startDelaySec;
  const count = Math.min(cardCount, 13);

  for (let i = 0; i < count; i++) {
    const t = now + i * 0.055;
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, 0.04);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1750 + (i % 3) * 280, t);
    filter.Q.setValueAtTime(1.6, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.11, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.036);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.04);
  }
}

/**
 * Playing a card onto the felt table: crisp card snap + soft felt thud.
 */
export function playCardPlay(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  // Crisp paper snap
  const snapSrc = ctx.createBufferSource();
  snapSrc.buffer = createNoiseBuffer(ctx, 0.035);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(1900, now);

  const snapGain = ctx.createGain();
  snapGain.gain.setValueAtTime(0.001, now);
  snapGain.gain.exponentialRampToValueAtTime(0.22, now + 0.004);
  snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

  snapSrc.connect(hp).connect(snapGain).connect(ctx.destination);
  snapSrc.start(now);
  snapSrc.stop(now + 0.035);

  // Soft felt table thud
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(145, now);
  osc.frequency.exponentialRampToValueAtTime(62, now + 0.065);

  const thudGain = ctx.createGain();
  thudGain.gain.setValueAtTime(0.16, now);
  thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

  osc.connect(thudGain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.075);
}

/**
 * Sweeping a won trick off the felt into a stack.
 */
export function playTrickSweep(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = createNoiseBuffer(ctx, 0.18);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(900, now);
  filter.frequency.exponentialRampToValueAtTime(1700, now + 0.16);
  filter.Q.setValueAtTime(1.4, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.12, now + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.18);
}

/**
 * Plays a media clip from /media/ respecting the local SFX mute toggle.
 */
export function playMediaClip(
  filename: string,
  volume?: number,
  onEnded?: () => void
): void {
  const effectiveVolume = volume ?? mediaAlertVolume;
  if (
    typeof window === 'undefined' ||
    sfxMuted ||
    mediaAlertMuted ||
    effectiveVolume <= 0
  ) {
    onEnded?.();
    return;
  }
  const playWithHtmlAudio = () => {
    try {
      const audio = new Audio(`/media/${encodeURIComponent(filename)}`);
      audio.volume = effectiveVolume;
      activeMediaElements.add(audio);
      const cleanup = () => {
        activeMediaElements.delete(audio);
      };
      audio.addEventListener('ended', cleanup, { once: true });
      audio.addEventListener('error', cleanup, { once: true });
      if (onEnded) {
        audio.addEventListener('ended', onEnded, { once: true });
        audio.addEventListener('error', onEnded, { once: true });
      }
      void audio.play().catch(() => {
        cleanup();
        onEnded?.();
      });
    } catch {
      onEnded?.();
    }
  };

  const ctx = getAudioContext();
  if (ctx && mediaMasterGain) {
    void (async () => {
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        let buffer = decodedBufferCache.get(filename);
        if (!buffer) {
          const res = await fetch(`/media/${encodeURIComponent(filename)}`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const arr = await res.arrayBuffer();
          buffer = await ctx.decodeAudioData(arr);
          decodedBufferCache.set(filename, buffer);
        }
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        if (volume !== undefined) {
          const perClipGain = ctx.createGain();
          perClipGain.gain.value =
            mediaAlertVolume > 0 ? Math.min(1, volume / mediaAlertVolume) : volume;
          src.connect(perClipGain).connect(mediaMasterGain!);
        } else {
          src.connect(mediaMasterGain!);
        }
        src.onended = () => {
          onEnded?.();
        };
        src.start(0);
      } catch {
        playWithHtmlAudio();
      }
    })();
    return;
  }

  playWithHtmlAudio();
}

/**
 * Plays VaseSmash.wav when trump is broken / first played in a hand.
 */
export function playVaseSmash(): void {
  playMediaClip('VaseSmash.wav');
}

/**
 * Small, gentle beep to notify the player that it's their turn.
 */
export function playTurnBeep(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(740, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.11, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.15);
}
