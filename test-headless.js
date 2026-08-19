'use strict';
// Headless logic smoke test for Pacman 2. Run: node test-headless.js

const path = require('path');
const J = (f) => path.join(__dirname, 'js', f);

require(J('utils.js'));
require(J('config.js'));
require(J('maze.js'));
require(J('pathfind.js'));
require(J('fruit.js'));

const P2 = globalThis.P2;
const noop = function () {};
P2.audio = {
  sfx: {
    pellet: noop, power: noop, ghostEaten: noop, death: noop, extraLife: noop,
    levelClear: noop, blink: noop, smash: noop, field: noop, door: noop, waka: noop,
    blast: noop, cloak: noop, twin: noop, select: noop
  },
  startBgm: noop, stopBgm: noop, setBgmMode: noop,
  setMuted: noop, isMuted: function () { return false; }, unlock: noop
};

require(J('entity.js'));
require(J('abilities.js'));
require(J('ghost.js'));
require(J('player.js'));

const C = P2.C, U = P2.utils, M = P2.maze, ST = P2.ghost.ST;

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok - ' + msg);
  else { failures++; console.log('  FAIL - ' + msg); }
}

// ----------------------------------------------------------------------
// Fake game (mirrors the logic-only fields js/main.js uses)
// ----------------------------------------------------------------------
const SLOT_MAP = [0, -1, 1, 2];

// Random sample of 4 ghosts from the pool (same logic as js/main.js).
function pickLineup(rng) {
  const pool = C.GHOSTS.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
  }
  return pool.slice(0, 4);
}

function makeGame(seed) {
  const maze = M.generate(seed);
  const rng = U.mulberry32((seed ^ 0x9e3779b9) >>> 0);
  // Same lineup selection as js/main.js: a random four of the eight-ghost
  // pool, deterministic per seed.
  const lineup = pickLineup(U.mulberry32((seed ^ 0x51ed270b) >>> 0));
  const player = P2.player.makePlayer();
  P2.player.reset(player, maze);
  const ghosts = lineup.map(function (def, i) {
    return P2.ghost.makeGhost(def, SLOT_MAP[i], i === 1, maze, rng);
  });
  for (const g of ghosts) {
    if (g.state === ST.NORMAL && g.mover.stopped) P2.ghost.launch(g, maze);
  }
  return {
    maze: maze, player: player, ghosts: ghosts, rng: rng,
    mode: 'chase', modeTimer: 0,
    frightTime: 0, frightMax: 1,
    ghostSpeed: C.GHOST_SPEED,
    effects: [], particles: [], popups: [], projectiles: [],
    time: 0, stateTime: 0, score: 0
  };
}

function openTiles(maze) {
  const out = [];
  for (let r = 0; r < maze.ROWS; r++)
    for (let c = 0; c < maze.COLS; c++)
      if (maze.grid[r][c] === M.OPEN) out.push({ c: c, r: r });
  return out;
}

// Is (x, y) a legal entity position? (tile coords, centers on integers;
// x may be -1 or COLS on the tunnel row)
function validPos(maze, x, y, o) {
  o = o || {};
  if (!isFinite(x) || !isFinite(y)) return false;
  if (x < -1.01 || x > maze.COLS + 1.01) return false;
  if (y < -0.01 || y > maze.ROWS - 1 + 0.01) return false;
  const tx = Math.round(x), ty = Math.round(y);
  if (ty < 0 || ty >= maze.ROWS) return false;
  if (tx < 0 || tx >= maze.COLS) {
    return ty === maze.tunnelRow && (tx === -1 || tx === maze.COLS);
  }
  const g = maze.grid[ty][tx];
  if (g === M.OPEN) return true;
  if (o.wall && g === M.WALL) return true;
  if (o.house && (g === M.HOUSE || g === M.DOOR)) return true;
  return false;
}

// Greedy pellet bot (test only).
function botDir(game) {
  const maze = game.maze;
  const t = game.player.tile();
  const cur = game.player.mover.dir;
  let best = null, bd = Infinity;
  for (let r = 0; r < maze.ROWS; r++) {
    for (let c = 0; c < maze.COLS; c++) {
      if (!maze.pellet[r][c] && !maze.power[r][c]) continue;
      const d = U.wrapDist2(t.x, t.y, c, r, maze.COLS);
      if (d < bd) { bd = d; best = { c: c, r: r }; }
    }
  }
  const dirs = [cur, { x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 }];
  let cand = null, cd = Infinity;
  for (const d of dirs) {
    if (!d || (!d.x && !d.y)) continue;
    const w = M.walkable(maze, t.x, t.y, d, {});
    if (!w) continue;
    const dd = best ? U.wrapDist2(w.x, w.y, best.c, best.r, maze.COLS) : 0;
    if (dd < cd) { cd = dd; cand = d; }
  }
  return cand;
}

// Eating rules (same as js/main.js).
function doEat(game) {
  const maze = game.maze;
  const pt = game.player.tile();
  if (pt.x < 0 || pt.x >= maze.COLS || pt.y < 0 || pt.y >= maze.ROWS) return;
  if (maze.pellet[pt.y][pt.x]) {
    maze.pellet[pt.y][pt.x] = false;
    maze.pelletCount--;
    game.score += C.PELLET_PTS;
  }
  if (maze.power[pt.y][pt.x]) {
    maze.power[pt.y][pt.x] = false;
    game.score += C.POWER_PTS;
    const f = 6;
    game.frightTime = f; game.frightMax = f;
    game.projectiles = [];
    for (const g of game.ghosts) {
      if (g.state !== ST.NORMAL) continue;
      if (P2.abilities.hasAbility(g, 'bulwark')) continue; // Warden resists fright
      g.state = ST.FRIGHTENED; g.frightened = f;
    }
  }
}

console.log('== Pacman 2 headless logic test ==');

// ----------------------------------------------------------------------
// 0) Ghost pool: 8 unique ghosts with valid, named abilities
// ----------------------------------------------------------------------
console.log('-- ghost pool sanity --');
check(C.GHOSTS.length === 8, 'pool has 8 ghosts');
check(new Set(C.GHOSTS.map(function (g) { return g.id; })).size === 8, 'ghost ids are unique');
check(new Set(C.GHOSTS.map(function (g) { return g.color; })).size === 8, 'ghost colours are unique');
for (const g of C.GHOSTS) {
  check(!!P2.abilities.DEFS[g.ability], 'ability defined: ' + g.id + ' -> ' + g.ability);
  check(!!C.ABILITY_NAMES[g.ability], 'ability has a display name: ' + g.id);
}
const la = pickLineup(U.mulberry32((20260815 ^ 0x51ed270b) >>> 0));
const lb = pickLineup(U.mulberry32((20260815 ^ 0x51ed270b) >>> 0));
check(la.length === 4 && new Set(la.map(function (g) { return g.id; })).size === 4, 'lineup is 4 distinct ghosts');
check(JSON.stringify(la) === JSON.stringify(lb), 'lineup is deterministic per seed');

// ----------------------------------------------------------------------
// 0b) Skins: 3 selectable characters, consistent order + default
// ----------------------------------------------------------------------
console.log('-- skins sanity --');
check(C.SKINS.length === 3, '3 skins defined');
check(new Set(C.SKINS.map(function (s) { return s.id; })).size === 3, 'skin ids are unique');
check(C.SKINS.every(function (s) { return typeof s.name === 'string' && s.name.length > 0; }), 'every skin has a display name');
check(JSON.stringify(C.SKIN_ORDER) === JSON.stringify(C.SKINS.map(function (s) { return s.id; })), 'SKIN_ORDER matches the SKINS ids');
check(C.SKIN_ORDER.indexOf(C.DEFAULT_SKIN) !== -1, 'DEFAULT_SKIN is a valid skin');
check(C.SKIN_ORDER.indexOf('pacman') !== -1 && C.SKIN_ORDER.indexOf('msspacman') !== -1 && C.SKIN_ORDER.indexOf('pacmanjr') !== -1, 'the three expected skins are present');

// ----------------------------------------------------------------------
// 1) Long run: bot plays, ghosts roam, invariants checked every frame
// ----------------------------------------------------------------------
console.log('-- long run (240s simulated) --');
const game = makeGame(20260815);
const maze = game.maze;
const DT = 1 / 60;
const initialPellets = maze.pelletCount;
const openAll = openTiles(maze);

let tunnelSeen = false;
let lastNames = 0;
let abilityFired = 0;
let maxOutside = 0;
let posViolation = null;
let stuckFrames = game.ghosts.map(function () { return 0; });
let stuckViolation = false;

for (let frame = 0; frame < 60 * 240; frame++) {
  const t = frame * DT;

  // keep the house door clear so exits can happen
  if (frame % 720 === 700) {
    let pick = null;
    for (let i = 0; i < 60 && !pick; i++) {
      const c = openAll[(game.rng() * openAll.length) | 0];
      if (U.dist2(c.c, c.r, maze.doorTop.c, maze.doorTop.r) > 36) pick = c;
    }
    if (pick) game.player.mover.place(pick.c, pick.r, null, 0, null, null);
  }

  // mode cycle (simplified) + fright decay
  game.modeTimer += DT;
  game.mode = ((t % 30) < 15) ? 'scatter' : 'chase';
  if (game.frightTime > 0) game.frightTime = Math.max(0, game.frightTime - DT);

  // player
  P2.player.update(game.player, DT, game, botDir(game));

  // ghosts
  for (const g of game.ghosts) P2.ghost.update(g, DT, game);
  game.ghosts = game.ghosts.filter(function (g) { return !g.dead; });

  // effects bookkeeping
  for (const e of game.effects) e.t += DT;
  game.effects = game.effects.filter(function (e) { return e.t < e.dur; });
  let names = 0;
  for (const e of game.effects) if (e.type === 'name') names++;
  if (names > lastNames) abilityFired += names - lastNames;
  lastNames = names;

  // eating (same rules as main.js)
  doEat(game);

  // projectiles (move + expire; darts phase through walls; no death
  // modelling in the bot run)
  for (const p of game.projectiles) {
    p.t += DT;
    p.x += p.vx * DT; p.y += p.vy * DT;
    if (p.x < 0) p.x += maze.COLS; else if (p.x >= maze.COLS) p.x -= maze.COLS;
    if (p.t >= p.dur || p.y < 0 || p.y >= maze.ROWS) p.dead = true;
  }
  game.projectiles = game.projectiles.filter(function (p) { return !p.dead; });

  // collisions: eat frightened ghosts (no death modelling in the bot run)
  const pp = game.player.pos();
  for (const g of game.ghosts) {
    const gp = g.mover.pos();
    if (U.dist2(pp.x, pp.y, gp.x, gp.y) > 0.64) continue;
    if (g.state === ST.FRIGHTENED) {
      if (g.isClone) g.dead = true; // decoys vanish (no eyes)
      else { g.state = ST.EYES; g.frightened = 0; }
    }
  }

  // invariants
  if (!posViolation && !validPos(maze, pp.x, pp.y, {})) {
    posViolation = 'player at ' + pp.x.toFixed(2) + ',' + pp.y.toFixed(2) + ' t=' + t.toFixed(1);
  }
  if (stuckFrames.length !== game.ghosts.length) stuckFrames = game.ghosts.map(function () { return 0; });
  for (let i = 0; i < game.ghosts.length; i++) {
    const g = game.ghosts[i];
    const gp = g.mover.pos();
    const a = g.ability;
    if (!posViolation && !validPos(maze, gp.x, gp.y, {
      wall: a.id === 'phantom',
      house: true
    })) {
      posViolation = g.def.name + ' at ' + gp.x.toFixed(2) + ',' + gp.y.toFixed(2) + ' t=' + t.toFixed(1);
    }
    const roaming = g.state === ST.NORMAL || g.state === ST.FRIGHTENED || g.state === ST.EYES;
    if (roaming && g.mover.stopped) {
      stuckFrames[i]++;
      if (stuckFrames[i] > 180) stuckViolation = true;
    } else stuckFrames[i] = 0;
  }
  if (pp.x < -0.2 || pp.x > maze.COLS - 1 + 0.2) tunnelSeen = true;
  for (const g of game.ghosts) {
    const gp = g.mover.pos();
    if (gp.x < -0.2 || gp.x > maze.COLS - 1 + 0.2) tunnelSeen = true;
  }
  maxOutside = Math.max(maxOutside, game.ghosts.filter(function (g) { return g.state !== ST.IN_HOUSE; }).length);
}

check(!posViolation, 'all positions stayed on valid tiles' + (posViolation ? ' (' + posViolation + ')' : ''));
check(!stuckViolation, 'no roaming ghost stayed stuck for >3s');
check(maxOutside >= 3, 'ghosts left the house (max outside: ' + maxOutside + ')');
check(maze.pelletCount < initialPellets - 100, 'pellets were eaten (' + maze.pelletCount + ' left of ' + initialPellets + ')');
check(abilityFired >= 2, 'abilities triggered over the run (fired: ' + abilityFired + ')');
check(tunnelSeen, 'tunnel wrap was used by some entity');
check(game.score > 0, 'score accumulated (' + game.score + ')');

// ----------------------------------------------------------------------
// 2) Deterministic scenario: power pellet -> eat ghost -> eyes return home
// ----------------------------------------------------------------------
console.log('-- scenario: power pellet / eat ghost / eyes return --');
const g2 = makeGame(987654321);
const m2 = g2.maze;

// Let the house ghosts exit (player stays at the start, far from the door).
let posOk2 = true;
const roamCount2 = function () {
  return g2.ghosts.filter(function (g) {
    return g.state === ST.NORMAL && !g.isClone && g.ability.id !== 'bulwark';
  }).length;
};
for (let f = 0; f < 60 * 40; f++) {
  for (const g of g2.ghosts) P2.ghost.update(g, DT, g2);
  g2.ghosts = g2.ghosts.filter(function (g) { return !g.dead; });
  for (const e of g2.effects) e.t += DT;
  g2.effects = g2.effects.filter(function (e) { return e.t < e.dur; });
  for (const g of g2.ghosts) {
    if (!validPos(m2, g.mover.pos().x, g.mover.pos().y, { wall: g.ability.id === 'phantom', house: true })) posOk2 = false;
  }
}
// A few more frames if a ghost is mid-transit (LEAVING/RETURNING are brief).
let extra2 = 0;
while (roamCount2() < 2 && extra2 < 60 * 15) {
  for (const g of g2.ghosts) P2.ghost.update(g, DT, g2);
  g2.ghosts = g2.ghosts.filter(function (g) { return !g.dead; });
  for (const e of g2.effects) e.t += DT;
  g2.effects = g2.effects.filter(function (e) { return e.t < e.dur; });
  extra2++;
}
const outside2 = g2.ghosts.filter(function (g) { return g.state !== ST.IN_HOUSE; }).length;
const roamers2 = g2.ghosts.filter(function (g) {
  return g.state === ST.NORMAL && !g.isClone && g.ability.id !== 'bulwark';
});
check(posOk2, 'ghost positions valid during warm-up');
check(outside2 >= 3, 'three+ ghosts are roaming after warm-up (' + outside2 + ')');
check(roamers2.length >= 2, 'two+ non-immune ghosts are roaming (' + roamers2.length + ')');

// Teleport the player onto a power pellet and run one frame.
let pw = null;
for (let r = 0; r < m2.ROWS && !pw; r++)
  for (let c = 0; c < m2.COLS; c++)
    if (m2.power[r][c]) pw = { c: c, r: r };
g2.player.mover.place(pw.c, pw.r, null, 0, null, null);
P2.player.update(g2.player, DT, g2, null);
doEat(g2);
check(g2.frightTime > 0, 'power pellet eaten, fright time set (' + g2.frightTime.toFixed(2) + 's)');
const fright2 = g2.ghosts.filter(function (g) { return g.state === ST.FRIGHTENED; }).length;
check(fright2 >= roamers2.length, 'all roaming non-immune ghosts turned frightened (' + fright2 + ')');

// Drop a frightened (non-clone) ghost on top of the player -> it becomes EYES.
const target2 = g2.ghosts.find(function (g) { return g.state === ST.FRIGHTENED && !g.isClone; });
let becameEyes = false;
if (target2) {
  const pt2 = g2.player.tile();
  target2.mover.place(pt2.x, pt2.y, null, 0, null, null);
  for (let f = 0; f < 5 && !becameEyes; f++) {
    P2.player.update(g2.player, DT, g2, null);
    for (const g of g2.ghosts) P2.ghost.update(g, DT, g2);
    g2.ghosts = g2.ghosts.filter(function (g) { return !g.dead; });
    doEat(g2);
    const gp = target2.mover.pos();
    if (U.dist2(g2.player.pos().x, g2.player.pos().y, gp.x, gp.y) <= 0.64 && target2.state === ST.FRIGHTENED) {
      target2.state = ST.EYES;
      target2.frightened = 0;
    }
    becameEyes = target2.state === ST.EYES;
  }
}
check(becameEyes, 'frightened ghost was eaten and became EYES');

// Eyes must walk back into the house.
let backHome = false;
for (let f = 0; f < 60 * 60 && !backHome; f++) {
  for (const g of g2.ghosts) P2.ghost.update(g, DT, g2);
  g2.ghosts = g2.ghosts.filter(function (g) { return !g.dead; });
  for (const e of g2.effects) e.t += DT;
  g2.effects = g2.effects.filter(function (e) { return e.t < e.dur; });
  if (target2 && target2.state === ST.IN_HOUSE) backHome = true;
}
check(backHome, 'eyes returned to the ghost house');

// ----------------------------------------------------------------------
// 3) Deterministic tunnel wrap (both directions)
// ----------------------------------------------------------------------
console.log('-- scenario: tunnel wrap --');
const g3 = makeGame(555);
const m3 = g3.maze;
g3.player.mover.place(0, m3.tunnelRow, { x: -1, y: 0 }, C.PLAYER_SPEED, m3, null);
for (let f = 0; f < 60; f++) P2.player.update(g3.player, DT, g3, null);
check(g3.player.pos().x > 15, 'left tunnel wraps to the right side (x=' + g3.player.pos().x.toFixed(2) + ')');

g3.player.mover.place(m3.COLS - 1, m3.tunnelRow, { x: 1, y: 0 }, C.PLAYER_SPEED, m3, null);
for (let f = 0; f < 60; f++) P2.player.update(g3.player, DT, g3, null);
check(g3.player.pos().x < 5, 'right tunnel wraps to the left side (x=' + g3.player.pos().x.toFixed(2) + ')');

// ----------------------------------------------------------------------
// 4) New powers: blast dart, twin clone, bulwark immunity, cloak
// ----------------------------------------------------------------------
console.log('-- scenario: new powers --');
const maze4 = M.generate(777);
const rng4 = U.mulberry32(12345);
const player4 = P2.player.makePlayer();
P2.player.reset(player4, maze4);
const game4 = {
  maze: maze4, player: player4, ghosts: [], rng: rng4,
  mode: 'chase', modeTimer: 0,
  frightTime: 0, frightMax: 1,
  ghostSpeed: C.GHOST_SPEED,
  effects: [], particles: [], popups: [], projectiles: [],
  time: 0, stateTime: 0, score: 0
};
const mk = function (id) {
  const def = C.GHOSTS.find(function (d) { return d.id === id; });
  const g = P2.ghost.makeGhost(def, 0, true, maze4, rng4);
  P2.ghost.launch(g, maze4);
  game4.ghosts.push(g);
  return g;
};

// Blast: fires a dart aimed at the player at the configured speed.
// (Darts phase through walls, so no wall check in the sim above.)
const sniper = mk('sniper');
sniper.ability.cooldown = 0;
P2.abilities.update(sniper, DT, game4);
check(game4.projectiles.length === 1, 'blast fired a dart');
if (game4.projectiles.length === 1) {
  const dart = game4.projectiles[0];
  const sp = Math.sqrt(dart.vx * dart.vx + dart.vy * dart.vy);
  check(Math.abs(sp - 7) < 0.001, 'dart speed is the configured 7 tiles/s (' + sp.toFixed(2) + ')');
  const bp = sniper.mover.pos();
  const pp4 = player4.pos();
  const dl = Math.sqrt((pp4.x - bp.x) * (pp4.x - bp.x) + (pp4.y - bp.y) * (pp4.y - bp.y)) || 1;
  const dot = (dart.vx * (pp4.x - bp.x) + dart.vy * (pp4.y - bp.y)) / (sp * dl);
  check(dot > 0.999, 'dart is aimed at the player (dot=' + dot.toFixed(4) + ')');
}

// Twin: spawns one temporary clone that expires on its own.
const twin = mk('twin');
twin.ability.cooldown = 0;
P2.abilities.update(twin, DT, game4);
const clone = game4.ghosts.find(function (g) { return g.isClone; });
check(!!clone, 'twin spawned a clone');
if (clone) {
  check(clone.def.id === 'twin' && clone.ability.id === 'none', 'clone mirrors the parent and has no ability');
  const pd4 = twin.mover.dir, cd4 = clone.mover.dir;
  check(cd4.x === -pd4.x && cd4.y === -pd4.y,
    'clone spawns heading the opposite way from the parent (' +
    JSON.stringify(cd4) + ' vs ' + JSON.stringify(pd4) + ')');
  for (let f = 0; f < 60 * 7 && !clone.dead; f++) P2.ghost.update(clone, DT, game4);
  check(clone.dead, 'clone expired after its lifetime');
}

// Bulwark: never triggers (cooldown locked, no callout) and stays normal.
const warden = mk('warden');
warden.ability.cooldown = 0;
P2.abilities.update(warden, DT, game4);
check(warden.ability.cooldown === Infinity, 'bulwark never triggers (cooldown locked)');
check(!game4.effects.some(function (e) { return e.type === 'name' && e.text.indexOf('WARDEN') === 0; }),
  'bulwark pushes no ability callout');
check(warden.state === ST.NORMAL, 'warden is still normal (nothing triggered)');

// Cloak: activates a timed window that fades out as it nears the player.
const cloaker = mk('cloaker');
cloaker.ability.cooldown = 0;
P2.abilities.update(cloaker, DT, game4);
check(cloaker.ability.active > 0, 'cloak activated (active=' + cloaker.ability.active.toFixed(2) + 's)');
check(P2.abilities.cloakAlpha(2) === 0, 'cloak is fully invisible within the radius (dist 2)');
check(P2.abilities.cloakAlpha(C.CLOAK_FULL + 2) === 1, 'cloak is fully visible far away (dist ' + (C.CLOAK_FULL + 2) + ')');
const midD = (C.CLOAK_RADIUS + C.CLOAK_FULL) / 2;
check(Math.abs(P2.abilities.cloakAlpha(midD) - 0.5) < 0.001,
  'cloak fades linearly in between (alpha=' + P2.abilities.cloakAlpha(midD).toFixed(2) + ')');

// ----------------------------------------------------------------------
// 5) Difficulty scaling + Hell second powers
// ----------------------------------------------------------------------
console.log('-- difficulty scaling --');
const AB = P2.abilities;
const D = AB.DEFS;

// scaleDef returns a NEW object and never mutates the base table.
const hardRed = AB.scaleDef(D.redline, 'hard');
check(hardRed !== D.redline, 'scaleDef returns a new object');
check(D.redline.speedMul === 1.55, 'base table is not mutated by scaleDef');
check(hardRed.speedMul === 1.75, 'hard redline speedMul overridden to 1.75');
check(Math.abs(hardRed.min - 7.2) < 1e-9, 'hard redline min cooldown scaled (12*0.6=' + hardRed.min + ')');
check(Math.abs(hardRed.max - 12) < 1e-9, 'hard redline max cooldown scaled (20*0.6=' + hardRed.max + ')');
check(Math.abs(hardRed.duration - 2.86) < 1e-9, 'hard redline duration scaled (2.2*1.3=' + hardRed.duration + ')');

const easyRed = AB.scaleDef(D.redline, 'easy');
check(easyRed.speedMul === 1.35, 'easy redline speedMul overridden to 1.35');
check(Math.abs(easyRed.min - 19.2) < 1e-9, 'easy redline min cooldown scaled (12*1.6=' + easyRed.min + ')');
check(Math.abs(easyRed.duration - 1.65) < 1e-9, 'easy redline duration scaled (2.2*0.75=' + easyRed.duration + ')');

const medRed = AB.scaleDef(D.redline, 'medium');
check(medRed.speedMul === 1.55, 'medium redline keeps base speedMul 1.55');
check(medRed.min === 12 && medRed.max === 20, 'medium redline keeps base cooldowns');

// blink: radius via blinkRadius (no slow key)
const hardBlink = AB.scaleDef(D.blink, 'hard');
check(hardBlink.radius === 6, 'hard blink radius overridden to 6');
const easyBlink = AB.scaleDef(D.blink, 'easy');
check(easyBlink.radius === 4, 'easy blink radius overridden to 4');

// slowfield: radius via slowRadius, slow via slowRate
const hardSlow = AB.scaleDef(D.slowfield, 'hard');
check(hardSlow.radius === 3.5 && hardSlow.slow === 0.5, 'hard slowfield radius 3.5 / rate 0.5');
const easySlow = AB.scaleDef(D.slowfield, 'easy');
check(easySlow.radius === 2.5 && easySlow.slow === 0.7, 'easy slowfield radius 2.5 / rate 0.7');

// blast: speed via blastSpeed, lifetime via blastLife
const hardBlast = AB.scaleDef(D.blast, 'hard');
check(hardBlast.speed === 8 && hardBlast.lifetime === 1.7, 'hard blast speed 8 / life 1.7');
const easyBlast = AB.scaleDef(D.blast, 'easy');
check(easyBlast.speed === 5.5 && easyBlast.lifetime === 1.1, 'easy blast speed 5.5 / life 1.1');

// bulwark: Infinity cooldowns stay Infinity
const hardBulw = AB.scaleDef(D.bulwark, 'hard');
check(hardBulw.min === Infinity && hardBulw.max === Infinity, 'bulwark keeps Infinity cooldowns');

// newAbility applies the difficulty to the created ability
const rngD = U.mulberry32(42);
const easyAb = AB.newAbility('redline', rngD, 'easy');
check(easyAb.def.speedMul === 1.35, 'newAbility(easy) carries the scaled def');
const medAb = AB.newAbility('redline', rngD, 'medium');
check(medAb.def.speedMul === 1.55, 'newAbility(medium) carries the base def');

console.log('-- hell second powers --');
// pickExtra never returns the ghost's own ability and is a valid ability.
const rngE = U.mulberry32(7);
let extraOk = true;
for (let i = 0; i < 50; i++) {
  const own = C.GHOSTS[i % 8].ability;
  const ex = AB.pickExtra(own, rngE);
  if (ex === own || !D[ex]) { extraOk = false; break; }
}
check(extraOk, 'pickExtra returns a valid ability that is not the ghost\'s own');

// makeGhost on hell gives a second (scaled) power; on medium it is null.
const mazeH = M.generate(31337);
const rngH = U.mulberry32(99);
const hDef = C.GHOSTS[0]; // charger (redline)
const hGhost = P2.ghost.makeGhost(hDef, 0, true, mazeH, rngH, 'hell', 'phantom');
check(!!hGhost.ability2, 'hell ghost carries a second power');
check(hGhost.ability2.id === 'phantom', 'second power is the requested one (phantom)');
check(hGhost.ability2.id !== hGhost.ability.id, 'second power differs from the primary');
check(hGhost.ability2.def.min !== undefined, 'second power carries a scaled def');
const mGhost = P2.ghost.makeGhost(hDef, 0, true, mazeH, rngH, 'medium', null);
check(mGhost.ability2 === null, 'medium ghost has no second power');

// A second redline grants the speed boost; hasAbility/anyActive see it.
const gR = P2.ghost.makeGhost(C.GHOSTS[1], 0, true, mazeH, rngH, 'hell', 'redline'); // stalker + redline
check(AB.hasAbility(gR, 'redline'), 'hasAbility finds redline on the second slot');
check(!AB.anyActive(gR, 'redline'), 'anyActive is false before the second redline fires');
gR.ability2.active = 1.0;
check(AB.anyActive(gR, 'redline'), 'anyActive is true while the second redline is active');
check(AB.speedMul(gR) === AB.scaleDef(D.redline, 'hell').speedMul,
  'second redline grants the scaled speed boost');

// A second bulwark grants fright immunity (as seen by main.js's check).
const gB = P2.ghost.makeGhost(C.GHOSTS[2], 0, true, mazeH, rngH, 'hell', 'bulwark'); // blinker + bulwark
check(AB.hasAbility(gB, 'bulwark'), 'hasAbility finds bulwark on the second slot');

// ----------------------------------------------------------------------
// 6) Fruit: level progression, spawn thresholds, expiry, collection
// ----------------------------------------------------------------------
console.log('-- fruit --');
const FR = P2.fruit;

// Level -> fruit type (two levels each, capping at Key).
check(FR.fruitForLevel(1).id === 'cherry', 'level 1 fruit is Cherry');
check(FR.fruitForLevel(2).id === 'cherry', 'level 2 fruit is Cherry');
check(FR.fruitForLevel(3).id === 'strawberry', 'level 3 fruit is Strawberry');
check(FR.fruitForLevel(7).id === 'apple', 'level 7 fruit is Apple');
check(FR.fruitForLevel(13).id === 'bell', 'level 13 fruit is Bell');
check(FR.fruitForLevel(15).id === 'key', 'level 15 fruit is Key');
check(FR.fruitForLevel(99).id === 'key', 'level 99 caps at Key');

// Spawn tile is always a walkable OPEN tile (anchor or nearest-open fallback).
const mazeF = M.generate(4242);
for (let i = 0; i < 20; i++) {
  const mz = M.generate(1000 + i);
  const t = FR.fruitTile(mz);
  const ok = t && t.x >= 0 && t.x < mz.COLS && t.y >= 0 && t.y < mz.ROWS &&
             mz.grid[t.y][t.x] === M.OPEN;
  if (!ok) { check(false, 'fruit tile is an open tile (seed ' + (1000 + i) + ')'); break; }
  if (i === 19) check(true, 'fruit tile is an open tile across 20 random mazes');
}

// onDotEaten spawns at the classic 70th and 170th dot, and only twice.
function fruitGame(seed, level) {
  const mz = M.generate(seed);
  return { maze: mz, level: level, fruit: null, fruitIdx: 0, pelletsTotal: mz.pelletCount };
}
const gF = fruitGame(777, 1);
FR.onDotEaten(gF); // 0 eaten
check(gF.fruit === null, 'no fruit before the 70th dot');
gF.pelletsTotal = gF.maze.pelletCount + 69; // 69 eaten
FR.onDotEaten(gF);
check(gF.fruit === null, 'no fruit at 69 dots');
gF.pelletsTotal = gF.maze.pelletCount + 70; // 70 eaten
FR.onDotEaten(gF);
check(!!gF.fruit && gF.fruit.def.id === 'cherry', 'first fruit spawns at the 70th dot');
check(gF.fruitIdx === 1, 'fruitIdx advances to 1 after first spawn');
// second threshold
gF.pelletsTotal = gF.maze.pelletCount + 170;
FR.onDotEaten(gF);
check(gF.fruitIdx === 2, 'second fruit spawns at the 170th dot');
// no third fruit
gF.pelletsTotal = gF.maze.pelletCount + 999;
FR.onDotEaten(gF);
check(gF.fruitIdx === 2, 'no third fruit beyond the two thresholds');

// Expiry: the fruit vanishes after FRUIT_DURATION seconds.
const gE = fruitGame(777, 1);
FR.spawnFruit(gE, 0);
check(!!gE.fruit, 'spawnFruit places a fruit');
FR.updateFruit(gE, C.FRUIT_DURATION - 0.01);
check(!!gE.fruit, 'fruit still present just before expiry');
FR.updateFruit(gE, 0.02);
check(gE.fruit === null, 'fruit expires after its duration');

// Collection: only when the player is on the fruit tile.
const gC = fruitGame(777, 1);
FR.spawnFruit(gC, 0);
const ft = FR.fruitTile(gC.maze);
check(FR.collectFruit(gC, ft.x + 1, ft.y) === null, 'no collect when off the fruit tile');
check(!!gC.fruit, 'fruit remains after a miss');
const got = FR.collectFruit(gC, ft.x, ft.y);
check(got && got.id === 'cherry', 'collect returns the fruit def on the tile');
check(gC.fruit === null, 'fruit is cleared after collection');

console.log('');
if (failures) {
  console.log(failures + ' check(s) FAILED');
  process.exit(1);
} else {
  console.log('All checks passed.');
}
