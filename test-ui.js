'use strict';
// Headless test for the per-difficulty high scores (js/ui.js).
// Run: node test-ui.js
//
// ui.js is safe to load in Node (it only touches document/localStorage inside
// its functions), so we stub a minimal DOM + localStorage before calling init().

const path = require('path');
const J = (f) => path.join(__dirname, 'js', f);

// ---- minimal DOM stub ----
function makeEl() {
  const classSet = new Set();
  return {
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    children: [],
    classList: {
      toggle: function (c, on) {
        if (on === undefined) { if (classSet.has(c)) classSet.delete(c); else classSet.add(c); }
        else if (on) classSet.add(c); else classSet.delete(c);
      },
      contains: function (c) { return classSet.has(c); }
    },
    appendChild: function (ch) { this.children.push(ch); },
    addEventListener: function () {}
  };
}
const elsById = {};
global.document = {
  getElementById: function (id) { if (!elsById[id]) elsById[id] = makeEl(); return elsById[id]; },
  createElement: function () { return makeEl(); },
  querySelectorAll: function () { return []; }
};

// ---- minimal localStorage stub ----
const store = {};
global.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};

require(J('utils.js'));
require(J('config.js'));
require(J('ui.js'));

const P2 = globalThis.P2;
const UI = P2.ui;
const C = P2.C;

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok - ' + msg);
  else { failures++; console.log('  FAIL - ' + msg); }
}

console.log('== Pacman 2 high-score (per difficulty) test ==');

// ---- legacy single high score migrates into Medium ----
store['pacman2_hi'] = '777'; // from before the per-difficulty split
UI.init();
check(UI.getHigh('medium') === 777, 'legacy high score migrates into Medium');
check(UI.getHigh('easy') === 0, 'Easy starts at 0 (no legacy)');
check(UI.getHigh('hard') === 0, 'Hard starts at 0 (no legacy)');
check(UI.getHigh('hell') === 0, 'Hell starts at 0 (no legacy)');

// a saved per-difficulty value wins over the legacy value
store['pacman2_hi_medium'] = '999';
store['pacman2_hi'] = '777';
UI.init();
check(UI.getHigh('medium') === 999, 'saved Medium beats the legacy value');

// ---- fresh start: all zero, then per-difficulty round-trip ----
for (const k of Object.keys(store)) delete store[k];
UI.init();
for (const d of C.DIFF_ORDER) {
  check(UI.getHigh(d) === 0, d + ' is 0 on a fresh start');
}

UI.setHigh('easy', 100);
check(UI.getHigh('easy') === 100, 'setHigh(easy,100) -> getHigh(easy)=100');
check(store['pacman2_hi_easy'] === '100', 'easy persisted to localStorage');

UI.setHigh('hard', 50);
check(UI.getHigh('hard') === 50, 'setHigh(hard,50) -> getHigh(hard)=50');
check(store['pacman2_hi_hard'] === '50', 'hard persisted to localStorage');

UI.setHigh('easy', 50); // lower than the current record
check(UI.getHigh('easy') === 100, 'a lower score does not overwrite the record');
check(store['pacman2_hi_easy'] === '100', 'easy record unchanged after a lower score');

UI.setHigh('hell', 200);
check(UI.getHigh('hell') === 200, 'setHigh(hell,200) -> getHigh(hell)=200');
check(UI.getHigh('medium') === 0, 'Medium is unaffected by the other difficulties');

// getHigh() with no argument follows the selected difficulty
UI.setDifficulty('easy');
check(UI.getHigh() === 100, 'getHigh() follows the selected difficulty (easy=100)');
UI.setDifficulty('hell');
check(UI.getHigh() === 200, 'getHigh() follows the selected difficulty (hell=200)');
UI.setDifficulty('hard');
check(UI.getHigh() === 50, 'getHigh() follows the selected difficulty (hard=50)');

// the game-over screen shows the selected difficulty's record
UI.setDifficulty('hell');
UI.setFinal(123);
check(elsById['finalScore'].textContent === '123', 'game-over shows the final score');
check(elsById['finalHi'].textContent === '200', 'game-over HI SCORE shows the selected difficulty record');

// the HUD HI SCORE follows the selected difficulty
UI.setDifficulty('easy');
check(elsById['hiscore'].textContent === '100', 'HUD HI SCORE follows the selected difficulty');

// an unknown difficulty falls back to Medium
UI.setHigh('bogus', 42);
check(UI.getHigh('medium') === 42, 'an unknown difficulty falls back to Medium');

console.log(failures === 0 ? '\nAll high-score checks passed.' : '\n' + failures + ' check(s) FAILED');
process.exit(failures ? 1 : 0);