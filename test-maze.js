// Node test harness for the Pacman 2 maze generator.
require('./js/utils.js');
const { generate, WALL, OPEN, HOUSE, DOOR } = require('./js/maze.js');
const { C } = (function () { require('./js/config.js'); return globalThis.P2; })();

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    failures++;
    console.error('  FAIL: ' + msg);
  }
}

function count(grid, v) {
  let n = 0;
  for (const row of grid) for (const cell of row) if (cell === v) n++;
  return n;
}

console.log('Generating 100 mazes (seeds 1..100) and validating...');

for (let seed = 1; seed <= 100; seed++) {
  let m;
  try {
    m = generate(seed);
  } catch (e) {
    failures++;
    console.error('  seed ' + seed + ' threw: ' + e.message);
    continue;
  }
  const label = 'seed ' + seed;

  check(m.COLS === 21 && m.ROWS === 23, label + ' wrong size');

  // Structure anchors
  const H = m.house;
  check(count(m.grid, HOUSE) === 3, label + ' expected 3 house interior tiles, got ' + count(m.grid, HOUSE));
  check(m.grid[m.door.r][m.door.c] === DOOR, label + ' door missing');
  check(m.grid[m.doorTop.r][m.doorTop.c] === OPEN, label + ' passage above door not open');
  check(m.grid[m.tunnelRow][0] === OPEN && m.grid[m.tunnelRow][m.COLS - 1] === OPEN, label + ' tunnel mouths not open');
  let tunnelWalls = 0;
  for (let c = 0; c < m.COLS; c++)
    if (m.grid[m.tunnelRow][c] !== OPEN) tunnelWalls++;
  check(tunnelWalls === 0, label + ' tunnel row has ' + tunnelWalls + ' wall tile(s)');
  check(m.grid[m.playerStart.r][m.playerStart.c] === OPEN, label + ' player start not open');
  check(m.grid[7][9] === HOUSE && m.grid[7][10] === HOUSE && m.grid[7][11] === HOUSE, label + ' house row 7 slots wrong');

  // Pellets
  check(m.powerCount === 4, label + ' expected 4 power pellets, got ' + m.powerCount);
  let pelletTiles = 0;
  for (let r = 0; r < m.ROWS; r++)
    for (let c = 0; c < m.COLS; c++)
      if (m.pellet[r][c]) pelletTiles++;
  check(m.pelletCount === pelletTiles, label + ' pelletCount mismatch (' + m.pelletCount + ' vs ' + pelletTiles + ')');
  check(m.pelletCount >= 100, label + ' too few pellets: ' + m.pelletCount);

  // Every pellet reachable from player start (BFS with tunnel wrap)
  const seen = new Set();
  const q = [[m.playerStart.c, m.playerStart.r]];
  seen.add(m.playerStart.c + ',' + m.playerStart.r);
  const D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (q.length) {
    const cur = q.pop();
    for (const d of D) {
      let nx = cur[0] + d[0], ny = cur[1] + d[1];
      if (nx < 0 || nx >= m.COLS) {
        if (d[0] !== 0 && ny === m.tunnelRow) nx = nx < 0 ? m.COLS - 1 : 0;
        else continue;
      }
      if (ny < 0 || ny >= m.ROWS) continue;
      const k = nx + ',' + ny;
      if (m.grid[ny][nx] === OPEN && !seen.has(k)) { seen.add(k); q.push([nx, ny]); }
    }
  }
  let bad = 0;
  for (let r = 0; r < m.ROWS; r++)
    for (let c = 0; c < m.COLS; c++)
      if ((m.pellet[r][c] || m.power[r][c]) && !seen.has(c + ',' + r)) bad++;
  check(bad === 0, label + ' ' + bad + ' pellets unreachable');

  // No dead ends outside the ring around the ghost house (the generator
  // removes them; the house alcove is deliberate and exempt).
  const inHouseZone = (c, r) => {
    if (m.grid[r][c] === HOUSE || m.grid[r][c] === DOOR) return true;
    for (const d of D) {
      const nc = c + d[0], nr = r + d[1];
      if (nc < 0 || nc >= m.COLS || nr < 0 || nr >= m.ROWS) continue;
      if (m.grid[nr][nc] === HOUSE || m.grid[nr][nc] === DOOR) return true;
    }
    return false;
  };
  let deadEnds = 0;
  for (let r = 1; r < m.ROWS - 1; r++) {
    for (let c = 1; c < m.COLS - 1; c++) {
      if (m.grid[r][c] !== OPEN) continue;
      if (inHouseZone(c, r)) continue;
      let n = 0;
      for (const d of D) {
        let nc = c + d[0], nr = r + d[1];
        if (nc < 0 || nc >= m.COLS) {
          if (d[0] !== 0 && nr === m.tunnelRow) nc = nc < 0 ? m.COLS - 1 : 0;
          else continue;
        }
        if (nr < 0 || nr >= m.ROWS) continue;
        if (m.grid[nr][nc] === OPEN) n++;
      }
      if (n === 1) deadEnds++;
    }
  }
  check(deadEnds === 0, label + ' ' + deadEnds + ' dead end(s) outside the house zone');

  // Determinism: same seed -> same maze
  const m2 = generate(seed);
  check(JSON.stringify(m.grid) === JSON.stringify(m2.grid) && m.pelletCount === m2.pelletCount,
        label + ' not deterministic');

  if (process.env.VERBOSE && failures === 0) {
    console.log('seed ' + seed + ': ' + m.pelletCount + ' pellets, open=' + count(m.grid, OPEN));
  }
}

// ---- palette checks ----
const U = globalThis.P2.utils;
const HEX = /^#[0-9a-f]{6}$/i;
const pals = C.PALETTES;
check(Array.isArray(pals) && pals.length >= 5,
      'expected at least 5 palettes, got ' + (pals ? pals.length : 'none'));
if (Array.isArray(pals)) {
  for (const p of pals) {
    check(typeof p.name === 'string' && p.name.length > 0, 'palette missing name');
    check(HEX.test(p.maze), 'palette ' + p.name + ' bad maze colour: ' + p.maze);
    check(HEX.test(p.pellet), 'palette ' + p.name + ' bad pellet colour: ' + p.pellet);
  }
  check(pals[0].name === 'classic' && pals[0].maze === '#3b4dff' && pals[0].pellet === '#f8b878',
        'first palette should be the classic blue maze / pink pellet look');
  for (let seed = 1; seed <= 50; seed++) {
    const a = C.pickPalette(seed, -1);
    check(a === C.pickPalette(seed, -1), 'pickPalette not deterministic for seed ' + seed);
    check(a >= 0 && a < pals.length, 'pickPalette out of range for seed ' + seed);
    for (let avoid = 0; avoid < pals.length; avoid++) {
      check(C.pickPalette(seed, avoid) !== avoid,
            'pickPalette returned the avoided index ' + avoid + ' (seed ' + seed + ')');
    }
  }
}
check(U.hexToRgba('#3b4dff', 0.22) === 'rgba(59,77,255,0.22)',
      'hexToRgba wrong: ' + U.hexToRgba('#3b4dff', 0.22));

if (failures) {
  console.error('\n' + failures + ' check(s) FAILED');
  process.exit(1);
} else {
  console.log('\nAll 100 mazes valid: structure, pellets, power pellets, reachability, determinism.');
  console.log('Palettes valid: ' + C.PALETTES.length + ' complementary schemes, deterministic per-seed pick.');
}
