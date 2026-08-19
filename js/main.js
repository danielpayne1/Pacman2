(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const C = P2.C;
  const U = P2.utils;
  const M = P2.maze;
  const R = P2.renderer;
  const ST = P2.ghost.ST;

  // ---------------- game state ----------------
  const game = {
    state: 'title',          // title | ready | playing | dying | levelclear | gameover | paused
    stateTime: 0,
    time: 0,
    rng: U.mulberry32(1),
    baseSeed: 1,
    maze: null,
    player: null,
    ghosts: [],
    ghostDefs: [],
    score: 0,
    lives: C.START_LIVES,
    level: 1,
    difficulty: 'medium',   // easy | medium | hard | hell (title screen)
    skin: C.DEFAULT_SKIN,   // pacman | msspacman | pacmanjr (title screen)
    paletteIdx: -1,
    frightTime: 0,
    frightMax: 1,
    chain: 0,
    chainTimer: 0,
    mode: 'scatter',
    modeTimer: 0,
    ghostSpeed: C.GHOST_SPEED,
    effects: [],
    particles: [],
    popups: [],
    projectiles: [],
    extraLifeGiven: false,
    fruit: null,       // active fruit { def, x, y, t, dur } or null
    fruitIdx: 0,       // how many fruits spawned this level (0, 1, or 2)
    pelletsTotal: 0,   // total pellets in the level (for fruit thresholds)
    pausedFrom: 'playing'
  };

  function levelSeed() { return (game.baseSeed + game.level * 7919) >>> 0; }

  // Random sample of four ghosts from the pool (Fisher-Yates, seeded).
  function pickLineup(rng) {
    const pool = C.GHOSTS.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = (rng() * (i + 1)) | 0;
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool.slice(0, 4);
  }

  // Tint the canvas border + outer glow (CSS) to match the maze colour.
  function setMazeTheme(pal) {
    const s = document.documentElement.style;
    s.setProperty('--maze-color', pal.maze);
    s.setProperty('--maze-glow', U.hexToRgba(pal.maze, 0.35));
  }

  // Change the selected difficulty (title screen). Takes effect from the
  // next level on (abilities are scaled when the ghosts are created).
  function setDifficulty(d) {
    if (!C.DIFFICULTIES[d]) return;
    game.difficulty = d;
    P2.ui.setDifficulty(d);
  }

  // Change the selected skin (title screen). Applies immediately so the
  // title preview and the HUD lives update, and is kept for the next game.
  function setSkin(s) {
    if (C.SKIN_ORDER.indexOf(s) === -1) return;
    game.skin = s;
    P2.ui.setSkin(s);
  }

  function newGame() {
    game.rng = U.mulberry32((Math.random() * 0xFFFFFFFF) | 0);
    game.baseSeed = (Math.random() * 0xFFFFFFFF) | 0;
    game.score = 0;
    game.lives = C.START_LIVES;
    game.level = 1;
    game.extraLifeGiven = false;
    newLevel();
  }

  function newLevel() {
    const seed = levelSeed();
    game.maze = M.generate(seed);
    // Per-level colour scheme: complementary maze/pellet pair, picked
    // deterministically from the level seed (never the previous level's).
    game.paletteIdx = C.pickPalette(seed, game.paletteIdx);
    game.maze.palette = C.PALETTES[game.paletteIdx];
    setMazeTheme(game.maze.palette);
    // This level's four ghosts: a random sample of four from the pool of
    // eight, deterministic per level seed (like the maze itself).
    const lrng = U.mulberry32((seed ^ 0x51ed270b) >>> 0);
    game.ghostDefs = pickLineup(lrng);
    R.buildMaze(game.maze);
    resetPositions();
    P2.ui.setLineup(game.ghosts);
    P2.ui.setFruit(game.level);
    game.pelletsTotal = game.maze.pelletCount;
    game.fruit = null;
    game.fruitIdx = 0;
    game.state = 'ready';
    game.stateTime = 0;
    game.modeTimer = 0;
    game.mode = 'scatter';
    game.frightTime = 0;
    game.chain = 0;
    game.ghostSpeed = Math.min(5.9, C.GHOST_SPEED + 0.15 * (game.level - 1));
    P2.ui.setHud(game.score, game.level, game.maze.seed, game.lives);
  }

  // Lineup order: house slot 0, starts outside, house slot 1, house slot 2.
  const SLOT_MAP = [0, -1, 1, 2];

  function resetPositions() {
    P2.player.reset(game.player, game.maze);
    P2.input.clear();
    // Hell: every ghost also carries a second random power, chosen
    // deterministically from the level seed (like the lineup and maze).
    const hell = game.difficulty === 'hell';
    const erng = U.mulberry32((game.maze.seed ^ 0x58585858) >>> 0);
    game.ghosts = game.ghostDefs.map(function (def, i) {
      const extra = hell ? P2.abilities.pickExtra(def.ability, erng) : null;
      return P2.ghost.makeGhost(def, SLOT_MAP[i], i === 1, game.maze, game.rng, game.difficulty, extra);
    });
    game.frightTime = 0;
    game.fruit = null; // the fruit vanishes when you die (classic)
    game.effects = [];
    game.particles = [];
    game.popups = [];
    game.projectiles = [];
  }

  // Start every roaming ghost that is sitting stopped (round start,
  // or a Blink/Phantom that left it blocked).
  function startRound() {
    for (const g of game.ghosts) {
      if (g.state === ST.NORMAL && g.mover.stopped) P2.ghost.launch(g, game.maze);
    }
  }

  // ---------------- scoring / fx ----------------
  function addScore(n) {
    game.score += n;
    if (!game.extraLifeGiven && game.score >= C.EXTRA_LIFE_PTS) {
      game.extraLifeGiven = true;
      game.lives = Math.min(C.MAX_LIVES, game.lives + 1);
      const pp = game.player.pos();
      game.popups.push({ x: pp.x, y: pp.y, text: '1UP', t: 0, dur: 1.4 });
      P2.audio.sfx.extraLife();
    }
    if (game.score > P2.ui.getHigh(game.difficulty)) P2.ui.setHigh(game.difficulty, game.score);
    P2.ui.setHud(game.score, game.level, game.maze.seed, game.lives);
  }

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = game.rng() * Math.PI * 2;
      const sp = 2 + game.rng() * 4;
      game.particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        t: 0, dur: 0.5 + game.rng() * 0.4,
        color: color, size: 2 + game.rng() * 2
      });
    }
  }

  // ---------------- eating ----------------
  function eatAt(t) {
    const maze = game.maze;
    if (t.x < 0 || t.x >= maze.COLS || t.y < 0 || t.y >= maze.ROWS) return;
    if (maze.pellet[t.y][t.x]) {
      maze.pellet[t.y][t.x] = false;
      maze.pelletCount--;
      addScore(C.PELLET_PTS);
      P2.audio.sfx.pellet();
      P2.fruit.onDotEaten(game);
      if (maze.pelletCount <= 0) {
        game.state = 'levelclear';
        game.stateTime = 0;
        P2.audio.stopBgm();
        P2.audio.sfx.levelClear();
      }
    }
    if (maze.power[t.y][t.x]) {
      maze.power[t.y][t.x] = false;
      addScore(C.POWER_PTS);
      P2.audio.sfx.power();
      const maxF = Math.max(3, C.FRIGHT_TIME - 0.4 * (game.level - 1));
      game.frightTime = maxF;
      game.frightMax = maxF;
      game.chain = 0;
      game.projectiles = []; // power pellets clear any darts in flight
      for (const g of game.ghosts) {
        if (g.state !== ST.NORMAL) continue;
        if (P2.abilities.hasAbility(g, 'bulwark')) {
          // Warden resists fright: call it out so the player notices.
          const gp = g.mover.pos();
          game.effects.push({
            type: 'name', text: g.def.name + ' BULWARK', color: g.def.color,
            x: gp.x, y: gp.y, t: 0, dur: 1.3
          });
          continue;
        }
        g.state = ST.FRIGHTENED;
        g.frightened = maxF;
      }
    }
  }

  // ---------------- playing ----------------
  function currentMode() {
    let t = game.modeTimer, i = 0;
    for (;;) {
      const len = C.MODE_CYCLE[i];
      if (t < len) return (i % 2 === 0) ? 'scatter' : 'chase';
      t -= len; i++;
    }
  }

  function updatePlaying(dt) {
    game.modeTimer += dt;
    game.mode = (game.frightTime > 0) ? 'chase' : currentMode();
    if (game.frightTime > 0) game.frightTime = Math.max(0, game.frightTime - dt);
    P2.fruit.updateFruit(game, dt);
    const anyFright = game.ghosts.some(function (g) { return g.state === ST.FRIGHTENED; });
    P2.audio.setBgmMode(anyFright ? 'fright' : 'normal');

    if (game.chainTimer > 0) {
      game.chainTimer -= dt;
      if (game.chainTimer <= 0) game.chain = 0;
    }

    // player
    P2.player.update(game.player, dt, game, P2.input.desired());
    const pm = game.player.mover;
    // Always face the direction of travel: turning the sprite toward a
    // wall it cannot enter reads as sliding sideways.
    if (pm.dir && (pm.dir.x || pm.dir.y)) {
      game.player.face = Math.atan2(pm.dir.y, pm.dir.x);
    }
    eatAt(game.player.tile());
    if (game.state !== 'playing') return; // level clear happened mid-eat

    // fruit collection
    const ft = game.player.tile();
    const fd = P2.fruit.collectFruit(game, ft.x, ft.y);
    if (fd) {
      addScore(fd.pts);
      game.popups.push({ x: ft.x, y: ft.y, text: String(fd.pts), t: 0, dur: 0.9 });
      burst(ft.x, ft.y, '#ffd23f', 10);
      P2.audio.sfx.fruit();
    }

    // projectiles (Sniper's darts — they phase through walls)
    const pp0 = game.player.pos();
    const mz = game.maze;
    for (const p of game.projectiles) {
      p.t += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.x < 0) p.x += mz.COLS; else if (p.x >= mz.COLS) p.x -= mz.COLS;
      if (p.t >= p.dur || p.y < 0 || p.y >= mz.ROWS) { p.dead = true; continue; }
      if (U.dist2(p.x, p.y, pp0.x, pp0.y) < 0.36) {
        killPlayer();
        return;
      }
    }
    game.projectiles = game.projectiles.filter(function (p) { return !p.dead; });

    // ghosts
    for (const g of game.ghosts) P2.ghost.update(g, dt, game);
    game.ghosts = game.ghosts.filter(function (g) { return !g.dead; });

    // collisions
    const pp = game.player.pos();
    for (const g of game.ghosts) {
      const gp = g.mover.pos();
      if (U.dist2(pp.x, pp.y, gp.x, gp.y) > 0.64) continue;
      if (g.state === ST.FRIGHTENED) {
        const pts = C.GHOST_PTS[Math.min(3, game.chain)];
        addScore(pts);
        game.popups.push({ x: gp.x, y: gp.y, text: String(pts), t: 0, dur: 0.9 });
        burst(gp.x, gp.y, g.def.color, 8);
        P2.audio.sfx.ghostEaten(game.chain);
        game.chain++;
        game.chainTimer = C.CHAIN_RESET;
        if (g.isClone) g.dead = true; // decoys just vanish (no eyes)
        else { g.state = ST.EYES; g.frightened = 0; }
      } else if (g.state === ST.NORMAL) {
        killPlayer();
        return;
      }
    }
  }

  function killPlayer() {
    game.state = 'dying';
    game.stateTime = 0;
    P2.audio.stopBgm();
    P2.audio.sfx.death();
    P2.input.clear();
  }

  // ---------------- pause ----------------
  function doPause() {
    if (game.state !== 'playing' && game.state !== 'ready') return;
    game.pausedFrom = game.state;
    game.state = 'paused';
    P2.audio.stopBgm();
    P2.ui.show('paused');
  }
  function doResume() {
    if (game.state !== 'paused') return;
    game.state = game.pausedFrom;
    P2.ui.show(null);
    if (game.state === 'playing') P2.audio.startBgm('normal');
  }

  // ---------------- master update ----------------
  function update(dt) {
    dt = Math.min(dt, 0.05);
    game.time += dt;
    game.stateTime += dt;

    for (const e of game.effects) e.t += dt;
    game.effects = game.effects.filter(function (e) { return e.t < e.dur; });
    for (const p of game.particles) {
      p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 2 * dt;
    }
    game.particles = game.particles.filter(function (p) { return p.t < p.dur; });
    for (const p of game.popups) p.t += dt;
    game.popups = game.popups.filter(function (p) { return p.t < p.dur; });

    switch (game.state) {
      case 'title':
        break;
      case 'ready':
        if (game.stateTime >= C.READY_TIME) {
          game.state = 'playing';
          game.stateTime = 0;
          startRound();
          P2.audio.startBgm('normal');
        }
        break;
      case 'playing':
        updatePlaying(dt);
        break;
      case 'dying':
        if (game.stateTime >= C.DEATH_TIME) {
          game.lives--;
          P2.ui.setHud(game.score, game.level, game.maze.seed, game.lives);
          if (game.lives <= 0) {
            P2.ui.setHigh(game.difficulty, game.score);
            game.state = 'gameover';
            game.stateTime = 0;
            P2.ui.setFinal(game.score);
            P2.ui.show('gameover');
          } else {
            resetPositions();
            game.state = 'ready';
            game.stateTime = 0;
          }
        }
        break;
      case 'levelclear':
        if (game.stateTime >= C.LEVEL_CLEAR_TIME) {
          game.level++;
          newLevel();
        }
        break;
      default:
        break;
    }
  }

  // ---------------- main loop ----------------
  let lastT = 0;
  function frame(ts) {
    const now = ts / 1000;
    const dt = lastT ? now - lastT : 0.016;
    lastT = now;
    if (game.state !== 'paused') update(dt);
    R.draw(game);
    requestAnimationFrame(frame);
  }

  // ---------------- boot ----------------
  function init() {
    P2.ui.init();
    R.init(document.getElementById('game'));
    game.player = P2.player.makePlayer();

    // demo maze behind the title screen
    game.rng = U.mulberry32((Math.random() * 0xFFFFFFFF) | 0);
    const demoSeed = (Math.random() * 0xFFFFFFFF) | 0;
    game.maze = M.generate(demoSeed);
    game.maze.palette = C.PALETTES[C.pickPalette(demoSeed, -1)];
    setMazeTheme(game.maze.palette);
    R.buildMaze(game.maze);
    P2.player.reset(game.player, game.maze);

    P2.input.init();
    P2.input.on('start', function () {
      if (game.state === 'title') {
        newGame();
        P2.ui.show(null);
      } else if (game.state === 'gameover') {
        game.state = 'title';
        game.stateTime = 0;
        P2.ui.show('title');
      }
    });
    P2.input.on('select', function (dir) {
      // Left/right on the title screen cycles the difficulty.
      if (game.state !== 'title') return;
      const order = C.DIFF_ORDER;
      let i = order.indexOf(game.difficulty) + dir;
      i = (i + order.length) % order.length;
      setDifficulty(order[i]);
      P2.audio.sfx.select();
    });
    P2.input.on('skin', function (dir) {
      // Up/down on the title screen cycles the skin.
      if (game.state !== 'title') return;
      const order = C.SKIN_ORDER;
      let i = order.indexOf(game.skin) + dir;
      i = (i + order.length) % order.length;
      setSkin(order[i]);
      P2.audio.sfx.select();
    });
    P2.input.on('pause', function () {
      if (game.state === 'paused') doResume();
      else doPause();
    });
    P2.input.on('mute', function () { P2.ui.toggleMute(); });
    // Tap (touch) mirrors the keyboard "start" key and also resumes a pause.
    P2.input.on('tap', function () {
      if (game.state === 'title') {
        newGame();
        P2.ui.show(null);
      } else if (game.state === 'gameover') {
        game.state = 'title';
        game.stateTime = 0;
        P2.ui.show('title');
      } else if (game.state === 'paused') {
        doResume();
      }
    });

    // On-screen PAUSE button (topbar) for touch devices.
    const pauseBtn = document.getElementById('pauseBtn');
    if (pauseBtn) {
      pauseBtn.addEventListener('click', function () {
        if (game.state === 'paused') doResume();
        else doPause();
      });
    }

    // On-screen D-Pad (topbar toggle). Cycles: off -> bottom-right ->
    // bottom-left -> off -> ...
    const dpad = document.getElementById('dpad');
    const dpadBtn = document.getElementById('dpadBtn');
    if (dpad && dpadBtn) {
      let dpadState = 0; // 0 = off, 1 = bottom-right, 2 = bottom-left
      dpadBtn.addEventListener('click', function () {
        dpadState = (dpadState + 1) % 3;
        const on = dpadState !== 0;
        const left = dpadState === 2;
        dpad.classList.toggle('visible', on);
        dpad.classList.toggle('left', left);
        dpad.setAttribute('aria-hidden', on ? 'false' : 'true');
        dpadBtn.classList.toggle('on', on);
      });
    }

    // D-Pad arrows: hold to keep heading that way, release to stop (a quick
    // tap turns for the ~0.5s input-buffer window). Pointer events cover both
    // mouse and touch. These are <button>s, so the #stage touch handler
    // already ignores them (no accidental swipe / tap-to-start).
    const dpadArrows = document.querySelectorAll('#dpad .pad button');
    for (const b of dpadArrows) {
      const dir = b.dataset.dir;
      const down = function (e) {
        e.preventDefault();
        P2.audio.unlock();
        P2.input.pressDirection(dir);
        b.classList.add('active');
      };
      const up = function () {
        P2.input.releaseDirection(dir);
        b.classList.remove('active');
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointerleave', up);
      b.addEventListener('pointercancel', up);
    }

    // On small screens, start the ghost-power legend collapsed to save space
    // (the user can expand it by tapping the header).
    const legend = document.querySelector('#title .legend');
    if (legend && window.matchMedia && window.matchMedia('(max-width: 560px)').matches) {
      legend.removeAttribute('open');
    }

    // Clicking a difficulty button on the title screen also selects it.
    const diffBtns = document.querySelectorAll('#title .diff-btn');
    for (const b of diffBtns) {
      b.addEventListener('click', function () {
        if (game.state !== 'title') return;
        setDifficulty(b.dataset.diff);
        P2.audio.sfx.select();
      });
    }
    // Clicking a skin button on the title screen also selects it.
    const skinBtns = document.querySelectorAll('#title .skin-btn');
    for (const b of skinBtns) {
      b.addEventListener('click', function () {
        if (game.state !== 'title') return;
        setSkin(b.dataset.skin);
        P2.audio.sfx.select();
      });
    }

    window.addEventListener('blur', function () { doPause(); });

    P2.ui.show('title');
    P2.ui.setDifficulty(game.difficulty);
    P2.ui.setSkin(game.skin);
    P2.ui.setHud(0, 1, game.maze.seed, C.START_LIVES);
    requestAnimationFrame(frame);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof window !== 'undefined' ? window : globalThis);