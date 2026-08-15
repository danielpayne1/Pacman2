(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const C = P2.C;
  const M = P2.maze;
  const E = P2.entity;
  const AB = P2.abilities;

  function makePlayer() {
    const p = { mover: E.makeMover(), face: Math.PI, dir: { x: 0, y: 0 } };
    p.pos = function () { return p.mover.pos(); };
    p.tile = function () { return p.mover.tile(); };
    return p;
  }

  function reset(p, maze) {
    const s = maze.playerStart;
    p.mover.place(s.c, s.r, null, 0, null, null);
    p.face = Math.PI;
    p.dir = { x: 0, y: 0 };
  }

  // dir: held or buffered input direction (or null).
  function update(p, dt, game, dir) {
    const m = p.mover;
    const maze = game.maze;
    p.dir = dir || { x: 0, y: 0 };

    if (m.stopped) {
      if (dir) {
        const t = m.tile();
        const w = M.walkable(maze, t.x, t.y, dir, {});
        if (w) {
          m.px = t.x; m.py = t.y; m.t = 0;
          m.dir = dir; m.tx = w.x; m.ty = w.y; m.stopped = false;
        }
      }
    } else if (dir && dir.x === -m.dir.x && dir.y === -m.dir.y) {
      // instant 180-degree turn, even mid-corridor
      const ox = m.px, oy = m.py;
      m.px = m.tx; m.py = m.ty;
      m.tx = ox; m.ty = oy;
      m.dir = dir;
      m.t = 1 - m.t;
    }

    const pos = m.pos();
    m.speed = C.PLAYER_SPEED * AB.slowAt(game, pos.x, pos.y);

    const decide = function (ax, ay, curDir) {
      // Prefer the (held or buffered) input, then keep going straight.
      // No auto-reverse: if the corridor ends, the player stops and must
      // press the reverse key -- no surprise bounces off walls.
      const order = [p.dir, curDir];
      for (const d of order) {
        if (!d || (!d.x && !d.y)) continue;
        const w = M.walkable(maze, ax, ay, d, {});
        if (w) return { dir: d, tx: w.x, ty: w.y };
      }
      return null;
    };
    m.update(dt, maze, decide, p, {});
  }

  P2.player = { makePlayer: makePlayer, reset: reset, update: update };
})(typeof window !== 'undefined' ? window : globalThis);