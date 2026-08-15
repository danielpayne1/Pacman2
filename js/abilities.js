(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const U = P2.utils;
  const M = P2.maze;

  // Base ability table (the MEDIUM values; cooldowns in seconds,
  // randomised within min..max after each use). Each difficulty scales
  // these — see C.DIFFICULTIES and scaleDef below.
  const DEFS = {
    redline:   { min: 12, max: 20, duration: 2.2, speedMul: 1.55 },
    phantom:   { min: 16, max: 26, duration: 3.0 },
    blink:     { min: 12, max: 20, duration: 0.3, radius: 5 },
    slowfield: { min: 16, max: 26, duration: 4.0, radius: 3, slow: 0.6 },
    cloak:     { min: 9,  max: 15, duration: 3.2 },
    blast:     { min: 10, max: 16, duration: 0.1, speed: 7, lifetime: 1.4 },
    twin:      { min: 12, max: 18, duration: 0.1 },
    bulwark:   { min: Infinity, max: Infinity, duration: 0 }
  };

  // Scale a base ability definition for a difficulty. Returns a NEW object
  // so each ghost's ability carries its own (difficulty-adjusted) numbers:
  // cdMul scales the min/max cooldowns, durMul the duration, and p overrides
  // individual parameters (applied only when the base ability has that key).
  function scaleDef(base, diff) {
    const d = (P2.C.DIFFICULTIES && P2.C.DIFFICULTIES[diff]) || { cdMul: 1, durMul: 1, p: {} };
    const p = d.p || {};
    const out = {};
    for (const k in base) out[k] = base[k];
    if (isFinite(base.min)) out.min = base.min * d.cdMul;
    if (isFinite(base.max)) out.max = base.max * d.cdMul;
    if (isFinite(base.duration)) out.duration = base.duration * d.durMul;
    if (base.speedMul !== undefined && p.speedMul !== undefined) out.speedMul = p.speedMul;
    if (base.radius !== undefined) {
      // blink has a radius but no slow; slowfield has both.
      if (base.slow !== undefined) {
        if (p.slowRadius !== undefined) out.radius = p.slowRadius;
        if (p.slowRate !== undefined) out.slow = p.slowRate;
      } else if (p.blinkRadius !== undefined) out.radius = p.blinkRadius;
    }
    if (base.speed !== undefined && p.blastSpeed !== undefined) out.speed = p.blastSpeed;
    if (base.lifetime !== undefined && p.blastLife !== undefined) out.lifetime = p.blastLife;
    return out;
  }

  function newAbility(id, rng, diff) {
    const d = (P2.C.DIFFICULTIES && P2.C.DIFFICULTIES[diff]) || { cdMul: 1, durMul: 1 };
    return {
      id: id,
      def: scaleDef(DEFS[id], diff),
      cooldown: (4 + rng() * 10) * (d.cdMul || 1),
      active: 0,
      data: null
    };
  }

  // All of a ghost's abilities: the primary one, plus the second power it
  // carries on Hell difficulty (Twin's clones have only the 'none' primary).
  function abilitiesOf(g) {
    const out = [];
    if (g.ability) out.push(g.ability);
    if (g.ability2) out.push(g.ability2);
    return out;
  }

  function hasAbility(g, id) {
    for (const a of abilitiesOf(g)) if (a.id === id) return true;
    return false;
  }

  function anyActive(g, id) {
    for (const a of abilitiesOf(g)) if (a.id === id && a.active > 0) return true;
    return false;
  }

  // Hell: pick a random second power that is not the ghost's own.
  function pickExtra(ownId, rng) {
    const ids = Object.keys(DEFS).filter(function (id) { return id !== ownId; });
    return ids[(rng() * ids.length) | 0];
  }

  // Advance a ghost's ability timers; may trigger.
  function update(g, dt, game) {
    updateOne(g, g.ability, dt, game);
    if (g.ability2) updateOne(g, g.ability2, dt, game);
  }

  function updateOne(g, a, dt, game) {
    if (!a) return;
    if (a.active > 0) {
      a.active -= dt;
      if (a.active <= 0) { a.active = 0; a.data = null; }
      return;
    }
    if (a.cooldown > 0) { a.cooldown -= dt; return; }
    const NORMAL = P2.ghost ? P2.ghost.ST.NORMAL : 2;
    if (g.state !== NORMAL) return;
    trigger(g, a, game);
  }

  function trigger(g, a, game) {
    // Passive / no-op abilities never fire: Bulwark resists fright
    // (handled in js/main.js), and 'none' is used by Twin's clones.
    if (a.id === 'bulwark' || a.id === 'none') { a.cooldown = Infinity; return; }
    const d = a.def;
    const maze = game.maze;
    const pp = game.player.pos();
    const gp = g.mover.pos();

    switch (a.id) {
      case 'redline':
        a.active = d.duration;
        P2.audio.sfx.blink();
        break;
      case 'phantom':
        a.active = d.duration;
        P2.audio.sfx.smash();
        break;
      case 'blink': {
        let spot = null;
        for (let i = 0; i < 60 && !spot; i++) {
          const c = Math.round(pp.x + (game.rng() * 2 - 1) * d.radius);
          const r = Math.round(pp.y + (game.rng() * 2 - 1) * d.radius);
          if (c < 0 || c >= maze.COLS || r < 0 || r >= maze.ROWS) continue;
          if (maze.grid[r][c] !== M.OPEN) continue;
          const dd = U.dist2(c, r, pp.x, pp.y);
          if (dd < 4 || dd > d.radius * d.radius) continue;
          spot = { c: c, r: r };
        }
        if (!spot) { a.cooldown = 2; return; } // unlucky; retry soon
        g.mover.place(spot.c, spot.r, g.mover.dir, g.mover.speed, maze, walkOpts(g));
        a.active = d.duration;
        a.data = { x: spot.c, y: spot.r };
        game.effects.push({ type: 'blink', x: spot.c, y: spot.r, t: 0, dur: 0.35 });
        P2.audio.sfx.blink();
        break;
      }
      case 'slowfield':
        a.active = d.duration;
        a.data = { x: pp.x, y: pp.y, radius: d.radius, slow: d.slow };
        game.effects.push({ type: 'slowfield', x: pp.x, y: pp.y, radius: d.radius, t: 0, dur: d.duration });
        P2.audio.sfx.field();
        break;
      case 'cloak':
        a.active = d.duration;
        P2.audio.sfx.cloak();
        break;
      case 'blast': {
        const dx = pp.x - gp.x, dy = pp.y - gp.y;
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        game.projectiles.push({
          x: gp.x, y: gp.y,
          vx: (dx / len) * d.speed, vy: (dy / len) * d.speed,
          t: 0, dur: d.lifetime,
          color: g.def.color
        });
        P2.audio.sfx.blast();
        break;
      }
      case 'twin': {
        // One clone at a time; retry soon if one is already out.
        const has = game.ghosts.some(function (o) { return o.isClone && o.def.id === g.def.id; });
        if (has) { a.cooldown = 2; return; }
        game.ghosts.push(P2.ghost.makeClone(g, maze, game.rng));
        P2.audio.sfx.twin();
        break;
      }
    }
    a.cooldown = d.min + (d.max - d.min) * game.rng();
    game.effects.push({
      type: 'name', text: g.def.name + ' ' + a.id.toUpperCase(),
      color: g.def.color, x: gp.x, y: gp.y, t: 0, dur: 1.3
    });
  }

  function speedMul(g) {
    for (const a of abilitiesOf(g)) {
      if (a.id === 'redline' && a.active > 0) return a.def.speedMul;
    }
    return 1;
  }

  // Cloak visibility: 0 (fully invisible) within CLOAK_RADIUS tiles of the
  // player, 1 (fully visible) at or beyond CLOAK_FULL, linear between.
  function cloakAlpha(dist) {
    const C = P2.C;
    return Math.max(0, Math.min(1, (dist - C.CLOAK_RADIUS) / (C.CLOAK_FULL - C.CLOAK_RADIUS)));
  }

  function walkOpts(g) {
    for (const a of abilitiesOf(g)) {
      if (a.id === 'phantom' && a.active > 0) return { wall: true };
    }
    return {};
  }

  // Slow factor at a point (1 = normal, <1 = inside a slow field).
  function slowAt(game, x, y) {
    let f = 1;
    for (const g of game.ghosts) {
      for (const a of abilitiesOf(g)) {
        if (a.id !== 'slowfield' || a.active <= 0 || !a.data) continue;
        if (U.dist2(x, y, a.data.x, a.data.y) <= a.data.radius * a.data.radius) {
          f = Math.min(f, a.data.slow);
        }
      }
    }
    return f;
  }

  P2.abilities = {
    DEFS: DEFS, newAbility: newAbility, update: update,
    speedMul: speedMul, walkOpts: walkOpts, slowAt: slowAt, cloakAlpha: cloakAlpha,
    scaleDef: scaleDef, abilitiesOf: abilitiesOf, hasAbility: hasAbility,
    anyActive: anyActive, pickExtra: pickExtra
  };
})(typeof window !== 'undefined' ? window : globalThis);