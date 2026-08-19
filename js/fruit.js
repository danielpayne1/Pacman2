(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const C = P2.C;
  const M = P2.maze;
  const PF = P2.pathfind;

  // Classic progression: two levels per fruit, capping at Key.
  // Level 1-2 Cherry, 3-4 Strawberry, 5-6 Orange, 7-8 Apple, 9-10 Melon,
  // 11-12 Galaxian, 13-14 Bell, 15+ Key.
  function fruitForLevel(level) {
    const i = Math.min(C.FRUITS.length - 1, Math.floor((level - 1) / 2));
    return C.FRUITS[i];
  }

  // Spawn tile: the anchor below the ghost house (just above the tunnel row).
  // Random mazes may have a wall there, so fall back to the nearest open tile.
  function fruitTile(maze) {
    const a = C.FRUIT_TILE;
    if (a.c >= 0 && a.c < maze.COLS && a.r >= 0 && a.r < maze.ROWS &&
        maze.grid[a.r][a.c] === M.OPEN) {
      return { x: a.c, y: a.r };
    }
    return PF.nearestOpen(maze, a.c, a.r, {});
  }

  // Spawn the level's next fruit (which: 0 or 1). Returns the fruit object
  // { def, x, y, t, dur } or null if no open tile could be found.
  function spawnFruit(game, which) {
    const t = fruitTile(game.maze);
    if (!t) return null;
    game.fruit = {
      def: fruitForLevel(game.level),
      x: t.x, y: t.y,
      t: 0, dur: C.FRUIT_DURATION
    };
    game.fruitIdx = which + 1;
    return game.fruit;
  }

  // Called each time a dot is eaten: spawn a fruit at the classic
  // thresholds (70th and 170th dot of the level).
  function onDotEaten(game) {
    if (game.fruitIdx >= C.FRUIT_PELLET_AT.length) return;
    const eaten = game.pelletsTotal - game.maze.pelletCount;
    if (eaten === C.FRUIT_PELLET_AT[game.fruitIdx]) spawnFruit(game, game.fruitIdx);
  }

  // Tick the active fruit; it expires after its duration.
  function updateFruit(game, dt) {
    if (!game.fruit) return;
    game.fruit.t += dt;
    if (game.fruit.t >= game.fruit.dur) game.fruit = null;
  }

  // Collect the fruit if the player is on its tile. Returns the fruit def
  // (or null). px, py are the player's float tile coords.
  function collectFruit(game, px, py) {
    const f = game.fruit;
    if (!f) return null;
    if (Math.round(px) !== f.x || Math.round(py) !== f.y) return null;
    game.fruit = null;
    return f.def;
  }

  P2.fruit = {
    fruitForLevel: fruitForLevel,
    fruitTile: fruitTile,
    spawnFruit: spawnFruit,
    onDotEaten: onDotEaten,
    updateFruit: updateFruit,
    collectFruit: collectFruit
  };
})(typeof window !== 'undefined' ? window : globalThis);