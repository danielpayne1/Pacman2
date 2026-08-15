(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const C = P2.C;
  const U = P2.utils;
  const M = P2.maze;
  const E = P2.entity;
  const AB = P2.abilities;

  const ST = { IN_HOUSE: 0, LEAVING: 1, NORMAL: 2, FRIGHTENED: 3, EYES: 4, RETURNING: 5 };
  const HOUSE_OPTS = { house: true, door: true };

  // def: entry from C.GHOSTS. slot: 0..2 (house slot) or -1 when the ghost
  // starts outside (the Stalker). rng: shared game PRNG. diff: difficulty
  // key (scales the ability's cooldowns/duration/parameters). extraId: a
  // second power on Hell difficulty (null otherwise).
  function makeGhost(def, slot, outside, maze, rng, diff, extraId) {
    diff = diff || 'medium';
    const g = {
      def: def,
      slot: slot,
      mover: E.makeMover(),
      state: ST.NORMAL,
      exitDelay: 0,
      frightened: 0,
      forcedIdx: 0,
      waypoints: [],
      ability: AB.newAbility(def.ability, rng, diff),
      ability2: (extraId ? AB.newAbility(extraId, rng, diff) : null),
      wobble: rng() * 6.28
    };
    if (outside) {
      g.mover.place(C.EXTERIOR_START.c, C.EXTERIOR_START.r, E.DIRS.left, C.GHOST_SPEED, maze, null);
    } else {
      const s = C.SLOTS[slot];
      g.mover.place(s.c, s.r, null, 0, null, null);
      g.state = ST.IN_HOUSE;
      g.exitDelay = C.EXIT_DELAYS[slot];
    }
    return g;
  }

  // A temporary decoy spawned by Twin's power: same look and chase
  // behaviour as its parent, no ability of its own, expires after a
  // few seconds. Eaten clones just vanish — they have no eyes to send
  // home.
  function makeClone(parent, maze, rng) {
    const t = parent.mover.tile();
    const g = {
      def: parent.def,
      slot: -1,
      mover: E.makeMover(),
      state: ST.NORMAL,
      exitDelay: 0,
      frightened: 0,
      forcedIdx: 0,
      waypoints: [],
      ability: { id: 'none', def: null, cooldown: Infinity, active: 0, data: null },
      ability2: null,
      wobble: rng() * 6.28,
      isClone: true,
      cloneLife: 6,
      dead: false
    };
    // Spawn heading the opposite way from the parent so the decoy
    // immediately takes a different path (chaseTarget's 'twin' case
    // also sends it to the opposite side of the player).
    const pd = (parent.mover.dir && (parent.mover.dir.x || parent.mover.dir.y))
      ? parent.mover.dir : E.DIRS.left;
    g.mover.place(t.x, t.y, { x: -pd.x, y: -pd.y }, C.GHOST_SPEED, maze, null);
    return g;
  }

  // Start a stopped outdoor ghost moving (used when the round begins and
  // after a Blink teleport lands on a blocked heading).
  function launch(g, maze) {
    const m = g.mover;
    if (!m.stopped) return;
    const t = m.tile();
    for (const d of [E.DIRS.left, E.DIRS.right, E.DIRS.up]) {
      const w = M.walkable(maze, t.x, t.y, d, {});
      if (w) {
        m.px = t.x; m.py = t.y; m.t = 0;
        m.dir = d; m.tx = w.x; m.ty = w.y; m.stopped = false;
        return;
      }
    }
  }

  function update(g, dt, game) {
    const m = g.mover;
    const maze = game.maze;
    const pp = game.player.pos();

    // Twin's decoys expire on their own.
    if (g.isClone) {
      g.cloneLife -= dt;
      if (g.cloneLife <= 0) { g.dead = true; return; }
    }

    if (g.state === ST.FRIGHTENED) g.frightened = Math.min(g.frightened, game.frightTime);
    AB.update(g, dt, game);

    // ---------------- ghost house / door ----------------
    if (g.state === ST.IN_HOUSE) {
      g.exitDelay -= dt;
      const near = U.dist2(pp.x, pp.y, maze.doorTop.c, maze.doorTop.r) <= 25;
      if (g.exitDelay <= 0 && !near) beginLeaving(g, maze);
      return;
    }
    if (g.state === ST.LEAVING) {
      stepForced(g, dt, game);
      if (m.stopped) {
        g.state = (game.frightTime > 0) ? ST.FRIGHTENED : ST.NORMAL;
        if (g.state === ST.FRIGHTENED) g.frightened = game.frightTime;
      }
      return;
    }
    if (g.state === ST.RETURNING) {
      stepForced(g, dt, game);
      if (m.stopped) {
        g.state = ST.IN_HOUSE;
        g.exitDelay = 3 + game.rng() * 4;
      }
      return;
    }

    // ---------------- roaming: NORMAL / FRIGHTENED / EYES ----------------
    if (g.state === ST.FRIGHTENED && g.frightened <= 0) g.state = ST.NORMAL;

    let speed;
    if (g.state === ST.EYES) speed = C.EYES_SPEED;
    else if (g.state === ST.FRIGHTENED) speed = C.FRIGHT_SPEED;
    else speed = game.ghostSpeed * AB.speedMul(g);
    m.speed = speed;

    const opts = AB.walkOpts(g);
    // A ghost standing on a wall tile (e.g. its Phantom power expired
    // mid-phase) must always be able to walk back out.
    const at = m.tile();
    const onWall = at.x >= 0 && at.x < maze.COLS && at.y >= 0 && at.y < maze.ROWS &&
        maze.grid[at.y][at.x] === M.WALL;
    // Only "stranded" when the wall permission is NOT the Phantom power
    // itself (an active phantom keeps phasing toward its target).
    const stranded = onWall && !opts.wall;
    if (stranded) opts.wall = true;

    const decide = function (ax, ay, curDir) {
      // Eyes reached the house entrance: head back down.
      if (g.state === ST.EYES && ax === maze.doorTop.c && ay === maze.doorTop.r) {
        beginReturning(g, game);
        return { dir: E.DIRS.down, tx: maze.door.c, ty: maze.door.r };
      }
      if (g.state === ST.FRIGHTENED) {
        const cands = [];
        for (const d of E.DIR_LIST) {
          if (curDir && d.x === -curDir.x && d.y === -curDir.y) continue;
          const w = M.walkable(maze, ax, ay, d, opts);
          if (w) cands.push({ d: d, w: w });
        }
        if (cands.length) {
          const p = cands[(game.rng() * cands.length) | 0];
          return { dir: p.d, tx: p.w.x, ty: p.w.y };
        }
        const w = M.walkable(maze, ax, ay, { x: -curDir.x, y: -curDir.y }, opts);
        return w ? { dir: { x: -curDir.x, y: -curDir.y }, tx: w.x, ty: w.y } : null;
      }
      let target;
      if (g.state === ST.EYES) target = maze.doorTop;
      else if (AB.anyActive(g, 'redline')) target = { c: pp.x, r: pp.y };
      else if (game.mode === 'scatter') target = g.def.corner;
      else target = chaseTarget(g, game);
      const step = P2.pathfind.firstStep(maze, ax, ay, target, curDir, opts, stranded);
      if (!step) return null;
      return { dir: step.dir, tx: step.x, ty: step.y };
    };

    if (m.stopped) {
      const t = m.tile();
      const cands = [];
      for (const d of E.DIR_LIST) {
        const w = M.walkable(maze, t.x, t.y, d, opts);
        if (w) cands.push({ d: d, w: w });
      }
      if (!cands.length) return;
      const p = cands[(game.rng() * cands.length) | 0];
      m.px = t.x; m.py = t.y; m.t = 0;
      m.dir = p.d; m.tx = p.w.x; m.ty = p.w.y; m.stopped = false;
    }

    m.update(dt, maze, decide, g, opts);
  }

  // Classic-style chase targets per personality.
  function chaseTarget(g, game) {
    const pp = game.player.pos();
    // Use the player's actual travel direction (not the transient input),
    // so "tiles ahead of the player" tracks where they are going.
    const pm = game.player.mover;
    const pd = (pm.dir && (pm.dir.x || pm.dir.y)) ? pm.dir : { x: 0, y: 0 };
    switch (g.def.id) {
      case 'charger': // 4 tiles ahead of the player
        return { c: pp.x + pd.x * 4, r: pp.y + pd.y * 4 };
      case 'stalker': // the player
        return { c: pp.x, r: pp.y };
      case 'blinker': { // 2 ahead of player, mirrored across the Stalker
        const ac = pp.x + pd.x * 2, ar = pp.y + pd.y * 2;
        // The Stalker is not always in the lineup: mirror across the
        // player instead (== 4 tiles ahead, Charger-like).
        const st = game.ghosts.find(function (o) { return o.def.id === 'stalker'; });
        const b = st ? st.mover.pos() : { x: pp.x, y: pp.y };
        return { c: ac * 2 - b.x, r: ar * 2 - b.y };
      }
      case 'wanderer': // corner when far, player when close
        if (U.dist2(pp.x, pp.y, g.def.corner.c, g.def.corner.r) > 64) return g.def.corner;
        return { c: pp.x, r: pp.y };
      case 'cloaker': // straight chaser (its power is the cloak)
        return { c: pp.x, r: pp.y };
      case 'sniper': // ambusher: 3 tiles behind the player
        return { c: pp.x - pd.x * 3, r: pp.y - pd.y * 3 };
      case 'twin': { // parent: 2 tiles ahead of the player
        if (g.isClone) {
          // The decoy heads the opposite way: behind the player when
          // they move, otherwise away from its own current heading.
          const axis = (pd.x || pd.y) ? pd
            : (g.mover.dir && (g.mover.dir.x || g.mover.dir.y) ? g.mover.dir : E.DIRS.left);
          return { c: pp.x - axis.x * 2, r: pp.y - axis.y * 2 };
        }
        return { c: pp.x + pd.x * 2, r: pp.y + pd.y * 2 };
      }
      case 'warden': // corner when far, player when close
        if (U.dist2(pp.x, pp.y, g.def.corner.c, g.def.corner.r) > 64) return g.def.corner;
        return { c: pp.x, r: pp.y };
    }
    return { c: pp.x, r: pp.y };
  }

  // ---------------- fixed paths in and out of the house ----------------

  function beginLeaving(g, maze) {
    const m = g.mover;
    const t = m.tile();
    g.state = ST.LEAVING;
    g.forcedIdx = 0;
    g.waypoints = [
      { x: 10, y: 7 },
      { x: maze.door.c, y: maze.door.r },
      { x: maze.doorTop.c, y: maze.doorTop.r }
    ];
    m.px = t.x; m.py = t.y; m.tx = t.x; m.ty = t.y; m.t = 0;
    m.stopped = true;
    P2.audio.sfx.door();
  }

  function beginReturning(g, game) {
    const maze = game.maze;
    let slot = g.slot;
    if (slot < 0 || !C.SLOTS[slot]) {
      // The Stalker starts outside the house: claim a free slot to return to.
      const used = {};
      for (const other of game.ghosts) {
        if (other !== g && other.state === ST.IN_HOUSE && other.slot >= 0) used[other.slot] = true;
      }
      for (let i = 0; i < C.SLOTS.length; i++) if (!used[i]) { slot = i; break; }
      if (slot < 0 || !C.SLOTS[slot]) slot = 0;
      g.slot = slot;
    }
    const s = C.SLOTS[slot];
    g.state = ST.RETURNING;
    g.forcedIdx = 0;
    g.waypoints = [
      { x: maze.door.c, y: maze.door.r },
      { x: 10, y: 7 },
      { x: s.c, y: s.r }
    ];
  }

  function stepForced(g, dt, game) {
    const m = g.mover;
    const maze = game.maze;
    m.speed = C.HOUSE_SPEED;

    if (m.stopped) {
      const t = m.tile();
      m.px = t.x; m.py = t.y; m.t = 0;
      const wp = nextWp(g, t);
      if (!wp) return; // path finished -> stays stopped, caller switches state
      const d = dirToward(t, wp);
      const w = M.walkable(maze, t.x, t.y, d, HOUSE_OPTS);
      if (!w) return;
      m.dir = d; m.tx = w.x; m.ty = w.y; m.stopped = false;
      return;
    }

    const decide = function (ax, ay) {
      const wp = nextWp(g, { x: ax, y: ay });
      if (!wp) return null;
      const d = dirToward({ x: ax, y: ay }, wp);
      const w = M.walkable(maze, ax, ay, d, HOUSE_OPTS);
      if (w) return { dir: d, tx: w.x, ty: w.y };
      for (const dd of E.DIR_LIST) {
        const ww = M.walkable(maze, ax, ay, dd, HOUSE_OPTS);
        if (ww) return { dir: dd, tx: ww.x, ty: ww.y };
      }
      return null;
    };
    m.update(dt, maze, decide, g, HOUSE_OPTS);
  }

  function nextWp(g, at) {
    while (g.forcedIdx < g.waypoints.length) {
      const wp = g.waypoints[g.forcedIdx];
      if (wp.x !== at.x || wp.y !== at.y) return wp;
      g.forcedIdx++;
    }
    return null;
  }

  function dirToward(a, b) {
    if (b.x !== a.x) return { x: b.x > a.x ? 1 : -1, y: 0 };
    return { x: 0, y: b.y > a.y ? 1 : -1 };
  }

  P2.ghost = { ST: ST, makeGhost: makeGhost, makeClone: makeClone, update: update, launch: launch };
})(typeof window !== 'undefined' ? window : globalThis);