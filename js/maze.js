(function (global) {
  'use strict';

  // In Node (maze tests) pull in the sibling modules; in the browser they
  // are already present as <script> tags before this file.
  if (typeof require !== 'undefined' && typeof module !== 'undefined' && module.exports) {
    require('./utils.js');
    require('./config.js');
  }
  const U = global.P2.utils;
  const C = global.P2.C;

  const WALL = 0, OPEN = 1, HOUSE = 2, DOOR = 3;
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // ------------------------------------------------------------------
  // Generation
  // ------------------------------------------------------------------

  function generate(seed) {
    seed = (seed >>> 0) || 1;
    for (let attempt = 0; attempt < 64; attempt++) {
      const m = tryGenerate((seed + attempt) >>> 0);
      if (m) return m;
    }
    throw new Error('Pacman 2: maze generation failed for seed ' + seed);
  }

  function tryGenerate(seed) {
    // NOTE: HOUSE/DOOR in C are coordinate objects; the grid value
    // constants HOUSE=2 / DOOR=3 must not be shadowed, so alias them.
    const { COLS, ROWS, TUNNEL_ROW, DOOR_TOP, PLAYER_START, LEVEL_BRAID } = C;
    const HOUSECFG = C.HOUSE;
    const DOORCFG = C.DOOR;
    const rng = U.mulberry32(seed);
    const grid = [];
    for (let r = 0; r < ROWS; r++) grid.push(new Array(COLS).fill(WALL));

    // 1) Recursive backtracker over room cells (odd/odd coordinates).
    const roomsY = (ROWS - 1) / 2; // 11
    const idx = (c, r) => (c - 1) / 2 + (r - 1) / 2 * roomsY;
    const visited = new Set();
    const stack = [[1, 1]];
    grid[1][1] = OPEN;
    visited.add(idx(1, 1));
    while (stack.length) {
      const top = stack[stack.length - 1];
      const c = top[0], r = top[1];
      const opts = [];
      for (const d of DIRS4) {
        const nc = c + d[0] * 2, nr = r + d[1] * 2;
        if (nc < 1 || nc >= COLS || nr < 1 || nr >= ROWS) continue;
        if (visited.has(idx(nc, nr))) continue;
        opts.push([nc, nr]);
      }
      if (!opts.length) { stack.pop(); continue; }
      const pick = opts[(rng() * opts.length) | 0];
      grid[(r + pick[1]) / 2][(c + pick[0]) / 2] = OPEN; // wall between
      grid[pick[1]][pick[0]] = OPEN;
      visited.add(idx(pick[0], pick[1]));
      stack.push(pick);
    }

    // 2) Braiding: remove some walls between two open tiles to create
    //    loops, so the maze feels like Pacman rather than a perfect maze.
    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        if (grid[r][c] !== WALL) continue;
        if (c % 2 === 0) {
          // vertical wall segment: opens the left/right corridor
          if (grid[r][c - 1] === OPEN && grid[r][c + 1] === OPEN && rng() < LEVEL_BRAID) grid[r][c] = OPEN;
        } else {
          // horizontal wall segment: opens the up/down corridor
          if (grid[r - 1][c] === OPEN && grid[r + 1][c] === OPEN && rng() < LEVEL_BRAID) grid[r][c] = OPEN;
        }
      }
    }

    // 3) Ghost house: 5x3 block, interior row with 3 slots, door on top.
    for (let r = HOUSECFG.r0; r <= HOUSECFG.r1; r++)
      for (let c = HOUSECFG.c0; c <= HOUSECFG.c1; c++)
        grid[r][c] = WALL;
    for (let c = HOUSECFG.c0 + 1; c <= HOUSECFG.c1 - 1; c++) grid[HOUSECFG.row][c] = HOUSE;
    grid[DOORCFG.r][DOORCFG.c] = DOOR;

    // 4) Forced anchors: exit above the door (and its two side tiles, so
    //    the Stalker can always walk out), tunnel mouths, player start.
    grid[DOOR_TOP.r][DOOR_TOP.c] = OPEN;
    grid[DOOR_TOP.r][DOOR_TOP.c - 1] = OPEN;
    grid[DOOR_TOP.r][DOOR_TOP.c + 1] = OPEN;
    grid[TUNNEL_ROW][0] = OPEN;
    grid[TUNNEL_ROW][COLS - 1] = OPEN;
    grid[PLAYER_START.r][PLAYER_START.c] = OPEN;

    // 4b) The tunnel row is a full-width corridor (classic Pacman tunnel):
    //     a ghost or player entering either mouth can always cross.
    for (let c = 0; c < COLS; c++) grid[TUNNEL_ROW][c] = OPEN;

    // 5) The house block may have severed the maze; reconnect it.
    repairConnectivity(grid, rng);

    // 5b) Remove dead ends (open tiles with exactly one open neighbour) by
    //     opening an adjacent wall, so the maze has no pockets. The ring
    //     around the ghost house is exempt: that alcove is deliberate.
    removeDeadEnds(grid);

    // 6) Pellets on every open tile (a few special tiles stay clear).
    const pellet = [];
    for (let r = 0; r < ROWS; r++) pellet.push(new Array(COLS).fill(false));
    let pelletCount = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r][c] !== OPEN) continue;
        if (r === DOOR_TOP.r && c === DOOR_TOP.c) continue;
        if (r === PLAYER_START.r && c === PLAYER_START.c) continue;
        pellet[r][c] = true;
        pelletCount++;
      }
    }

    // 7) Four power pellets, one in each corner region.
    const corners = [
      [1, 1, 5, 5],
      [15, 1, 19, 5],
      [1, 17, 5, 21],
      [15, 17, 19, 21]
    ];
    const power = [];
    for (let r = 0; r < ROWS; r++) power.push(new Array(COLS).fill(false));
    let powerCount = 0;
    for (const corner of corners) {
      const cand = [];
      for (let r = corner[1]; r <= corner[3]; r += 2)
        for (let c = corner[0]; c <= corner[2]; c += 2)
          if (grid[r][c] === OPEN) cand.push([c, r]);
      cand.sort(() => rng() - 0.5);
      const [pc, pr] = cand[0];
      power[pr][pc] = true;
      if (pellet[pr][pc]) { pellet[pr][pc] = false; pelletCount--; }
      powerCount++;
    }

    // 8) Validate: every pellet must be reachable from the player start.
    if (!allReachable(grid, pellet, power)) return null;

    return {
      seed: seed,
      COLS: COLS,
      ROWS: ROWS,
      grid: grid,
      pellet: pellet,
      power: power,
      pelletCount: pelletCount,
      powerCount: powerCount,
      tunnelRow: TUNNEL_ROW,
      playerStart: { c: PLAYER_START.c, r: PLAYER_START.r },
      door: { c: DOORCFG.c, r: DOORCFG.r },
      doorTop: { c: DOOR_TOP.c, r: DOOR_TOP.r },
      house: { c0: HOUSECFG.c0, c1: HOUSECFG.c1, r0: HOUSECFG.r0, r1: HOUSECFG.r1, row: HOUSECFG.row },
      slots: C.SLOTS.map(function (s) { return { c: s.c, r: s.r }; }),
      exteriorStart: { c: C.EXTERIOR_START.c, r: C.EXTERIOR_START.r }
    };
  }

  // ------------------------------------------------------------------
  // Connectivity repair (union-find over components, carve a wall that
  // joins two components until the whole open area is one component).
  // ------------------------------------------------------------------

  function labelComponents(grid) {
    const { COLS, ROWS, TUNNEL_ROW } = C;
    const label = [];
    for (let r = 0; r < ROWS; r++) label.push(new Array(COLS).fill(-1));
    let n = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r][c] !== OPEN || label[r][c] !== -1) continue;
        n++;
        const q = [[c, r]];
        label[r][c] = n;
        while (q.length) {
          const cur = q.pop();
          for (const d of DIRS4) {
            let nx = cur[0] + d[0], ny = cur[1] + d[1];
            if (nx < 0 || nx >= COLS) {
              if (d[0] !== 0 && ny === TUNNEL_ROW) nx = nx < 0 ? COLS - 1 : 0;
              else continue;
            }
            if (ny < 0 || ny >= ROWS) continue;
            if (grid[ny][nx] === OPEN && label[ny][nx] === -1) {
              label[ny][nx] = n;
              q.push([nx, ny]);
            }
          }
        }
      }
    }
    return { label: label, n: n };
  }

  function repairConnectivity(grid, rng) {
    const { COLS, ROWS } = C;
    for (let guard = 0; guard < 40; guard++) {
      const comp = labelComponents(grid);
      if (comp.n <= 1) return;
      const cands = [];
      for (let r = 1; r < ROWS - 1; r++) {
        for (let c = 1; c < COLS - 1; c++) {
          if (grid[r][c] !== WALL) continue;
          if (grid[r][c - 1] === OPEN && grid[r][c + 1] === OPEN &&
              comp.label[r][c - 1] !== comp.label[r][c + 1])
            cands.push([c, r, comp.label[r][c - 1], comp.label[r][c + 1]]);
          if (grid[r - 1][c] === OPEN && grid[r + 1][c] === OPEN &&
              comp.label[r - 1][c] !== comp.label[r + 1][c])
            cands.push([c, r, comp.label[r - 1][c], comp.label[r + 1][c]]);
        }
      }
      if (!cands.length) return; // unfixable; validation fails, we retry a seed
      cands.sort(() => rng() - 0.5);
      const parent = new Array(comp.n + 1);
      for (let i = 1; i <= comp.n; i++) parent[i] = i;
      const find = function (x) {
        while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
        return x;
      };
      let merged = false;
      for (const cand of cands) {
        const ra = find(cand[2]), rb = find(cand[3]);
        if (ra !== rb) {
          parent[ra] = rb;
          grid[cand[1]][cand[0]] = OPEN;
          merged = true;
        }
      }
      if (!merged) return;
    }
  }

  // ------------------------------------------------------------------
  // Dead-end removal (braiding leaves pockets; classic Pacman has none).
  // Opening a wall only ever increases neighbour counts, so one pass is
  // complete: no new dead end can be created.
  // ------------------------------------------------------------------

  function inHouseZone(grid, c, r) {
    const { COLS, ROWS } = C;
    if (grid[r][c] === HOUSE || grid[r][c] === DOOR) return true;
    for (const d of DIRS4) {
      const nc = c + d[0], nr = r + d[1];
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
      if (grid[nr][nc] === HOUSE || grid[nr][nc] === DOOR) return true;
    }
    return false;
  }

  function openNeighbourCount(grid, c, r) {
    const { COLS, ROWS, TUNNEL_ROW } = C;
    let n = 0;
    for (const d of DIRS4) {
      let nc = c + d[0], nr = r + d[1];
      if (nc < 0 || nc >= COLS) {
        if (d[0] !== 0 && nr === TUNNEL_ROW) nc = nc < 0 ? COLS - 1 : 0;
        else continue;
      }
      if (nr < 0 || nr >= ROWS) continue;
      if (grid[nr][nc] === OPEN) n++;
    }
    return n;
  }

  function removeDeadEnds(grid) {
    const { COLS, ROWS } = C;
    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        if (grid[r][c] !== OPEN) continue;
        if (inHouseZone(grid, c, r)) continue;
        if (openNeighbourCount(grid, c, r) !== 1) continue;
        // Open the first eligible adjacent wall (not border, not house ring).
        for (const d of DIRS4) {
          const nc = c + d[0], nr = r + d[1];
          if (nc < 1 || nc >= COLS - 1 || nr < 1 || nr >= ROWS - 1) continue;
          if (grid[nr][nc] !== WALL) continue;
          if (inHouseZone(grid, nc, nr)) continue;
          grid[nr][nc] = OPEN;
          break;
        }
      }
    }
  }

  function allReachable(grid, pellet, power) {
    const { COLS, ROWS, TUNNEL_ROW, PLAYER_START } = C;
    if (grid[PLAYER_START.r][PLAYER_START.c] !== OPEN) return false;
    const seen = new Set();
    const q = [[PLAYER_START.c, PLAYER_START.r]];
    seen.add(PLAYER_START.c + ',' + PLAYER_START.r);
    while (q.length) {
      const cur = q.pop();
      for (const d of DIRS4) {
        let nx = cur[0] + d[0], ny = cur[1] + d[1];
        if (nx < 0 || nx >= COLS) {
          if (d[0] !== 0 && ny === TUNNEL_ROW) nx = nx < 0 ? COLS - 1 : 0;
          else continue;
        }
        if (ny < 0 || ny >= ROWS) continue;
        const k = nx + ',' + ny;
        if (grid[ny][nx] === OPEN && !seen.has(k)) {
          seen.add(k);
          q.push([nx, ny]);
        }
      }
    }
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if ((pellet[r][c] || power[r][c]) && !seen.has(c + ',' + r)) return false;
      }
    }
    return true;
  }

  // ------------------------------------------------------------------
  // Walkability (shared by player + ghosts).
  // x,y are float tile coords (tile centers sit on integers).
  // Returns {x, y, wrap} for the target tile, or null if blocked.
  // Options: house (grid 2), door (grid 3), wall (grid 0, Phantom power)
  // ------------------------------------------------------------------

  function walkable(maze, x, y, dir, o) {
    o = o || {};
    const nx = x + dir.x;
    const ny = y + dir.y;
    if (ny < 0 || ny >= maze.ROWS) return null;
    if (nx < 0 || nx >= maze.COLS) {
      // Tunnel: exactly one off-grid gap tile at each end of the tunnel
      // row; from the gap tile the position wraps to the far side.
      if (ny === maze.tunnelRow) {
        if (x === 0 && nx === -1) return { x: -1, y: ny, wrap: true };
        if (x === maze.COLS - 1 && nx === maze.COLS) return { x: maze.COLS, y: ny, wrap: true };
        if (x === -1 && nx === -2) return { x: maze.COLS - 1, y: ny, wrap: true };
        if (x === maze.COLS && nx === maze.COLS + 1) return { x: 0, y: ny, wrap: true };
      }
      return null;
    }
    const g = maze.grid[ny][nx];
    if (g === OPEN) return { x: nx, y: ny };
    if (g === HOUSE && o.house) return { x: nx, y: ny };
    if (g === DOOR && o.door) return { x: nx, y: ny };
    if (g === WALL && o.wall) return { x: nx, y: ny };
    return null;
  }

  global.P2 = global.P2 || {};
  global.P2.maze = { generate: generate, walkable: walkable, WALL: WALL, OPEN: OPEN, HOUSE: HOUSE, DOOR: DOOR };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { generate: generate, walkable: walkable, WALL: WALL, OPEN: OPEN, HOUSE: HOUSE, DOOR: DOOR };
  }
})(typeof window !== 'undefined' ? window : globalThis);