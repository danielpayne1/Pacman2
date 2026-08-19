(function (global) {
  'use strict';
  const P2 = (global.P2 = global.P2 || {});
  const C = P2.C;
  const U = P2.utils;
  const T = C.TILE;

  const R = {
    canvas: null, ctx: null, mazeCanvas: null,

    init: function (canvas) {
      R.canvas = canvas;
      R.ctx = canvas.getContext('2d');
    },

    // Draw the player (any skin) in a local frame rotated by `face`
    // (front = +x, the mouth wedge centred on angle 0). Exposed so the
    // title screen can render a live preview of the chosen skin.
    drawPlayerSprite: function (ctx, skin, isHell, time, face, mouth, x, y) {
      drawPlayerSprite(ctx, skin, isHell, time, face, mouth, x, y);
    },

    // Pre-render walls/door/house to an offscreen canvas (once per level).
    buildMaze: function (maze) {
      const cv = document.createElement('canvas');
      cv.width = C.W; cv.height = C.H;
      const g = cv.getContext('2d');
      const pal = maze.palette || C.PALETTES[0];
      g.fillStyle = '#04060f';
      g.fillRect(0, 0, C.W, C.H);

      // house interior + door block
      const h = maze.house;
      g.fillStyle = '#0b0e20';
      g.fillRect((h.c0) * T, h.r0 * T, (h.c1 - h.c0 + 1) * T, (h.r1 - h.r0 + 1) * T);

      const isWall = function (c, r) {
        if (c < 0 || c >= maze.COLS || r < 0 || r >= maze.ROWS) return false;
        return maze.grid[r][c] === 0;
      };

      const segs = [];
      const I = 3;
      for (let r = 0; r < maze.ROWS; r++) {
        for (let c = 0; c < maze.COLS; c++) {
          if (!isWall(c, r)) continue;
          const x0 = c * T, y0 = r * T;
          if (!isWall(c, r - 1)) segs.push([x0 + I, y0 + I, x0 + T - I, y0 + I]);
          if (!isWall(c, r + 1)) segs.push([x0 + I, y0 + T - I, x0 + T - I, y0 + T - I]);
          if (!isWall(c - 1, r)) segs.push([x0 + I, y0 + I, x0 + I, y0 + T - I]);
          if (!isWall(c + 1, r)) segs.push([x0 + T - I, y0 + I, x0 + T - I, y0 + T - I]);
        }
      }
      const stroke = function (width, color) {
        g.lineWidth = width;
        g.lineCap = 'round';
        g.strokeStyle = color;
        g.beginPath();
        for (const s of segs) { g.moveTo(s[0], s[1]); g.lineTo(s[2], s[3]); }
        g.stroke();
      };
      stroke(7, U.hexToRgba(pal.maze, 0.22)); // glow
      stroke(3, pal.maze);                    // core

      // house door
      const d = maze.door;
      g.fillStyle = '#ff9ec3';
      g.fillRect(d.c * T + 2, d.r * T + T / 2 - 3, T - 4, 6);

      R.mazeCanvas = cv;
    },

    draw: function (game) {
      if (!R.mazeCanvas || !game.maze) return;
      const ctx = R.ctx;
      const time = game.time;
      ctx.drawImage(R.mazeCanvas, 0, 0);

      const maze = game.maze;
      const pal = maze.palette || C.PALETTES[0];

      // ---- slow fields (under entities) ----
      for (const gf of game.ghosts) {
        const abs = [];
        if (gf.ability) abs.push(gf.ability);
        if (gf.ability2) abs.push(gf.ability2);
        for (const a of abs) {
          if (a.id !== 'slowfield' || a.active <= 0 || !a.data) continue;
          const px = a.data.x * T + T / 2, py = a.data.y * T + T / 2;
          const rr = a.data.radius * T * (0.92 + 0.08 * Math.sin(time * 5));
          ctx.beginPath();
          ctx.arc(px, py, rr, 0, Math.PI * 2);
          // Tinted with the ghost's own colour (Wanderer's orange).
          ctx.fillStyle = U.hexToRgba(gf.def.color, 0.14);
          ctx.fill();
          ctx.strokeStyle = U.hexToRgba(gf.def.color, 0.55);
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }

      // ---- pellets ----
      for (let r = 0; r < maze.ROWS; r++) {
        for (let c = 0; c < maze.COLS; c++) {
          if (maze.pellet[r][c]) {
            ctx.beginPath();
            ctx.arc(c * T + T / 2, r * T + T / 2, 2.6, 0, Math.PI * 2);
            ctx.fillStyle = pal.pellet;
            ctx.fill();
          }
          if (maze.power[r][c]) {
            const pr = 6 + 1.6 * Math.sin(time * 6 + c + r);
            ctx.beginPath();
            ctx.arc(c * T + T / 2, r * T + T / 2, pr + 2.5, 0, Math.PI * 2);
            ctx.fillStyle = U.hexToRgba(pal.pellet, 0.25);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(c * T + T / 2, r * T + T / 2, pr, 0, Math.PI * 2);
            ctx.fillStyle = pal.pellet;
            ctx.fill();
          }
        }
      }

      // ---- fruit ----
      if (game.fruit) {
        const f = game.fruit;
        const fx = f.x * T + T / 2, fy = f.y * T + T / 2;
        // Blink during the last 3 seconds before it vanishes.
        const blink = f.dur - f.t < 3 && Math.floor(time * 4) % 2 === 0;
        if (!blink) drawFruit(ctx, f.def.id, fx, fy);
      }

      // ---- blink effect rings ----
      for (const e of game.effects) {
        if (e.type !== 'blink') continue;
        const k = e.t / e.dur;
        ctx.beginPath();
        ctx.arc(e.x * T + T / 2, e.y * T + T / 2, 6 + k * 2.4 * T, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0,255,255,' + (1 - k).toFixed(3) + ')';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      // ---- ghosts ----
      const pp0 = game.player.pos();
      const hell = game.difficulty === 'hell';
      for (const gf of game.ghosts) {
        const p = gf.mover.pos();
        drawGhost(ctx, gf, p.x * T + T / 2, p.y * T + T / 2, time, pp0, hell);
      }

      // ---- projectiles (Sniper's darts) ----
      for (const p of game.projectiles) {
        const px = p.x * T + T / 2, py = p.y * T + T / 2;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.fillStyle = p.color;
        ctx.fillRect(-6, -2.5, 12, 5);
        ctx.restore();
      }

      // ---- player ----
      if (game.state !== 'dying' || game.stateTime < C.DEATH_TIME - 0.35) {
        const p = game.player.pos();
        drawPlayer(ctx, game, p.x * T + T / 2, p.y * T + T / 2, time);
      }

      // ---- particles ----
      for (const p of game.particles) {
        const k = 1 - p.t / p.dur;
        ctx.globalAlpha = Math.max(0, k);
        ctx.beginPath();
        ctx.arc(p.x * T + T / 2, p.y * T + T / 2, p.size * k + 0.5, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // ---- score popups ----
      for (const p of game.popups) {
        const k = p.t / p.dur;
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = '#7df9ff';
        ctx.font = 'bold 12px "Courier New", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(p.text, p.x * T + T / 2, p.y * T - 4 - k * 14);
      }
      ctx.globalAlpha = 1;

      // ---- ability name callouts ----
      for (const e of game.effects) {
        if (e.type !== 'name') continue;
        const k = e.t / e.dur;
        ctx.globalAlpha = Math.min(1, 2 * (1 - k));
        ctx.fillStyle = e.color;
        ctx.font = 'bold 11px "Courier New", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('! ' + e.text + ' !', e.x * T + T / 2, e.y * T - 14 - k * 12);
      }
      ctx.globalAlpha = 1;

      // ---- fright timer bar ----
      if (game.frightTime > 0 && game.frightMax > 0) {
        const w = (C.W - 24) * (game.frightTime / game.frightMax);
        ctx.fillStyle = 'rgba(255,210,63,0.9)';
        ctx.fillRect(12, C.H - 7, w, 3);
      }

      // ---- state texts ----
      ctx.textAlign = 'center';
      if (game.state === 'ready') {
        ctx.fillStyle = '#ffd23f';
        ctx.font = 'bold 20px "Courier New", monospace';
        ctx.fillText('READY!', C.W / 2, (maze.tunnelRow + 1.5) * T);
      }
      if (game.state === 'levelclear') {
        const a = 0.28 * Math.abs(Math.sin(game.stateTime * 6));
        ctx.fillStyle = 'rgba(120,170,255,' + a.toFixed(3) + ')';
        ctx.fillRect(0, 0, C.W, C.H);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 20px "Courier New", monospace';
        ctx.fillText('LEVEL CLEAR!', C.W / 2, (maze.tunnelRow + 1.5) * T);
      }
    }
  };

  // Classic-style fruit, drawn as small vector art (no asset files).
  function drawFruit(ctx, id, x, y) {
    ctx.save();
    ctx.translate(x, y);
    switch (id) {
      case 'cherry':
        ctx.strokeStyle = '#3a9e3a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-3, 2); ctx.quadraticCurveTo(-1, -5, 2, -7);
        ctx.moveTo(3, 1); ctx.quadraticCurveTo(3, -5, 2, -7);
        ctx.stroke();
        ctx.fillStyle = '#e02020';
        ctx.beginPath(); ctx.arc(-3, 3, 4, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(3, 2, 4, 0, Math.PI * 2); ctx.fill();
        break;
      case 'strawberry':
        ctx.fillStyle = '#e0283a';
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.quadraticCurveTo(7, -4, 5, 3);
        ctx.quadraticCurveTo(3, 8, 0, 9);
        ctx.quadraticCurveTo(-3, 8, -5, 3);
        ctx.quadraticCurveTo(-7, -4, 0, -6);
        ctx.fill();
        ctx.fillStyle = '#3a9e3a';
        ctx.fillRect(-3, -8, 6, 2.5);
        ctx.fillStyle = '#ffe600';
        for (const s of [[-2, 1], [2, 1], [0, 4], [-2, 6], [2, 6]]) {
          ctx.fillRect(s[0] - 0.6, s[1] - 0.6, 1.2, 1.2);
        }
        break;
      case 'orange':
        ctx.fillStyle = '#ff8c1a';
        ctx.beginPath(); ctx.arc(0, 1, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3a9e3a';
        ctx.beginPath(); ctx.ellipse(0, -6, 2.5, 1.4, 0, 0, Math.PI * 2); ctx.fill();
        break;
      case 'apple':
        ctx.fillStyle = '#e02020';
        ctx.beginPath(); ctx.arc(-2.5, 2, 5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(2.5, 2, 5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#6b4226';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, -3); ctx.lineTo(1, -8); ctx.stroke();
        ctx.fillStyle = '#3a9e3a';
        ctx.beginPath(); ctx.ellipse(3, -6, 2.5, 1.3, -0.5, 0, Math.PI * 2); ctx.fill();
        break;
      case 'melon':
        ctx.fillStyle = '#7ec850';
        ctx.beginPath(); ctx.arc(0, 1, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#3f7a2a';
        ctx.lineWidth = 1.2;
        for (const s of [-1, 0, 1]) {
          ctx.beginPath();
          ctx.moveTo(s * 3.5, -6);
          ctx.quadraticCurveTo(s * 4.5, 1, s * 3.5, 8);
          ctx.stroke();
        }
        break;
      case 'galaxian':
        ctx.fillStyle = '#9b59ff';
        ctx.beginPath(); ctx.ellipse(0, 0, 8, 5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffe600';
        ctx.beginPath(); ctx.arc(-2.5, -1, 1.6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(2.5, -1, 1.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#9b59ff';
        ctx.fillRect(-1.5, 2, 3, 3);
        break;
      case 'bell':
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath();
        ctx.moveTo(-6, 5);
        ctx.quadraticCurveTo(-6, -6, 0, -7);
        ctx.quadraticCurveTo(6, -6, 6, 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(-7, 5, 14, 2.5);
        ctx.fillStyle = '#b8860b';
        ctx.beginPath(); ctx.arc(0, 9, 1.8, 0, Math.PI * 2); ctx.fill();
        break;
      case 'key':
        ctx.fillStyle = '#cfd4e8';
        ctx.beginPath(); ctx.arc(0, -4, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#05060f';
        ctx.beginPath(); ctx.arc(0, -4, 1.8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#cfd4e8';
        ctx.fillRect(-1.2, -1, 2.4, 10);
        ctx.fillRect(0, 5, 3.5, 2);
        ctx.fillRect(0, 8, 2.5, 2);
        break;
    }
    ctx.restore();
  }

  // Draw the player at (x, y). `game` supplies the skin, difficulty and the
  // player's facing/mouth state.
  function drawPlayer(ctx, game, x, y, time) {
    const pm = game.player.mover;
    let mouth;
    if (game.state === 'dying') {
      const k = U.clamp(game.stateTime / (C.DEATH_TIME - 0.35), 0, 1);
      mouth = U.lerp(0.3, 1.0, k) * Math.PI;
    } else if (!pm.stopped && pm.speed > 0) {
      mouth = 0.3 * Math.PI * (0.35 + 0.65 * Math.abs(Math.sin(time * 9)));
    } else {
      mouth = 0.14 * Math.PI * (0.6 + 0.4 * Math.sin(time * 4));
    }
    drawPlayerSprite(ctx, game.skin, game.difficulty === 'hell', time, game.player.face, mouth, x, y);
  }

  // The shared sprite. Everything is drawn in a local frame (front = +x, the
  // mouth wedge centred on angle 0, "up" = -y). `isHell` drives the red body
  // and the skin's Hell colour variants. When facing left we MIRROR the sprite
  // (flip horizontally) instead of rotating it, so the face/cap read correctly
  // rather than appearing upside down; the mouth still points along `face`.
  function drawPlayerSprite(ctx, skin, isHell, time, face, mouth, x, y) {
    const r = 9.5;
    ctx.save();
    ctx.translate(x, y);
    const mirrored = Math.cos(face) < 0;
    if (mirrored) ctx.scale(-1, 1);
    ctx.rotate(mirrored ? (Math.PI - face) : face);
    // Body: the classic wedge. Hell: red (the Charger's red, matching the HUD).
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, mouth, -mouth + Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = isHell ? '#ff0000' : '#ffe600';
    ctx.fill();

    if (skin === 'msspacman') drawMsPacman(ctx, isHell, mouth);
    else if (skin === 'pacmanjr') drawPacmanJr(ctx, isHell, time);

    ctx.restore();
  }

  // Ms. Pac-Man: an eye (upper-front), a mole below the eye/mouth, red
  // lipstick on the lower lip (it moves with the mouth), and a red bowtie at
  // the upper-back (top-left). On Hell the lipstick and bowtie turn blue
  // (the body is already red).
  function drawMsPacman(ctx, isHell, mouth) {
    const accent = isHell ? '#1e6bff' : '#e0102a';
    const r = 9.5;
    // Eye (upper-front, on the body).
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(1.5, -5, 2.5, 3.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#10124a';
    ctx.beginPath(); ctx.arc(2.2, -4.7, 1.4, 0, Math.PI * 2); ctx.fill();
    // Mole: a small dot below the eye / beside the mouth (toward the left).
    ctx.fillStyle = '#10124a';
    ctx.beginPath(); ctx.arc(0, 2.5, 0.9, 0, Math.PI * 2); ctx.fill();
    // Lipstick on BOTH lips. Each is centred one half-length (2.0) inward from
    // the mouth corner, so its outer tip lands exactly on the corner and it
    // never extends past the mouth; it moves with the mouth as it opens/closes.
    const lipR = r - 2.0;
    const topLip = { x: lipR * Math.cos(mouth), y: -lipR * Math.sin(mouth) };
    const botLip = { x: lipR * Math.cos(mouth), y: lipR * Math.sin(mouth) };
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(topLip.x, topLip.y, 2.0, 0.55, -mouth, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(botLip.x, botLip.y, 2.0, 0.55, mouth, 0, Math.PI * 2);
    ctx.fill();
    // Bowtie: two wings meeting at a knot, at the upper-back (top-left),
    // rotated 45 degrees to the left.
    ctx.save();
    ctx.translate(-5.5, -5);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(-3.5, -2.4); ctx.lineTo(-3.5, 2.4); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(3.5, -2.4); ctx.lineTo(3.5, 2.4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, 1.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // Pac-Man Jr: an eye (upper-front) plus a propeller hat. The cap is a
  // striped band (alternating red/blue) that sits on the upper-back of the
  // head, centred on the head so it follows the curve; it has a solid top
  // (red normally, blue on Hell) and a spinning two-blade propeller above it.
  function drawPacmanJr(ctx, isHell, time) {
    // Eye (upper-front, on the body).
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(1.5, -5, 2.5, 3.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#10124a';
    ctx.beginPath(); ctx.arc(2.2, -4.7, 1.4, 0, Math.PI * 2); ctx.fill();

    // Cap: a striped annular band on the upper-back of the head, following the
    // head's curve (centred on the head centre, so it "fits" the head).
    const capR = 10.5, innerR = 6;
    const a0 = 185 * Math.PI / 180, a1 = 280 * Math.PI / 180;
    const stripes = 6;
    for (let i = 0; i < stripes; i++) {
      const s0 = a0 + (i / stripes) * (a1 - a0);
      const s1 = a0 + ((i + 1) / stripes) * (a1 - a0);
      ctx.beginPath();
      ctx.arc(0, 0, capR, s0, s1);
      ctx.arc(0, 0, innerR, s1, s0, true);
      ctx.closePath();
      ctx.fillStyle = (i % 2 === 0) ? '#e0102a' : '#1e6bff';
      ctx.fill();
    }

    // Solid top + propeller: higher up and toward the back of the cap.
    const topColor = isHell ? '#1e6bff' : '#e0102a';
    const hubAng = 232.5 * Math.PI / 180;
    const hubX = Math.cos(hubAng) * 12.5;
    const hubY = Math.sin(hubAng) * 12.5;
    // Stem from the cap up to the propeller hub.
    ctx.strokeStyle = topColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(hubAng) * 10.5, Math.sin(hubAng) * 10.5);
    ctx.lineTo(hubX, hubY);
    ctx.stroke();
    // Solid top disc (red normally, blue on Hell).
    ctx.fillStyle = topColor;
    ctx.beginPath(); ctx.arc(hubX, hubY, 2.2, 0, Math.PI * 2); ctx.fill();
    // Spinning two-blade propeller.
    const spin = time * 14;
    for (const s of [0, Math.PI]) {
      const a = spin + s;
      const bx = hubX + Math.cos(a) * 3.5;
      const by = hubY + Math.sin(a) * 3.5 * 0.4;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.5, 1.3, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#cfd4e8';
      ctx.fill();
      ctx.restore();
    }
    // Hub button.
    ctx.fillStyle = '#10124a';
    ctx.beginPath(); ctx.arc(hubX, hubY, 1.1, 0, Math.PI * 2); ctx.fill();
  }

  function drawGhost(ctx, g, x, y, time, pp, hell) {
    const ST = P2.ghost.ST;
    const m = g.mover;
    const abs = [];
    if (g.ability) abs.push(g.ability);
    if (g.ability2) abs.push(g.ability2);
    const eyesOnly = g.state === ST.EYES;
    const fright = g.state === ST.FRIGHTENED;
    const dx = m.dir.x || 1, dy = m.dir.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const ox = (dx / len) * 2, oy = (dy / len) * 2;
    const r = 9.5;

    if (eyesOnly) {
      // Hell's eyes are black with a body-coloured iris.
      if (hell) drawEyes(ctx, x, y, ox, oy, g.def.color, '#000000');
      else drawEyes(ctx, x, y, ox, oy, '#9bf6ff');
      return;
    }

    let body = g.def.color;
    if (fright) body = (g.frightened < 2 && Math.floor(time * 4) % 2 === 0) ? '#ffffff' : '#2121ff';

    // redline afterglow (either of the ghost's powers)
    for (const a of abs) {
      if (a.id === 'redline' && a.active > 0) {
        const grad = ctx.createRadialGradient(x, y, 2, x, y, 16);
        grad.addColorStop(0, 'rgba(255,90,0,0.55)');
        grad.addColorStop(1, 'rgba(255,90,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, 16, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.save();
    for (const a of abs) {
      if (a.id === 'phantom' && a.active > 0) ctx.globalAlpha = 0.55 + 0.2 * Math.sin(time * 12);
      else if (a.id === 'cloak' && a.active > 0) {
        // Fades out as it closes in: fully invisible within CLOAK_RADIUS
        // tiles of the player, fully visible beyond CLOAK_FULL.
        const dist = Math.sqrt(U.dist2(x / T - 0.5, y / T - 0.5, pp.x, pp.y));
        ctx.globalAlpha = P2.abilities.cloakAlpha(dist);
      }
    }
    if (g.isClone) ctx.globalAlpha = 0.7 + 0.2 * Math.sin(time * 8 + g.wobble);

    ctx.beginPath();
    ctx.moveTo(x - r, y + r);
    ctx.lineTo(x - r, y - 1);
    ctx.arc(x, y - 1, r, Math.PI, 0);
    ctx.lineTo(x + r, y + r);
    const bw = (2 * r) / 3;
    const ph = Math.floor(time * 7 + g.wobble) % 2;
    for (let i = 0; i < 3; i++) {
      const x0 = x + r - i * bw;
      ctx.quadraticCurveTo(x0 - bw / 2, y + r + ((i + ph) % 2 === 0 ? -4.5 : 4.5), x0 - bw, y + r);
    }
    ctx.closePath();
    ctx.fillStyle = body;
    ctx.fill();

    if (fright) {
      // Hell's fright face keeps its black eyes (with a body-coloured iris).
      const eyeFill = hell ? '#000000' : '#ffffff';
      ctx.fillStyle = eyeFill;
      ctx.beginPath(); ctx.arc(x - 3.5, y - 3, 1.9, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 3.5, y - 3, 1.9, 0, Math.PI * 2); ctx.fill();
      if (hell) {
        ctx.fillStyle = body;
        ctx.beginPath(); ctx.arc(x - 3.5, y - 3, 0.9, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + 3.5, y - 3, 0.9, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x - 4.5, y + 3.5);
      for (let i = 0; i < 4; i++) {
        ctx.lineTo(x - 4.5 + (i + 0.5) * 2.25, y + 3.5 + (i % 2 === 0 ? -2 : 2));
      }
      ctx.lineTo(x + 4.5, y + 3.5);
      ctx.stroke();
    } else {
      if (hell) drawEyes(ctx, x, y, ox, oy, body, '#000000');
      else drawEyes(ctx, x, y, ox, oy, '#10124a');
    }
    ctx.restore();
  }

  // eyeball: the white of the eye (default #ffffff; Hell uses black).
  function drawEyes(ctx, x, y, ox, oy, pupil, eyeball) {
    ctx.fillStyle = eyeball || '#ffffff';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(x + s * 3.6 + ox, y - 2.5 + oy, 3, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = pupil;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(x + s * 3.6 + ox * 1.6, y - 2.5 + oy * 1.6, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  P2.renderer = R;
})(typeof window !== 'undefined' ? window : globalThis);