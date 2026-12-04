import type { Prefs } from './prefs';

/** Wooden knock sounds made with Web Audio (no sound files), and a short vibration on captures. */
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

export function unlockAudio(p: Prefs): void {
  if (!p.sound) return;
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.08), ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    }
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

function knock(at: number, freq: number, gain: number): void {
  if (!ctx || !noise) return;
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 4;
  const body = ctx.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(freq / 4, t);
  body.frequency.exponentialRampToValueAtTime(freq / 8, t + 0.08);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  const bg = ctx.createGain();
  bg.gain.setValueAtTime(gain * 0.6, t);
  bg.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  src.connect(bp).connect(g).connect(ctx.destination);
  body.connect(bg).connect(ctx.destination);
  src.start(t);
  body.start(t);
  body.stop(t + 0.12);
}

/** Sound and vibration for one step that captured `captured` stones (0 for a quiet step). */
export function feedback(p: Prefs, captured: number): void {
  if (p.sound && ctx && ctx.state === 'running') {
    knock(0, 1400, 0.5);
    for (let i = 0; i < Math.min(captured, 4); i++) knock(0.07 + i * 0.06, 900 - i * 80, 0.35);
  }
  if (p.haptics && captured > 0 && 'vibrate' in navigator) {
    try {
      navigator.vibrate(captured > 2 ? [18, 40, 18] : 18);
    } catch {
      /* not allowed */
    }
  }
}
