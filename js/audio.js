(function (global) {
  'use strict';

  const P2 = (global.P2 = global.P2 || {});

  let ctx = null;
  let master = null;
  let musicGain = null;
  let sfxGain = null;
  let muted = false;

  // ---- sequencer state ----
  const STEP_TIME = 60 / 200 / 2; // 8th notes at 200 BPM
  const LOOKAHEAD = 0.12;         // seconds of scheduling ahead
  let bgmOn = false;
  let bgmMode = 'normal';
  let step = 0;
  let nextStepTime = 0;
  let timerId = null;

  // Original chiptune loops (A-minor, driving) — not the classic melody.
  const NORMAL = {
    lead: [440, 0, 523, 440, 0, 523, 659, 0, 587, 0, 523, 440, 0, 494, 523, 0],
    bass: [110, 110, 0, 110, 0, 131, 131, 0, 165, 165, 0, 147, 0, 131, 0, 0],
    hat:  [1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1]
  };
  const FRIGHT = {
    lead: [659, 698, 659, 698, 659, 698, 784, 698, 659, 698, 659, 698, 880, 784, 698, 659],
    bass: [82.4, 87.3, 82.4, 87.3, 82.4, 87.3, 92.5, 87.3, 82.4, 87.3, 82.4, 87.3, 82.4, 87.3, 82.4, 82.4],
    hat:  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
  };

  // ------------------------------------------------------------------
  // Context / helpers
  // ------------------------------------------------------------------

  function ensureCtx() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.30;
    musicGain.connect(master);
    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.5;
    sfxGain.connect(master);
    return ctx;
  }

  function now() { return ctx ? ctx.currentTime : 0; }

  function tone(o) {
    if (!ctx || muted) return;
    o = o || {};
    const t = o.time !== undefined ? o.time : now();
    const dur = o.dur || 0.1;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(Math.max(1, o.freq || 440), t);
    if (o.end) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.end), t + dur);
    g.gain.setValueAtTime(o.gain !== undefined ? o.gain : 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(o.dest || sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  function noise(o) {
    if (!ctx || muted) return;
    o = o || {};
    const t = o.time !== undefined ? o.time : now();
    const dur = o.dur || 0.1;
    const len = Math.max(1, (ctx.sampleRate * dur) | 0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = o.from || 1000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.gain !== undefined ? o.gain : 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(o.dest || sfxGain);
    src.start(t);
  }

  // ------------------------------------------------------------------
  // Sound effects
  // ------------------------------------------------------------------

  const sfx = {
    pellet: function () {
      tone({ type: 'triangle', freq: 500, end: 880, dur: 0.06, gain: 0.15 });
    },
    power: function () {
      const t = now();
      tone({ type: 'sawtooth', freq: 200, end: 1000, dur: 0.4, gain: 0.22, time: t });
      tone({ type: 'sawtooth', freq: 1000, end: 300, dur: 0.4, gain: 0.18, time: t + 0.4 });
    },
    ghostEaten: function (chain) {
      const t = now();
      const base = [600, 750, 900, 1150][Math.min(3, chain || 0)];
      for (let i = 0; i < 4; i++) {
        tone({ type: 'square', freq: base * (1 + i * 0.26), time: t + i * 0.05, dur: 0.08, gain: 0.16 });
      }
    },
    death: function () {
      const t = now();
      for (let i = 0; i < 6; i++) {
        tone({ type: 'sawtooth', freq: 660 - i * 85, time: t + i * 0.09, dur: 0.13, gain: 0.16 });
      }
      noise({ time: t + 0.62, dur: 0.4, gain: 0.25, from: 400 });
    },
    extraLife: function () {
      const t = now();
      [523, 659, 784, 1047].forEach(function (f, i) {
        tone({ type: 'square', freq: f, time: t + i * 0.08, dur: 0.12, gain: 0.18 });
      });
    },
    levelClear: function () {
      const t = now();
      [392, 523, 659, 784, 1047, 1319].forEach(function (f, i) {
        tone({ type: 'square', freq: f, time: t + i * 0.07, dur: 0.1, gain: 0.15 });
      });
    },
    blink: function () {
      tone({ type: 'sine', freq: 1400, dur: 0.05, gain: 0.12 });
    },
    smash: function () {
      noise({ dur: 0.14, gain: 0.3, from: 300 });
      tone({ type: 'square', freq: 90, end: 45, dur: 0.16, gain: 0.2 });
    },
    field: function () {
      tone({ type: 'sine', freq: 170, end: 80, dur: 0.5, gain: 0.2 });
    },
    blast: function () {
      noise({ dur: 0.18, gain: 0.28, from: 900 });
      tone({ type: 'sawtooth', freq: 700, end: 200, dur: 0.18, gain: 0.16 });
    },
    cloak: function () {
      tone({ type: 'sine', freq: 900, end: 300, dur: 0.4, gain: 0.12 });
    },
    twin: function () {
      const t = now();
      tone({ type: 'square', freq: 520, time: t, dur: 0.07, gain: 0.14 });
      tone({ type: 'square', freq: 660, time: t + 0.08, dur: 0.07, gain: 0.14 });
    },
    door: function () {
      tone({ type: 'triangle', freq: 280, end: 520, dur: 0.14, gain: 0.1 });
    },
    select: function () {
      tone({ type: 'square', freq: 660, end: 880, dur: 0.07, gain: 0.14 });
    },
    fruit: function () {
      const t = now();
      tone({ type: 'square', freq: 880, time: t, dur: 0.08, gain: 0.16 });
      tone({ type: 'square', freq: 1175, time: t + 0.09, dur: 0.12, gain: 0.16 });
    },
    waka: function (on) {
      tone({ type: 'square', freq: on ? 320 : 480, dur: 0.05, gain: 0.05 });
    }
  };

  // ------------------------------------------------------------------
  // Background music (lookahead scheduler)
  // ------------------------------------------------------------------

  function scheduleStep(i, t) {
    const seq = (bgmMode === 'fright') ? FRIGHT : NORMAL;
    if (seq.lead[i]) tone({ type: 'square', freq: seq.lead[i], time: t, dur: STEP_TIME * 0.9, gain: 0.13, dest: musicGain });
    if (seq.bass[i]) tone({ type: 'triangle', freq: seq.bass[i], time: t, dur: STEP_TIME * 0.95, gain: 0.3, dest: musicGain });
    if (seq.hat[i]) noise({ time: t, dur: 0.03, gain: 0.05, from: 6500, dest: musicGain });
  }

  function tick() {
    if (!ctx || !bgmOn) return;
    while (nextStepTime < now() + LOOKAHEAD) {
      scheduleStep(step, nextStepTime);
      step = (step + 1) % 16;
      nextStepTime += STEP_TIME;
    }
  }

  function startBgm(mode) {
    if (!ensureCtx()) return;
    if (!bgmOn) {
      bgmOn = true;
      step = 0;
      nextStepTime = now() + 0.08;
      timerId = global.setInterval(tick, 40);
    }
    if (mode) bgmMode = mode;
  }

  function stopBgm() {
    bgmOn = false;
    if (timerId) { global.clearInterval(timerId); timerId = null; }
  }

  function setBgmMode(mode) {
    if (bgmOn && bgmMode !== mode) {
      bgmMode = mode;
      step = 0; // restart the pattern for a clean transition
    }
  }

  function setMuted(m) {
    muted = !!m;
    if (master) master.gain.value = muted ? 0 : 0.5;
  }

  function isMuted() { return muted; }

  // Call from a user gesture (button/keydown) so the context is allowed to start.
  function unlock() { ensureCtx(); }

  P2.audio = {
    sfx: sfx,
    startBgm: startBgm,
    stopBgm: stopBgm,
    setBgmMode: setBgmMode,
    setMuted: setMuted,
    isMuted: isMuted,
    unlock: unlock
  };
})(typeof window !== 'undefined' ? window : globalThis);