(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});

  const $ = function (id) { return document.getElementById(id); };
  let els = {};
  // High scores are kept separately per difficulty (Easy / Medium / Hard / Hell).
  const hiscore = { easy: 0, medium: 0, hard: 0, hell: 0 };
  let curDiff = 'medium';
  let curSkin = P2.C.DEFAULT_SKIN;
  const last = {};

  function loadHi() {
    const D = P2.C.DIFF_ORDER;
    for (const d of D) hiscore[d] = 0;
    try {
      for (const d of D) {
        hiscore[d] = parseInt(localStorage.getItem('pacman2_hi_' + d) || '0', 10) || 0;
      }
      // Migrate the legacy single high score (from before the per-difficulty
      // split) into Medium, the default difficulty.
      const old = parseInt(localStorage.getItem('pacman2_hi') || '0', 10) || 0;
      if (old > hiscore.medium) hiscore.medium = old;
    } catch (e) { /* private mode */ }
  }
  function saveHi(d) {
    try { localStorage.setItem('pacman2_hi_' + d, String(hiscore[d])); } catch (e) { /* private mode */ }
  }
  function hiOf(d) { return hiscore[d] || 0; }

  function init() {
    els = {
      topbar: $('topbar'),
      score: $('score'), hiscore: $('hiscore'), level: $('level'), seed: $('seed'),
      lives: $('lives'), muteBtn: $('muteBtn'), diff: $('diff'),
      title: $('title'), gameover: $('gameover'), paused: $('paused'),
      finalScore: $('finalScore'), finalHi: $('finalHi'),
      previewCanvas: $('skinPreview')
    };
    loadHi();
    els.hiscore.textContent = String(hiOf(curDiff));
    els.muteBtn.addEventListener('click', function () { toggleMute(); });
    if (els.previewCanvas && typeof els.previewCanvas.getContext === 'function') {
      els.previewCtx = els.previewCanvas.getContext('2d');
      if (els.previewCtx && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(previewLoop);
      }
    }
  }

  function show(screen) { // 'title' | 'gameover' | 'paused' | null
    els.title.classList.toggle('hidden', screen !== 'title');
    els.gameover.classList.toggle('hidden', screen !== 'gameover');
    els.paused.classList.toggle('hidden', screen !== 'paused');
  }

  function setHud(score, level, seed, lives) {
    if (last.score !== score) { els.score.textContent = String(score); last.score = score; }
    if (last.level !== level) { els.level.textContent = String(level); last.level = level; }
    if (last.seed !== seed) { els.seed.textContent = String(seed); last.seed = seed; }
    if (last.lives !== lives) {
      renderLives(lives);
      last.lives = lives;
    }
  }

  // Render the remaining lives as small canvases drawn with the current skin,
  // so the HUD icons match the chosen character (including the Hell red tint).
  function renderLives(lives) {
    const isHell = curDiff === 'hell';
    const t = performance.now() / 1000;
    els.lives.innerHTML = '';
    for (let i = 0; i < Math.max(0, lives - 1); i++) {
      const cv = document.createElement('canvas');
      cv.className = 'life';
      cv.width = 18; cv.height = 18;
      const c = typeof cv.getContext === 'function' ? cv.getContext('2d') : null;
      if (c) {
        c.translate(9, 9);
        c.scale(0.72, 0.72);
        P2.renderer.drawPlayerSprite(c, curSkin, isHell, t, 0, 0.3 * Math.PI, 0, 0);
      }
      els.lives.appendChild(cv);
    }
  }

  // Highlight the selected skin on the title screen and refresh the HUD life
  // icons so they match. The live preview picks up `curSkin` on its own.
  function setSkin(s) {
    if (P2.C.SKIN_ORDER.indexOf(s) === -1) s = P2.C.DEFAULT_SKIN;
    curSkin = s;
    const btns = document.querySelectorAll('#title .skin-btn');
    for (const b of btns) b.classList.toggle('sel', b.dataset.skin === s);
    renderLives(last.lives || P2.C.START_LIVES);
  }

  // Animated preview of the chosen skin on the title screen (mouth wiggle +
  // spinning propeller). Only draws while the title is on screen.
  function previewLoop(ts) {
    requestAnimationFrame(previewLoop);
    if (!els.previewCanvas || els.title.classList.contains('hidden')) return;
    const c = els.previewCtx;
    const t = ts / 1000;
    c.clearRect(0, 0, 72, 72);
    c.save();
    c.translate(36, 36);
    c.scale(2.2, 2.2);
    const mouth = 0.14 * Math.PI * (0.6 + 0.4 * Math.sin(t * 4));
    P2.renderer.drawPlayerSprite(c, curSkin, curDiff === 'hell', t, 0, mouth, 0, 0);
    c.restore();
  }

  function setHigh(d, v) {
    if (!Object.prototype.hasOwnProperty.call(hiscore, d)) d = 'medium';
    if (v > hiscore[d]) {
      hiscore[d] = v;
      if (d === curDiff) els.hiscore.textContent = String(v);
      saveHi(d);
    }
  }

  function setFinal(score) {
    els.finalScore.textContent = String(score);
    els.finalHi.textContent = String(hiOf(curDiff));
  }

  // Update the bottom bar to show this level's four ghosts and powers.
  // Each entry is a ghost object (g.def = its C.GHOSTS entry; g.ability2 =
  // its second power on Hell, or null). Raw defs are also accepted.
  function setLineup(ghosts) {
    const C = P2.C;
    const spans = document.querySelectorAll('#bottombar .lg');
    for (let i = 0; i < spans.length && i < ghosts.length; i++) {
      const g = ghosts[i];
      const d = g.def || g;
      let text = d.name + ' \u00B7 ' + C.ABILITY_NAMES[d.ability];
      if (g.ability2) text += ' +' + C.ABILITY_NAMES[g.ability2.id];
      spans[i].style.color = d.color;
      spans[i].textContent = text;
    }
  }

  // Show this level's two fruits (icon + points) in the bottom bar, below
  // the ghost lineup. The classic fruit appears at the 70th and 170th dot.
  function setFruit(level) {
    const C = P2.C;
    const f = P2.fruit ? P2.fruit.fruitForLevel(level) : C.FRUITS[0];
    const slots = document.querySelectorAll('#fruitbar .fruit');
    for (let i = 0; i < slots.length; i++) {
      slots[i].textContent = f.icon + ' ' + f.name + ' \u00B7 ' + f.pts;
    }
  }

  // Highlight the selected difficulty on the title screen and show it in
  // the HUD.
  function setDifficulty(d) {
    const C = P2.C;
    const name = (C.DIFFICULTIES[d] && C.DIFFICULTIES[d].name) || d;
    if (els.diff) els.diff.textContent = name;
    // Hell: the HUD values (and the Pac-Man lives) turn red.
    if (els.topbar) els.topbar.classList.toggle('hell', d === 'hell');
    // The HUD's HI SCORE follows the selected difficulty.
    curDiff = d;
    if (els.hiscore) els.hiscore.textContent = String(hiOf(d));
    const btns = document.querySelectorAll('#title .diff-btn');
    for (const b of btns) b.classList.toggle('sel', b.dataset.diff === d);
  }

  function toggleMute() {
    const m = !P2.audio.isMuted();
    P2.audio.setMuted(m);
    els.muteBtn.textContent = m ? '\u{1F507}' : '\u{1F50A}';
    els.muteBtn.classList.toggle('muted', m);
  }

  P2.ui = {
    init: init,
    show: show,
    setHud: setHud,
    setHigh: setHigh,
    setFinal: setFinal,
    setLineup: setLineup,
    setFruit: setFruit,
    setDifficulty: setDifficulty,
    setSkin: setSkin,
    toggleMute: toggleMute,
    getHigh: function (d) { return hiOf(d || curDiff); }
  };
})(typeof window !== 'undefined' ? window : globalThis);