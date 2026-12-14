import { getMutePreference, setMutePreference } from './storage';

type AudioContextConstructor = typeof AudioContext;

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let mutedState: boolean = getMutePreference();
let activeVoices = 0;
const MAX_VOICES = 8;
const lastPlayedMap: Record<string, number> = {};

function getOrCreateContext(): { ctx: AudioContext; bus: GainNode } | null {
  if (mutedState || typeof window === 'undefined') return null;
  try {
    if (!audioCtx) {
      const win = window as Window & {
        webkitAudioContext?: AudioContextConstructor;
      };
      const Ctor = window.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
      const compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-18, audioCtx.currentTime);
      compressor.knee.setValueAtTime(16, audioCtx.currentTime);
      compressor.ratio.setValueAtTime(6, audioCtx.currentTime);
      compressor.attack.setValueAtTime(0.004, audioCtx.currentTime);
      compressor.release.setValueAtTime(0.12, audioCtx.currentTime);

      masterGain = audioCtx.createGain();
      masterGain.gain.setValueAtTime(0.65, audioCtx.currentTime);

      compressor.connect(masterGain);
      masterGain.connect(audioCtx.destination);
      (audioCtx as unknown as { __bus?: AudioNode }).__bus = compressor;
    }

    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }

    const bus =
      ((audioCtx as unknown as { __bus?: GainNode }).__bus) ?? masterGain;
    if (!bus) return null;
    return { ctx: audioCtx, bus };
  } catch {
    return null;
  }
}

function canTrigger(tag: string, cooldownMs = 45): boolean {
  if (mutedState || activeVoices >= MAX_VOICES) return false;
  const now = performance.now();
  const prev = lastPlayedMap[tag] ?? 0;
  if (now - prev < cooldownMs) return false;
  lastPlayedMap[tag] = now;
  return true;
}

function playTone(
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  type: OscillatorType,
  gainPeak: number,
  delaySec = 0
): void {
  const bundle = getOrCreateContext();
  if (!bundle) return;
  const { ctx, bus } = bundle;
  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freqStart), start);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, freqEnd),
        start + durationSec
      );
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainPeak, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

    osc.connect(gain);
    gain.connect(bus);

    activeVoices += 1;
    osc.onended = () => {
      activeVoices = Math.max(0, activeVoices - 1);
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  } catch {
    // Never break gameplay on audio failures
  }
}

export function initAudioOnGesture(): void {
  if (mutedState) return;
  getOrCreateContext();
}

export function isAudioMuted(): boolean {
  return mutedState;
}

export function setAudioMuted(muted: boolean): void {
  mutedState = muted;
  setMutePreference(muted);
  if (masterGain && audioCtx) {
    try {
      masterGain.gain.setValueAtTime(muted ? 0 : 0.65, audioCtx.currentTime);
    } catch {
      // Ignore
    }
  }
}

export function toggleAudioMuted(): boolean {
  setAudioMuted(!mutedState);
  return mutedState;
}

export function playTap(): void {
  if (!canTrigger('tap', 35)) return;
  playTone(540, 420, 0.055, 'triangle', 0.14);
}

export function playMove(): void {
  if (!canTrigger('move', 70)) return;
  playTone(230, 145, 0.075, 'sine', 0.18, 0);
  playTone(280, 175, 0.07, 'sine', 0.14, 0.075);
}

export function playAttack(): void {
  if (!canTrigger('attack', 70)) return;
  playTone(210, 88, 0.13, 'sawtooth', 0.2, 0);
  playTone(460, 290, 0.08, 'triangle', 0.12, 0.02);
}

export function playBonk(): void {
  if (!canTrigger('bonk', 70)) return;
  playTone(170, 74, 0.14, 'triangle', 0.28, 0);
  playTone(620, 460, 0.16, 'sine', 0.16, 0.04);
}

export function playChime(): void {
  if (!canTrigger('chime', 80)) return;
  playTone(523.25, 523.25, 0.16, 'sine', 0.16, 0);
  playTone(659.25, 659.25, 0.22, 'sine', 0.16, 0.07);
}

export function playSpell(): void {
  if (!canTrigger('spell', 80)) return;
  playTone(660, 988, 0.18, 'sine', 0.15, 0);
  playTone(880, 1318, 0.22, 'triangle', 0.11, 0.06);
}

export function playLevelUp(): void {
  if (!canTrigger('levelup', 120)) return;
  playTone(440, 440, 0.14, 'triangle', 0.16, 0);
  playTone(554.37, 554.37, 0.14, 'triangle', 0.16, 0.09);
  playTone(659.25, 659.25, 0.18, 'triangle', 0.18, 0.18);
  playTone(880, 880, 0.28, 'sine', 0.18, 0.27);
}

export function playVictory(): void {
  if (!canTrigger('victory', 200)) return;
  playTone(523.25, 523.25, 0.18, 'triangle', 0.18, 0);
  playTone(659.25, 659.25, 0.18, 'triangle', 0.18, 0.11);
  playTone(783.99, 783.99, 0.2, 'triangle', 0.18, 0.22);
  playTone(1046.5, 1046.5, 0.36, 'sine', 0.2, 0.34);
}

export function playDefeat(): void {
  if (!canTrigger('defeat', 200)) return;
  playTone(392, 349.23, 0.22, 'triangle', 0.16, 0);
  playTone(329.63, 293.66, 0.24, 'triangle', 0.16, 0.16);
  playTone(261.63, 196, 0.38, 'sine', 0.18, 0.34);
}
