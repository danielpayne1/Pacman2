'use strict';
// Headless test for the touch gesture resolver (js/input.js).
// Run: node test-input-touch.js
//
// resolveSwipe() is a pure function (no DOM), so we only need the modules it
// depends on (entity -> utils, maze) plus input.js itself. We do NOT call
// input.init(), which is the only part that touches the DOM.

const path = require('path');
const J = (f) => path.join(__dirname, 'js', f);

require(J('utils.js'));
require(J('config.js'));
require(J('maze.js'));
require(J('pathfind.js'));
require(J('entity.js'));
require(J('audio.js'));
require(J('input.js'));

const P2 = globalThis.P2;
const inp = P2.input;
const DIRS = P2.entity.DIRS;

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok - ' + msg);
  else { failures++; console.log('  FAIL - ' + msg); }
}

console.log('== Pacman 2 touch gesture (resolveSwipe) test ==');

const isDir = (res, name) =>
  res.type === 'dir' && res.dir.x === DIRS[name].x && res.dir.y === DIRS[name].y;

// ---- tap: movement below the threshold ----
check(inp.resolveSwipe(100, 100, 100, 100).type === 'tap', 'no movement is a tap');
check(inp.resolveSwipe(100, 100, 105, 105).type === 'tap', 'small movement (< threshold) is a tap');

// ---- each of the four swipe directions ----
check(isDir(inp.resolveSwipe(100, 100, 100, 40), 'up'), 'swipe up -> up');
check(isDir(inp.resolveSwipe(100, 100, 100, 160), 'down'), 'swipe down -> down');
check(isDir(inp.resolveSwipe(100, 100, 40, 100), 'left'), 'swipe left -> left');
check(isDir(inp.resolveSwipe(100, 100, 160, 100), 'right'), 'swipe right -> right');

// ---- dominant axis decides (diagonal swipes) ----
check(isDir(inp.resolveSwipe(100, 100, 160, 120), 'right'), 'mostly-horizontal diagonal -> right');
check(isDir(inp.resolveSwipe(100, 100, 40, 120), 'left'), 'mostly-horizontal diagonal -> left');
check(isDir(inp.resolveSwipe(100, 100, 120, 40), 'up'), 'mostly-vertical diagonal -> up');
check(isDir(inp.resolveSwipe(100, 100, 120, 160), 'down'), 'mostly-vertical diagonal -> down');

// ---- threshold boundary (SWIPE_THRESHOLD = 24) ----
// 24px straight up is exactly at the threshold: hypot == 24 is NOT < 24, so
// it counts as a swipe, not a tap.
check(isDir(inp.resolveSwipe(100, 100, 100, 76), 'up'), 'exactly-threshold movement is a swipe');
check(inp.resolveSwipe(100, 100, 100, 77).type === 'tap', 'just-under-threshold movement is a tap');

// ---- axis tie-break: equal |dx| and |dy| goes vertical ----
// |dx| === |dy| is not >, so it resolves on the vertical axis.
check(isDir(inp.resolveSwipe(100, 100, 140, 60), 'up'), 'equal-magnitude diagonal breaks to vertical (up)');
check(isDir(inp.resolveSwipe(100, 100, 60, 140), 'down'), 'equal-magnitude diagonal breaks to vertical (down)');

console.log(failures === 0 ? 'All touch checks passed.' : failures + ' touch check(s) FAILED.');
process.exit(failures === 0 ? 0 : 1);