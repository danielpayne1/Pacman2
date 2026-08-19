(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const E = P2.entity;

  // Tight controls: the desired direction is valid while a direction key is
  // held, or for a short window after a press (the input buffer). A blocked
  // tap can therefore pre-turn at the next junction, but a stale tap can
  // never fire as a surprise turn seconds later.
  const BUFFER_TIME = 0.5;
  const SWIPE_THRESHOLD = 24; // px; a touch that moves less than this is a tap

  let desired = null;   // {x, y} of the most recent direction press
  let pressedAt = 0;    // performance.now()/1000 of that press
  let touchStart = null;// {x, y, target} of the active touch
  let touchConsumed = false; // true once this gesture fired a swipe direction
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

  // Resolve a touch gesture into a tap or a movement direction. A touch that
  // moves less than SWIPE_THRESHOLD is a tap; otherwise the dominant axis
  // decides the direction (reusing the shared DIRS vectors).
  function resolveSwipe(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    if (Math.hypot(dx, dy) < SWIPE_THRESHOLD) return { type: 'tap' };
    if (Math.abs(dx) > Math.abs(dy)) {
      return { type: 'dir', dir: dx > 0 ? E.DIRS.right : E.DIRS.left };
    }
    return { type: 'dir', dir: dy > 0 ? E.DIRS.down : E.DIRS.up };
  }

  function init() {
    window.addEventListener('keydown', function (e) {
      if (KEYS[e.key]) {
        e.preventDefault();
        P2.audio.unlock();
        held[e.key] = true;
        desired = { x: E.DIRS[KEYS[e.key]].x, y: E.DIRS[KEYS[e.key]].y };
        pressedAt = performance.now() / 1000;
        // Left/right double as "cycle difficulty" and up/down as "cycle
        // skin" on the title screen (the handlers in js/main.js ignore
        // these off-title).
        const dn = KEYS[e.key];
        if ((dn === 'left' || dn === 'right') && cbs.select) {
          cbs.select(dn === 'right' ? 1 : -1);
        }
        if ((dn === 'up' || dn === 'down') && cbs.skin) {
          cbs.skin(dn === 'down' ? 1 : -1);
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

    // ---- touch: tap to select/play, swipe to move ----
    // A swipe fires the moment the finger crosses SWIPE_THRESHOLD (during
    // touchmove), so it feels immediate — no need to finish the gesture or
    // lift your finger. A touch that never crosses the threshold is a tap,
    // resolved on release.
    const stage = document.getElementById('stage');
    if (stage) {
      stage.addEventListener('touchstart', function (e) {
        P2.audio.unlock();
        const t = e.changedTouches[0];
        if (t) {
          touchStart = { x: t.clientX, y: t.clientY, target: e.target };
          touchConsumed = false;
        }
      }, { passive: true });
      stage.addEventListener('touchmove', function (e) {
        if (!touchStart || touchConsumed) return;
        const t = e.changedTouches[0];
        if (!t) return;
        const res = resolveSwipe(touchStart.x, touchStart.y, t.clientX, t.clientY);
        if (res.type === 'tap') return; // not far enough yet
        desired = res.dir;
        pressedAt = performance.now() / 1000;
        touchConsumed = true; // one direction per gesture
      }, { passive: true });
      stage.addEventListener('touchend', function (e) {
        if (!touchStart) return;
        const start = touchStart;
        touchStart = null;
        if (touchConsumed) return; // already handled as a swipe
        // Let the title's difficulty/character buttons and the collapsible
        // "Ghost Powers" <details> handle their own taps (the <summary>
        // toggles natively); a tap inside them must not also start the game.
        if (start.target && start.target.closest &&
            (start.target.closest('button') || start.target.closest('details'))) return;
        if (cbs.tap) cbs.tap();
      }, { passive: true });
    }
  }

  P2.input = {
    init: init,
    resolveSwipe: resolveSwipe,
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
    // Programmatic direction input (the on-screen D-Pad). Reuses the same
    // desired/buffer machinery as a keypress: pressDirection sets the heading
    // and marks a synthetic "held" key so the direction stays valid while the
    // pad is held; releaseDirection drops it (leaving the 0.5s buffer window).
    pressDirection: function (name) {
      const d = E.DIRS[name];
      if (!d) return;
      desired = { x: d.x, y: d.y };
      pressedAt = performance.now() / 1000;
      held['__dpad_' + name] = true;
    },
    releaseDirection: function (name) {
      held['__dpad_' + name] = false;
    },
    on: function (ev, fn) { cbs[ev] = fn; }
  };
})(typeof window !== 'undefined' ? window : globalThis);