(function (global) {
  'use strict';

  // Grid values used in maze.grid:
  // 0 = wall, 1 = open passage, 2 = ghost house interior, 3 = house door
  const C = {
    COLS: 21,
    ROWS: 23,
    TILE: 24,
    W: 21 * 24, // 504
    H: 23 * 24, // 552

    // Speeds in tiles per second
    PLAYER_SPEED: 5.2,
    GHOST_SPEED: 4.6,
    FRIGHT_SPEED: 3.7,
    EYES_SPEED: 9.5,
    HOUSE_SPEED: 3.2,

    // Timings in seconds
    READY_TIME: 2.2,
    DEATH_TIME: 1.8,
    LEVEL_CLEAR_TIME: 1.8,
    FRIGHT_TIME: 6,        // shrinks with level (min 3)
    CHAIN_RESET: 4,        // seconds before ghost-kill chain resets
    LEVEL_BRAID: 0.12,     // probability a wall becomes an extra loop
    CLOAK_RADIUS: 4.5,     // Cloaker is fully invisible within this range (tiles)
    CLOAK_FULL: 9,         // Cloaker is fully visible at or beyond this range (tiles)

    // Scatter/chase cycle: [scatter, chase, scatter, chase, ...] seconds
    MODE_CYCLE: [8, 20, 8, 20, 6, 20, 4, Infinity],

    // Scoring
    PELLET_PTS: 10,
    POWER_PTS: 50,
    GHOST_PTS: [200, 400, 800, 1600],
    START_LIVES: 3,
    MAX_LIVES: 9,
    EXTRA_LIFE_PTS: 10000,

    // Fruit: classic progression, two levels per fruit, capping at Key.
    // A fruit appears when the 70th and 170th dot is eaten (FRUIT_PELLET_AT),
    // below the ghost house (FRUIT_TILE; nearest open tile if that is a wall),
    // and stays for FRUIT_DURATION seconds.
    FRUITS: [
      { id: 'cherry',     name: 'Cherry',     pts: 100,  icon: '\u{1F352}' },
      { id: 'strawberry', name: 'Strawberry', pts: 300,  icon: '\u{1F353}' },
      { id: 'orange',     name: 'Orange',     pts: 500,  icon: '\u{1F34A}' },
      { id: 'apple',      name: 'Apple',      pts: 700,  icon: '\u{1F34E}' },
      { id: 'melon',      name: 'Melon',      pts: 1000, icon: '\u{1F348}' },
      { id: 'galaxian',   name: 'Galaxian',   pts: 2000, icon: '\u{1F47E}' },
      { id: 'bell',       name: 'Bell',       pts: 3000, icon: '\u{1F514}' },
      { id: 'key',        name: 'Key',        pts: 5000, icon: '\u{1F511}' }
    ],
    FRUIT_PELLET_AT: [70, 170],
    FRUIT_DURATION: 10,
    FRUIT_TILE: { c: 10, r: 10 },

    // Player skins (selectable on the title screen). 'pacman' is the classic
    // look. 'msspacman' adds an eye, a mole, red lipstick and a bowtie (blue
    // lipstick/bowtie + red body on Hell). 'pacmanjr' adds an eye and a
    // propeller hat (striped cap + solid top; red top normally, blue on Hell).
    SKINS: [
      { id: 'pacman',    name: 'PACMAN' },
      { id: 'msspacman', name: 'MS PACMAN' },
      { id: 'pacmanjr',  name: 'PACMAN JR' }
    ],
    SKIN_ORDER: ['pacman', 'msspacman', 'pacmanjr'],
    DEFAULT_SKIN: 'pacman',

    // Layout anchors (tile coords)
    TUNNEL_ROW: 11,
    HOUSE: { c0: 8, c1: 12, r0: 6, r1: 8, row: 7 },
    DOOR: { c: 10, r: 6 },
    DOOR_TOP: { c: 10, r: 5 },
    SLOTS: [{ c: 9, r: 7 }, { c: 10, r: 7 }, { c: 11, r: 7 }],
    EXTERIOR_START: { c: 10, r: 5 },
    PLAYER_START: { c: 10, r: 19 },
    EXIT_DELAYS: [4, 8, 12], // seconds after level start

    // The ghost pool: eight ghosts, each with a classic-style personality
    // and one unique power. Each level picks a random four of them.
    GHOSTS: [
      { id: 'charger',  name: 'Charger',  color: '#ff0000', corner: { c: 19, r: 1 },  ability: 'redline' },
      { id: 'stalker',  name: 'Stalker',  color: '#ffb8ff', corner: { c: 1,  r: 1 },  ability: 'phantom' },
      { id: 'blinker',  name: 'Blinker',  color: '#00ffff', corner: { c: 19, r: 21 }, ability: 'blink' },
      { id: 'wanderer', name: 'Wanderer', color: '#ffb852', corner: { c: 1,  r: 21 }, ability: 'slowfield' },
      { id: 'cloaker',  name: 'Cloaker',  color: '#00e676', corner: { c: 19, r: 1 },  ability: 'cloak' },
      { id: 'sniper',   name: 'Sniper',   color: '#9b59ff', corner: { c: 1,  r: 1 },  ability: 'blast' },
      { id: 'twin',     name: 'Twin',     color: '#ff2bd6', corner: { c: 19, r: 21 }, ability: 'twin' },
      { id: 'warden',   name: 'Warden',   color: '#f2f2f7', corner: { c: 1,  r: 21 }, ability: 'bulwark' }
    ],

    // Display names for the powers (title legend, bottom bar, callouts).
    ABILITY_NAMES: {
      redline: 'Redline', phantom: 'Phantom', blink: 'Blink', slowfield: 'Slow Field',
      cloak: 'Cloak', blast: 'Blast', twin: 'Twin', bulwark: 'Bulwark'
    },

    // ------------------------------------------------------------------
    // Difficulty settings
    // ------------------------------------------------------------------
    // Each entry scales the base ability table (DEFS in js/abilities.js):
    //   cdMul  - multiplier for the min/max cooldowns (and the initial one)
    //   durMul - multiplier for the ability's duration
    //   p      - fixed overrides for individual ability parameters:
    //             speedMul (redline), blinkRadius, slowRadius, slowRate,
    //             blastSpeed, blastLife
    // Hell uses Hard's numbers, but every ghost also carries a second random
    // power (js/main.js) and its eyes render black with a body-coloured iris
    // (js/renderer.js).
    DIFF_ORDER: ['easy', 'medium', 'hard', 'hell'],
    DIFFICULTIES: {
      easy: {
        name: 'Easy',
        cdMul: 1.6, durMul: 0.75,
        p: { speedMul: 1.35, blinkRadius: 4, slowRadius: 2.5, slowRate: 0.7, blastSpeed: 5.5, blastLife: 1.1 }
      },
      medium: {
        name: 'Medium',
        cdMul: 1, durMul: 1,
        p: {}
      },
      hard: {
        name: 'Hard',
        cdMul: 0.6, durMul: 1.3,
        p: { speedMul: 1.75, blinkRadius: 6, slowRadius: 3.5, slowRate: 0.5, blastSpeed: 8, blastLife: 1.7 }
      },
      hell: {
        name: 'Hell',
        cdMul: 0.6, durMul: 1.3,
        p: { speedMul: 1.75, blinkRadius: 6, slowRadius: 3.5, slowRate: 0.5, blastSpeed: 8, blastLife: 1.7 }
      }
    },

    // Per-level colour schemes: complementary maze/pellet pairs.
    // Index 0 is the classic look (blue maze, pink off-white pellets).
    // Each level picks one deterministically from its level seed.
    PALETTES: [
      { name: 'classic',   maze: '#3b4dff', pellet: '#f8b878' },
      { name: 'mint',      maze: '#e8e8f0', pellet: '#3ddc84' },
      { name: 'sunset',    maze: '#ffd23f', pellet: '#ff5252' },
      { name: 'ember',     maze: '#e04848', pellet: '#a8f0a8' },
      { name: 'candy',     maze: '#ff7eb6', pellet: '#ffa94d' },
      { name: 'grape',     maze: '#8a63ff', pellet: '#ffe066' },
      { name: 'ocean',     maze: '#2ec4b6', pellet: '#ff5ce1' },
      { name: 'tangerine', maze: '#ff8c42', pellet: '#66a3ff' },
      { name: 'meadow',    maze: '#41c463', pellet: '#ff9ecb' },
      { name: 'cocoa',     maze: '#b08968', pellet: '#66e0ff' }
    ],

    // Deterministically pick a palette index from a level seed.
    // avoidIdx: the previous level's index (rerolled once so consecutive
    // levels don't repeat the same scheme).
    pickPalette: function (seed, avoidIdx) {
      const rng = global.P2.utils.mulberry32((seed ^ 0x9e3779b9) >>> 0);
      const n = C.PALETTES.length;
      let i = (rng() * n) | 0;
      if (i === avoidIdx && n > 1) {
        i = (i + 1 + ((rng() * (n - 1)) | 0)) % n;
      }
      return i;
    }
  };

  global.P2 = global.P2 || {};
  global.P2.C = C;
})(typeof window !== 'undefined' ? window : globalThis);