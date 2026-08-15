(function (global) {
  'use strict';

  // Small deterministic PRNG (mulberry32) so levels are seedable.
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist2 = (x1, y1, x2, y2) => {
    const dx = x1 - x2;
    const dy = y1 - y2;
    return dx * dx + dy * dy;
  };

  // Tile-space distance that accounts for the horizontal tunnel wrap.
  function wrapDist2(x1, y1, x2, y2, cols) {
    let dx = Math.abs(x1 - x2);
    if (dx > cols / 2) dx = cols - dx;
    const dy = Math.abs(y1 - y2);
    return dx * dx + dy * dy;
  }

  // '#rrggbb' + alpha -> 'rgba(r,g,b,a)'
  function hexToRgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  global.P2 = global.P2 || {};
  global.P2.utils = { mulberry32, clamp, lerp, dist2, wrapDist2, hexToRgba };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { mulberry32, clamp, lerp, dist2, wrapDist2, hexToRgba };
  }
})(typeof window !== 'undefined' ? window : globalThis);