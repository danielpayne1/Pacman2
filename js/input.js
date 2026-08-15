(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const E = P2.entity;

  // Tight controls: the desired direction is valid while a direction key is
  // held, or for a short window after a press (the input buffer). A blocked
  // tap can therefore pre-turn at the next junction, but a stale tap can
  // never fire as a surprise turn seconds later.
  const BUFFER_TIME = 0.5;

  let desired = null;   // {x, y} of the most recent direction press
  let pressedAt = 0;    // performance.now()/1000 of that press
  const held = {};      // e.key -> true while that key is down
  const cbs = {};

  const KEYS = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    w: 'up', s: 'down', a: 'left', d: 'right',
    W: 'up', S: 'down', A: 'left', D: 'right'
  };

  function anyHeld() {
    for (const k in held) if (held[k]) return true;
    return false;
  }

  function init() {
    window.addEventListener('keydown', function (e) {
      if (KEYS[e.key]) {
        e.preventDefault();
        P2.audio.unlock();
        held[e.key] = true;
        desired = { x: E.DIRS[KEYS[e.key]].x, y: E.DIRS[KEYS[e.key]].y };
        pressedAt = performance.now() / 1000;
        // Left/right double as "cycle difficulty" on the title screen
        // (the handler in js/main.js ignores this off-title).
        const dn = KEYS[e.key];
        if ((dn === 'left' || dn === 'right') && cbs.select) {
          cbs.select(dn === 'right' ? 1 : -1);
        }
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        P2.audio.unlock();
        if (cbs.start) cbs.start();
        return;
      }
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (cbs.pause) cbs.pause();
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        if (cbs.mute) cbs.mute();
      }
    });
    window.addEventListener('keyup', function (e) {
      if (!KEYS[e.key]) return;
      held[e.key] = false;
    });
    // If the window loses focus mid-press, drop everything so a stale
    // "held" key can't steer the player after resuming.
    window.addEventListener('blur', function () {
      for (const k in held) held[k] = false;
      desired = null;
    });
    // Unlock audio on the first pointer gesture (browsers require a gesture).
    window.addEventListener('pointerdown', function () { P2.audio.unlock(); });
  }

  P2.input = {
    init: init,
    desired: function () {
      if (!desired) return null;
      if (anyHeld()) return desired;
      if (performance.now() / 1000 - pressedAt < BUFFER_TIME) return desired;
      return null;
    },
    clear: function () {
      desired = null;
      for (const k in held) held[k] = false;
    },
    on: function (ev, fn) { cbs[ev] = fn; }
  };
})(typeof window !== 'undefined' ? window : globalThis);