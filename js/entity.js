(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const U = P2.utils;
  const M = P2.maze;

  const DIRS = {
    up: { x: 0, y: -1 }, down: { x: 0, y: 1 },
    left: { x: -1, y: 0 }, right: { x: 1, y: 0 }
  };
  const DIR_LIST = [DIRS.up, DIRS.down, DIRS.left, DIRS.right];

  // Segment-based grid mover. Position interpolates from (px,py) to
  // (tx,ty) as t goes 0 -> 1. At t = 1 the entity is exactly on a tile
  // center; decide(ax, ay, curDir, self, opts) must return
  // {dir, tx, ty} for the next segment or null to stop.
  function makeMover() {
    const m = {
      px: 0, py: 0, tx: 0, ty: 0, t: 0,
      dir: { x: 0, y: 0 }, speed: 0, stopped: true,
      pos: function () {
        return { x: m.px + (m.tx - m.px) * m.t, y: m.py + (m.ty - m.py) * m.t };
      },
      tile: function () {
        const p = m.pos();
        return { x: Math.round(p.x), y: Math.round(p.y) };
      },
      place: function (x, y, dir, speed, maze, o) {
        m.px = x; m.py = y; m.tx = x; m.ty = y; m.t = 0;
        m.speed = speed || 0;
        if (dir && (dir.x || dir.y)) {
          m.dir = { x: dir.x, y: dir.y };
          const w = M.walkable(maze, x, y, dir, o);
          if (w) {
            m.stopped = false;
            m.tx = w.x; m.ty = w.y;
            if (w.wrap) { m.px = w.x - dir.x; m.py = w.y - dir.y; }
          } else m.stopped = true;
        } else {
          m.dir = { x: 0, y: 0 };
          m.stopped = true;
        }
      },
      update: function (dt, maze, decide, self, o) {
        if (m.stopped || m.speed <= 0) return;
        m.t += m.speed * dt;
        let guard = 0;
        while (m.t >= 1 && guard++ < 12) {
          const ax = m.tx, ay = m.ty;
          const c = decide(ax, ay, m.dir, self, o);
          if (!c) {
            m.stopped = true;
            m.px = ax; m.py = ay; m.tx = ax; m.ty = ay; m.t = 0;
            m.dir = { x: 0, y: 0 };
            return;
          }
          m.dir = c.dir; m.tx = c.tx; m.ty = c.ty;
          m.px = c.tx - c.dir.x; m.py = c.ty - c.dir.y;
          m.t -= 1;
        }
      }
    };
    return m;
  }

  // Choose the walkable direction (never reversing unless nothing else
  // exists) whose next tile is closest to target {c, r}.
  function pickDirection(maze, ax, ay, curDir, target, o) {
    let best = null, bd = Infinity;
    for (let pass = 0; pass < 2 && !best; pass++) {
      for (const d of DIR_LIST) {
        const rev = !!curDir && d.x === -curDir.x && d.y === -curDir.y;
        if (pass === 0 ? rev : !rev) continue;
        const w = M.walkable(maze, ax, ay, d, o);
        if (!w) continue;
        const dist = U.wrapDist2(w.x, w.y, target.c, target.r, maze.COLS);
        if (dist < bd) { bd = dist; best = { dir: d, tx: w.x, ty: w.y }; }
      }
    }
    return best;
  }

  P2.entity = { DIRS: DIRS, DIR_LIST: DIR_LIST, makeMover: makeMover, pickDirection: pickDirection };
})(typeof window !== 'undefined' ? window : globalThis);