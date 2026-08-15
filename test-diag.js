'use strict';
// Diagnostic: replay the headless long run (deterministic) and dump full
// context at the first position violation.
const path = require('path');
const J = (f) => path.join(__dirname, 'js', f);

require(J('utils.js'));
require(J('config.js'));
require(J('maze.js'));

const P2 = globalThis.P2;
const noop = function () {};
P2.audio = {
  sfx: { pellet: noop, power: noop, ghostEaten: noop, death: noop, extraLife: noop, levelClear: noop, blink: noop, smash: noop, field: noop, door: noop, waka: noop },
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
  if (tx < 0 || tx >= maze.COLS) {
    return ty === maze.tunnelRow && (tx === -1 || tx === maze.COLS);
  }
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
    for (const g of game.ghosts) {
      if (g.state === ST.NORMAL) { g.state = ST.FRIGHTENED; g.frightened = f; }
    }
  }
}

function dumpGrid(maze, cx, cy, radius) {
  const lines = [];
  for (let r = Math.max(0, cy - radius); r <= Math.min(maze.ROWS - 1, cy + radius); r++) {
    let row = 'y=' + r + ': ';
    for (let c = Math.max(0, cx - radius); c <= Math.min(maze.COLS - 1, cx + radius); c++) {
      const ch = { 0: '#', 1: ' ', 2: 'H', 3: 'D' }[maze.grid[r][c]];
      let s = (ch === ' ' ? '.' : ch);
      if (c === cx && r === cy) s = '[' + s + ']';
      row += s + ' ';
    }
    lines.push(row);
  }
  return lines.join('\n');
}

const game = makeGame(20260815);
const maze = game.maze;
const DT = 1 / 60;
const openAll = openTiles(maze);

let violated = false;
let stuckFrames = game.ghosts.map(function () { return 0; });

for (let frame = 0; frame < 60 * 240 && !violated; frame++) {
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

  doEat(game);

  const pp = game.player.pos();
  for (const g of game.ghosts) {
    const gp = g.mover.pos();
    if (U.dist2(pp.x, pp.y, gp.x, gp.y) > 0.64) continue;
    if (g.state === ST.FRIGHTENED) {
      g.state = ST.EYES;
      g.frightened = 0;
    }
  }

  if (!validPos(maze, pp.x, pp.y, {})) {
    console.log('PLAYER VIOLATION at frame ' + frame + ' t=' + t.toFixed(2) + ' pos=(' + pp.x.toFixed(6) + ',' + pp.y.toFixed(6) + ')');
    violated = true;
    break;
  }
  for (let i = 0; i < game.ghosts.length; i++) {
    const g = game.ghosts[i];
    const gp = g.mover.pos();
    const a = g.ability;
    if (!validPos(maze, gp.x, gp.y, { wall: a.id === 'phantom', house: true })) {
      const m = g.mover;
      console.log('=== GHOST VIOLATION ===');
      console.log('frame=' + frame + ' t=' + t.toFixed(2));
      console.log('ghost=' + g.def.name + ' ability=' + a.id + ' active=' + a.active.toFixed(2) + ' cooldown=' + a.cooldown.toFixed(2));
      console.log('state=' + g.state + ' (0=house 1=leaving 2=normal 3=fright 4=eyes 5=returning)');
      console.log('pos=(' + gp.x.toFixed(6) + ',' + gp.y.toFixed(6) + ')');
      console.log('segment px=' + m.px + ' py=' + m.py + ' -> tx=' + m.tx + ' ty=' + m.ty + ' t=' + m.t.toFixed(6) + ' dir=(' + m.dir.x + ',' + m.dir.y + ') speed=' + m.speed.toFixed(3) + ' stopped=' + m.stopped);
      const tx = Math.round(gp.x), ty = Math.round(gp.y);
      console.log('rounded tile=(' + tx + ',' + ty + ') grid value=' + (ty >= 0 && ty < maze.ROWS && tx >= 0 && tx < maze.COLS ? maze.grid[ty][tx] : 'off-grid'));
      // are BOTH segment endpoints valid walkable tiles?
      function epOk(x, y) {
        if (x < 0 || x >= maze.COLS || y < 0 || y >= maze.ROWS) {
          return y === maze.tunnelRow && (x === -1 || x === maze.COLS);
        }
        return maze.grid[y][x] !== M.WALL;
      }
      console.log('endpoint (px,py)=' + (epOk(m.px, m.py) ? 'ok' : 'BAD grid=' + maze.grid[m.py][m.px]) +
        '  endpoint (tx,ty)=' + (epOk(m.tx, m.ty) ? 'ok' : 'BAD grid=' + (m.ty >= 0 && m.ty < maze.ROWS && m.tx >= 0 && m.tx < maze.COLS ? maze.grid[m.ty][m.tx] : 'off-grid')));
      console.log(dumpGrid(maze, tx, ty, 3));
      // also dump the exact walkable results from the rounded tile
      const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const ws = [];
      for (const d of DIRS) {
        const w = M.walkable(maze, tx, ty, { x: d[0], y: d[1] }, {});
        ws.push('(' + d[0] + ',' + d[1] + ')->' + (w ? w.x + ',' + w.y : 'null'));
      }
      console.log('walkable from (' + tx + ',' + ty + ') with opts {} : ' + ws.join('  '));
      violated = true;
      break;
    }
    const roaming = g.state === ST.NORMAL || g.state === ST.FRIGHTENED || g.state === ST.EYES;
    if (roaming && g.mover.stopped) {
      stuckFrames[i]++;
    } else stuckFrames[i] = 0;
  }
}

if (!violated) console.log('No violation in 240s replay.');