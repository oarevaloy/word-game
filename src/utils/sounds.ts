let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor) {
      audioCtx = new Ctor();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, duration: number, startOffset: number, volume = 0.08, type: OscillatorType = 'triangle') {
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function playWinChime(muted: boolean) {
  if (muted) return;
  playTone(523.25, 0.14, 0, 0.09, 'triangle'); // C5
  playTone(659.25, 0.14, 0.09, 0.09, 'triangle'); // E5
  playTone(783.99, 0.28, 0.18, 0.11, 'triangle'); // G5
  playTone(1046.5, 0.35, 0.28, 0.09, 'sine'); // C6
}

export function playNewCardSound(muted: boolean) {
  if (muted) return;
  playTone(392.0, 0.09, 0, 0.06, 'sine');
  playTone(523.25, 0.13, 0.07, 0.06, 'sine');
}

export function playHintSound(muted: boolean) {
  if (muted) return;
  playTone(440, 0.12, 0, 0.06, 'sine');
  playTone(554.37, 0.16, 0.09, 0.06, 'sine');
}

export function playVictoryFanfare(muted: boolean) {
  if (muted) return;
  const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
  const offsets = [0, 0.11, 0.22, 0.33, 0.48, 0.6];
  notes.forEach((n, idx) => {
    playTone(n, idx === notes.length - 1 ? 0.55 : 0.18, offsets[idx], 0.09, 'triangle');
  });
}
