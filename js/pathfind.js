(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const M = P2.maze;

  const DX = [1, -1, 0, 0];
  const DY = [0, 0, -1, 1];

  // Is (x, y) a node of the roaming graph? (tunnel gaps are nodes for
  // everyone; wall/door/house only with matching opts)
  function isNode(maze, x, y, o) {
    if (y < 0 || y >= maze.ROWS) return false;
    if (x === -1 || x === maze.COLS) return y === maze.tunnelRow;
    if (x < 0 || x >= maze.COLS) return false;
    const v = maze.grid[y][x];
    if (v === M.OPEN) return true;
    if (o && o.wall && v === M.WALL) return true;
    if (o && o.door && v === M.DOOR) return true;
    if (o && o.house && v === M.HOUSE) return true;
    return false;
  }

  // Shortest path (BFS, unit cost) from (sx, sy) to (tx, ty) over the roaming
  // graph, including tunnel wrap. forbidDir, when given, may not be used as
  // the very first move (classic "no 180 turn unless it is the only option").
  // Returns [{x, y, dir}, ...] with the start first, or null when unreachable.
  function path(maze, sx, sy, tx, ty, o, forbidDir) {
    const W = maze.COLS + 2; // x in -1..COLS maps to 0..COLS+1
    const N = maze.ROWS * W;
    const prev = new Int32Array(N).fill(-1);
    const seen = new Uint8Array(N);
    const queue = new Int32Array(N);
    const idOf = function (x, y) { return y * W + (x + 1); };
    const s = idOf(sx, sy);
    const t = idOf(tx, ty);
    if (s === t) return [{ x: sx, y: sy, dir: null }];
    let head = 0, tail = 0;
    queue[tail++] = s;
    seen[s] = 1;
    while (head < tail) {
      const cur = queue[head++];
      if (cur === t) break;
      const cx = (cur % W) - 1;
      const cy = (cur / W) | 0;
      for (let i = 0; i < 4; i++) {
        if (cx === sx && cy === sy && forbidDir &&
            DX[i] === forbidDir.x && DY[i] === forbidDir.y) continue;
        const w = M.walkable(maze, cx, cy, { x: DX[i], y: DY[i] }, o);
        if (!w) continue;
        const nid = idOf(w.x, w.y);
        if (seen[nid]) continue;
        seen[nid] = 1;
        prev[nid] = cur;
        queue[tail++] = nid;
      }
    }
    if (!seen[t]) return null;
    // The first step is the node whose predecessor is the start.
    let cur = t;
    while (prev[cur] !== s) cur = prev[cur];
    const x = (cur % W) - 1;
    const y = (cur / W) | 0;
    let dir = null;
    for (let i = 0; i < 4; i++) {
      const w = M.walkable(maze, sx, sy, { x: DX[i], y: DY[i] }, o);
      if (w && w.x === x && w.y === y) { dir = { x: DX[i], y: DY[i] }; break; }
    }
    return [{ x: sx, y: sy, dir: null }, { x: x, y: y, dir: dir }];
  }

  // Nearest in-grid OPEN tile reachable from (sx, sy) under o. Used when a
  // ghost's Phantom power expires while it is standing on a wall: it walks
  // back out before resuming its normal objective.
  function nearestOpen(maze, sx, sy, o) {
    const W = maze.COLS + 2;
    const N = maze.ROWS * W;
    const idOf = function (x, y) { return y * W + (x + 1); };
    const seen = new Uint8Array(N);
    const queue = new Int32Array(N);
    let head = 0, tail = 0;
    const s = idOf(sx, sy);
    queue[tail++] = s;
    seen[s] = 1;
    while (head < tail) {
      const cur = queue[head++];
      const cx = (cur % W) - 1;
      const cy = (cur / W) | 0;
      for (let i = 0; i < 4; i++) {
        const w = M.walkable(maze, cx, cy, { x: DX[i], y: DY[i] }, o);
        if (!w) continue;
        if (w.x >= 0 && w.x < maze.COLS && maze.grid[w.y][w.x] === M.OPEN) {
          return { x: w.x, y: w.y };
        }
        const nid = idOf(w.x, w.y);
        if (seen[nid]) continue;
        seen[nid] = 1;
        queue[tail++] = nid;
      }
    }
    return null;
  }

  // Snap a raw (possibly float / off-grid) target {c, r} to the nearest
  // graph node (open tile or tunnel gap).
  function normTarget(maze, raw) {
    let x = Math.round(raw.c);
    let y = Math.round(raw.r);
    if (x < -1) x = -1;
    if (x > maze.COLS) x = maze.COLS;
    if (y < 0) y = 0;
    if (y > maze.ROWS - 1) y = maze.ROWS - 1;
    if (isNode(maze, x, y, null)) return { x: x, y: y };
    for (let r = 1; r <= 8; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const cx = x + dx, cy = y + dy;
          if (isNode(maze, cx, cy, null)) return { x: cx, y: cy };
        }
      }
    }
    return null;
  }

  // First step of the shortest path from (sx, sy) toward rawTarget.
  // - stranded: the ghost is on a wall tile (Phantom expired); the target
  //   becomes the nearest open tile so it walks back out first.
  // - classic rule: the first step never reverses curDir unless that is the
  //   only route.
  // Returns {x, y, dir} (dir is the true 4-neighbour direction, correct even
  // across tunnel wraps) or null.
  function firstStep(maze, sx, sy, rawTarget, curDir, o, stranded) {
    let target = stranded ? nearestOpen(maze, sx, sy, o) : normTarget(maze, rawTarget);
    if (!target) return null;
    const hasDir = curDir && (curDir.x || curDir.y);
    if (sx === target.x && sy === target.y) {
      // Already on the target tile: keep going, or take any walkable step.
      if (hasDir) {
        const w = M.walkable(maze, sx, sy, curDir, o);
        if (w) return { x: w.x, y: w.y, dir: { x: curDir.x, y: curDir.y } };
      }
      for (let i = 0; i < 4; i++) {
        const w = M.walkable(maze, sx, sy, { x: DX[i], y: DY[i] }, o);
        if (w) return { x: w.x, y: w.y, dir: { x: DX[i], y: DY[i] } };
      }
      return null;
    }
    const forbid = hasDir ? { x: -curDir.x, y: -curDir.y } : null;
    let p = path(maze, sx, sy, target.x, target.y, o, null);
    let step = p ? p[1] : null;
    if (step && step.dir && forbid &&
        step.dir.x === forbid.x && step.dir.y === forbid.y) {
      const alt = path(maze, sx, sy, target.x, target.y, o, forbid);
      if (alt && alt[1]) step = alt[1];
      // alt null -> the reversal is the only route (dead end): keep it.
    }
    return step;
  }

  P2.pathfind = {
    isNode: isNode, path: path, nearestOpen: nearestOpen,
    normTarget: normTarget, firstStep: firstStep
  };
})(typeof window !== 'undefined' ? window : globalThis);