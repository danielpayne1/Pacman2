'use strict';
// Debug harness: reproduces the three failing checks and dumps state.
const path = require('path');
const J = (f) => path.join(__dirname, 'js', f);

require(J('utils.js'));
require(J('config.js'));
require(J('maze.js'));

const P2 = globalThis.P2;
const noop = function () {};
P2.audio = {
  sfx: { pellet: noop, power: noop, ghostEaten: noop, death: noop, extraLife: noop,
    levelClear: noop, blink: noop, smash: noop, field: noop, door: noop, waka: noop },
  startBgm: noop, stopBgm: noop, setBgmMode: noop,
  setMuted: noop, isMuted: function () { return false; }, unlock: noop
};

require(J('entity.js'));
require(J('abilities.js'));
require(J('ghost.js'));
require(J('player.js'));

const C = P2.C, U = P2.utils, M = P2.maze, ST = P2.ghost.ST;
const SLOT_MAP = [0, -1, 1, 2];

function makeGame(seed) {
  const maze = M.generate(seed);
  const rng = U.mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const player = P2.player.makePlayer();
  P2.player.reset(player, maze);
  const ghosts = C.GHOSTS.map(function (def, i) {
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
    effects: [], particles: [], popups: [],
    time: 0, stateTime: 0, score: 0
  };
}

function dumpG(g, maze) {
  const m = g.mover, a = g.ability, p = m.pos();
  console.log('   name=' + g.def.name + ' state=' + g.state + ' slot=' + g.slot +
    ' pos=(' + p.x.toFixed(3) + ',' + p.y.toFixed(3) + ')' +
    ' seg=(' + m.px + ',' + m.py + ')->(' + m.tx + ',' + m.ty + ') t=' + m.t.toFixed(3) +
    ' dir=(' + m.dir.x + ',' + m.dir.y + ') stopped=' + m.stopped + ' speed=' + m.speed.toFixed(2) +
    ' abil=' + a.id + ' active=' + a.active.toFixed(2) + ' cd=' + a.cooldown.toFixed(2) +
    ' forcedIdx=' + g.forcedIdx + ' wps=' + JSON.stringify(g.waypoints));
  const tx = Math.round(p.x), ty = Math.round(p.y);
  if (tx >= 0 && tx < maze.COLS && ty >= 0 && ty < maze.ROWS) {
    let s = '   grid[' + ty + '][' + tx + ']=' + maze.grid[ty][tx];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const c2 = tx + dx, r2 = ty + dy;
      if (c2 >= 0 && c2 < maze.COLS && r2 >= 0 && r2 < maze.ROWS) s += ' ' + maze.grid[r2][c2];
      else s += ' .';
    }
    console.log(s);
  }
}

function openTiles(maze) {
  const out = [];
  for (let r = 0; r < maze.ROWS; r++)
    for (let c = 0; c < maze.COLS; c++)
      if (maze.grid[r][c] === M.OPEN) out.push({ c: c, r: r });
  return out;
}

function validPos(maze, x, y, o) {
  o = o || {};
  if (!isFinite(x) || !isFinite(y)) return false;
  if (x < -1.01 || x > maze.COLS + 1.01) return false;
  if (y < -0.01 || y > maze.ROWS - 1 + 0.01) return false;
  const tx = Math.round(x), ty = Math.round(y);
  if (ty < 0 || ty >= maze.ROWS) return false;
  if (tx < 0 || tx >= maze.COLS) return ty === maze.tunnelRow && (tx === -1 || tx === maze.COLS);
  const g = maze.grid[ty][tx];
  if (g === M.OPEN) return true;
  if (o.wall && g === M.WALL) return true;
  if (o.house && (g === M.HOUSE || g === M.DOOR)) return true;
  return false;
}

function botDir(game) {
  const maze = game.maze;
  const t = game.player.tile();
  const cur = game.player.mover.dir;
  let best = null, bd = Infinity;
  for (let r = 0; r < maze.ROWS; r++)
    for (let c = 0; c < maze.COLS; c++) {
      if (!maze.pellet[r][c] && !maze.power[r][c]) continue;
      const d = U.wrapDist2(t.x, t.y, c, r, maze.COLS);
      if (d < bd) { bd = d; best = { c: c, r: r }; }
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

function doEat(game) {
  const maze = game.maze;
  const pt = game.player.tile();
  if (pt.x < 0 || pt.x >= maze.COLS || pt.y < 0 || pt.y >= maze.ROWS) return;
  if (maze.pellet[pt.y][pt.x]) { maze.pellet[pt.y][pt.x] = false; maze.pelletCount--; game.score += C.PELLET_PTS; }
  if (maze.power[pt.y][pt.x]) {
    maze.power[pt.y][pt.x] = false; game.score += C.POWER_PTS;
    const f = 6; game.frightTime = f; game.frightMax = f;
    for (const g of game.ghosts) if (g.state === ST.NORMAL) { g.state = ST.FRIGHTENED; g.frightened = f; }
  }
}

const DT = 1 / 60;

// ================= 1) LONG RUN: stop at first position violation ==========
console.log('== long run: find first position violation ==');
const game = makeGame(20260815);
const maze = game.maze;
const openAll = openTiles(maze);
let lastNames = 0;

for (let frame = 0; frame < 60 * 240; frame++) {
  const t = frame * DT;
  if (frame % 720 === 700) {
    let pick = null;
    for (let i = 0; i < 60 && !pick; i++) {
      const c = openAll[(game.rng() * openAll.length) | 0];
      if (U.dist2(c.c, c.r, maze.doorTop.c, maze.doorTop.r) > 36) pick = c;
    }
    if (pick) game.player.mover.place(pick.c, pick.r, null, 0, null, null);
  }
  game.modeTimer += DT;
  game.mode = ((t % 30) < 15) ? 'scatter' : 'chase';
  if (game.frightTime > 0) game.frightTime = Math.max(0, game.frightTime - DT);

  P2.player.update(game.player, DT, game, botDir(game));
  for (const g of game.ghosts) P2.ghost.update(g, DT, game);

  for (const e of game.effects) e.t += DT;
  game.effects = game.effects.filter(function (e) { return e.t < e.dur; });
  let names = 0;
  for (const e of game.effects) if (e.type === 'name') names++;
  lastNames = names;

  doEat(game);

  const pp = game.player.pos();
  if (!validPos(maze, pp.x, pp.y, {})) {
    console.log('PLAYER violation at t=' + t.toFixed(2) + ' pos=(' + pp.x.toFixed(3) + ',' + pp.y.toFixed(3) + ')');
    const m = game.player.mover;
    console.log('  seg=(' + m.px + ',' + m.py + ')->(' + m.tx + ',' + m.ty + ') t=' + m.t.toFixed(3) + ' stopped=' + m.stopped);
    break;
  }
  for (const g of game.ghosts) {
    const gp = g.mover.pos();
    const a = g.ability;
    if (!validPos(maze, gp.x, gp.y, { wall: a.id === 'phantom', house: true })) {
      console.log('GHOST violation at t=' + t.toFixed(2) + ' frame=' + frame);
      dumpG(g, maze);
      // also dump the other ghosts to see what happened same frame
      for (const o of game.ghosts) if (o !== g) dumpG(o, maze);
      console.log('  player pos=(' + pp.x.toFixed(3) + ',' + pp.y.toFixed(3) + ')');
      process.exit(0);
    }
  }
}
console.log('no violation in 240s');

// ================= 2) TUNNEL: trace first 30 frames left ==================
console.log('');
console.log('== tunnel left: trace frames ==');
const g3 = makeGame(555);
const m3 = g3.maze;
g3.player.mover.place(0, m3.tunnelRow, { x: -1, y: 0 }, C.PLAYER_SPEED, m3, null);
for (let f = 0; f < 30; f++) {
  P2.player.update(g3.player, DT, g3, null);
  const m = g3.player.mover, p = m.pos();
  if (f % 5 === 0 || f === 29) {
    console.log('f=' + f + ' pos=(' + p.x.toFixed(3) + ',' + p.y.toFixed(3) + ') seg=(' + m.px + ',' + m.py + ')->(' + m.tx + ',' + m.ty + ') t=' + m.t.toFixed(3) + ' stopped=' + m.stopped + ' speed=' + m.speed.toFixed(3) + ' dir=(' + m.dir.x + ',' + m.dir.y + ')');
  }
}

// ================= 3) EYES: trace scenario 2 back-home =====================
console.log('');
console.log('== eyes back-home: trace ==');
const g2 = makeGame(987654321);
const m2 = g2.maze;
for (let f = 0; f < 60 * 40; f++) {
  for (const g of g2.ghosts) P2.ghost.update(g, DT, g2);
  for (const e of g2.effects) e.t += DT;
  g2.effects = g2.effects.filter(function (e) { return e.t < e.dur; });
}
let pw = null;
for (let r = 0; r < m2.ROWS && !pw; r++)
  for (let c = 0; c < m2.COLS; c++)
    if (m2.power[r][c]) pw = { c: c, r: r };
console.log('pw=' + JSON.stringify(pw) + ' playerStart=' + JSON.stringify(m2.playerStart));
g2.player.mover.place(pw.c, pw.r, null, 0, null, null);
P2.player.update(g2.player, DT, g2, null);
doEat(g2);
const target2 = g2.ghosts.find(function (g) { return g.state === ST.FRIGHTENED; });
if (target2) {
  const pt2 = g2.player.tile();
  target2.mover.place(pt2.x, pt2.y, null, 0, null, null);
  let becameEyes = false;
  for (let f = 0; f < 5 && !becameEyes; f++) {
    P2.player.update(g2.player, DT, g2, null);
    for (const g of g2.ghosts) P2.ghost.update(g, DT, g2);
    doEat(g2);
    const gp = target2.mover.pos();
    if (U.dist2(g2.player.pos().x, g2.player.pos().y, gp.x, gp.y) <= 0.64 && target2.state === ST.FRIGHTENED) {
      target2.state = ST.EYES; target2.frightened = 0;
    }
    becameEyes = target2.state === ST.EYES;
  }
  console.log('becameEyes=' + becameEyes);
  let backHome = false;
  for (let f = 0; f < 60 * 60 && !backHome; f++) {
    for (const g of g2.ghosts) P2.ghost.update(g, DT, g2);
    for (const e of g2.effects) e.t += DT;
    g2.effects = g2.effects.filter(function (e) { return e.t < e.dur; });
    if (f % 60 === 0) {
      const p = target2.mover.pos();
      const m = target2.mover;
      console.log('t=' + (f / 60).toFixed(1) + 's target2 state=' + target2.state + ' pos=(' + p.x.toFixed(2) + ',' + p.y.toFixed(2) + ') seg=(' + m.px + ',' + m.py + ')->(' + m.tx + ',' + m.ty + ') t=' + m.t.toFixed(2) + ' stopped=' + m.stopped);
    }
    if (target2.state === ST.IN_HOUSE) backHome = true;
  }
  console.log('backHome=' + backHome);
  if (!backHome) dumpG(target2, m2);
}

// ================= 4) TUNNEL AFTER SCENARIO 2 (full-test order) ===========
console.log('');
console.log('== tunnel left AFTER scenario 2 (full-test order) ==');
const g4 = makeGame(555);
const m4 = g4.maze;
g4.player.mover.place(0, m4.tunnelRow, { x: -1, y: 0 }, C.PLAYER_SPEED, m4, null);
for (let f = 0; f < 60; f++) P2.player.update(g4.player, DT, g4, null);
const p4 = g4.player.pos();
const m4m = g4.player.mover;
console.log('left tunnel x=' + p4.x.toFixed(3) + ' (expect > 15) seg=(' + m4m.px + ',' + m4m.py + ')->(' + m4m.tx + ',' + m4m.ty + ') t=' + m4m.t.toFixed(3) + ' stopped=' + m4m.stopped + ' speed=' + m4m.speed.toFixed(3));
