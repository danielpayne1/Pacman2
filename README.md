# PACMAN 2

A browser remake of Pac-Man with **randomly generated mazes** and **ghosts with
unique powers**. Built with vanilla HTML, CSS, and JavaScript — no dependencies,
no build step, no asset files (all audio is synthesized at runtime).

## Run

Open `index.html` in any modern browser, or serve the folder:

```
npx serve .
# or
python -m http.server 8000
```

## Controls

| Key | Action |
|---|---|
| Arrows / WASD | Move |
| Enter | Start / return to title |
| P | Pause |
| M | Mute |
| Left / Right (title) | Cycle difficulty |

Direction input is buffered for a short window (~0.5 s), so a turn can be
pre-pressed just before a junction; a stale tap expires instead of firing as a
surprise turn later. Pressing the opposite direction reverses instantly, even
mid-corridor. If you walk into a dead end you stop — press the reverse key to
back out (no auto-bouncing off walls).

## Gameplay

Classic Pac-Man rules: eat the pellets, clear the maze to advance. Each level is
a fresh randomly generated maze (the seed is shown in the HUD — the same seed
always produces the same maze), and a **random four of the eight ghosts** are
picked for that level (also deterministic per seed — the bottom bar shows who
is roaming and what their power is). Eating one of the four power pellets turns
the roaming ghosts frightened; eat them for points, and they return to the
house as eyes. High scores are saved separately for each difficulty
(Easy / Medium / Hard / Hell) in the browser's localStorage — the HUD's
`HI SCORE` always shows the record for the selected difficulty.

### The maze

- 21×23 tile grid, generated per level from a seed.
- Recursive backtracker (perfect maze) + **braiding** (random walls removed to
  create loops, so it plays like Pac-Man rather than a textbook maze).
- **Dead ends are removed** so the maze has no pockets (the alcove around the
  ghost house is deliberate and kept).
- A **full-width tunnel row** with wrap-around at both ends.
- A ghost house with a door; four power pellets, one in each corner region.
- Each level also gets a **colour scheme**: a complementary maze/pellet pair
  (e.g. blue maze with pink pellets, white maze with green pellets, yellow
  maze with red pellets) picked deterministically from the level seed. The
  classic blue/pink look is one of the ten options, and consecutive levels
  never repeat the same scheme.
- Every generated maze is validated: all pellets reachable from the player
  start (BFS with tunnel wrap), otherwise the seed is retried.

### The ghosts

Each level fields a random four of these eight (one of them starts outside the
house, like the classic Pinky):

| Ghost | Power | Effect |
|---|---|---|
| **Charger** (red) | Redline | Periodically dashes at 1.5× speed |
| **Stalker** (pink) | Phantom | Phases straight through walls |
| **Blinker** (cyan) | Blink | Teleports next to you when you get close |
| **Wanderer** (orange) | Slow Field | Plants a slowing zone where you stand |
| **Cloaker** (green) | Cloak | Fades to invisible as it closes in (fully invisible within ~4.5 tiles) |
| **Sniper** (purple) | Blast | Fires a dart at you (it phases through walls; a power pellet clears it) |
| **Twin** (magenta) | Twin | Spawns a temporary decoy that runs the opposite way |
| **Warden** (white) | Bulwark | Immune to power pellets (a passive power) |

Ghosts follow the classic personalities (Charger targets 4 tiles ahead of you,
Stalker targets you, Blinker mirrors you across the Stalker when it is in the
lineup, Wanderer and Warden patrol their corner until you get close, Cloaker
chases you directly, Sniper ambushes from behind, Twin targets 2 tiles ahead
while its decoy targets the opposite side), cycle between scatter and chase,
and are frightened / eaten / returned to the house just like in the original.
Eaten clones simply vanish — they have no eyes to send home.

### Difficulties

Pick a difficulty on the title screen (LEFT/RIGHT to cycle, or click a button).
It applies from the next level on — the level in play keeps its settings. Each
difficulty scales the ghost powers (cooldowns, durations, and individual
parameters); **Hell** additionally gives every ghost a **second random power**,
renders its eyes black with a body-coloured iris, and turns Pac-Man and the
HUD values (Score, Hi Score, Level, Seed, Diff) red.

| Difficulty | Cooldowns | Durations | Notes |
|---|---|---|---|
| **Easy** | ×1.6 (slower) | ×0.75 (shorter) | Redline 1.35×; smaller blink / slow field / blast |
| **Medium** | ×1.0 (base) | ×1.0 (base) | The reference balance |
| **Hard** | ×0.6 (faster) | ×1.3 (longer) | Redline 1.75×; bigger blink / slow field / blast |
| **Hell** | ×0.6 (faster) | ×1.3 (longer) | Hard's numbers, **plus** a second power on every ghost, black eyes, and a red Pac-Man / red HUD |

The choice is shown in the HUD (`DIFF`) and the title screen highlights the
active button.

## Audio

All sound effects and the background music are synthesized in real time with
the Web Audio API (`js/audio.js`) — there are no audio files.

## Architecture

| File | Role |
|---|---|
| `index.html` | Page, HUD, screens, script load order |
| `css/style.css` | Layout, HUD, title / game-over / pause screens |
| `js/config.js` | Tunables: grid size, speeds, timings, ghost definitions |
| `js/utils.js` | Seeded PRNG (mulberry32) and math helpers |
| `js/maze.js` | Maze generation, dead-end removal, walkability (tunnel wrap, house, door, wall) |
| `js/pathfind.js` | BFS pathfinding: first step toward a target, nearest open tile, target normalization |
| `js/entity.js` | Segment-based tile-grid mover (shared by player and ghosts) |
| `js/player.js` | Player controller (input queue, eating) |
| `js/ghost.js` | Ghost state machine: house, leaving, roaming, frightened, eyes, returning |
| `js/abilities.js` | The eight ghost powers (redline, phantom, blink, slow field, cloak, blast, twin, bulwark) |
| `js/audio.js` | Web Audio SFX + generated BGM, mute |
| `js/input.js` | Keyboard handling |
| `js/renderer.js` | Canvas rendering: maze, entities, effects, particles, popups |
| `js/ui.js` | HUD updates, title / game-over / pause screens |
| `js/main.js` | Game loop, mode cycle, collisions, scoring, level flow |

## Tests

```
node test-maze.js
```
Generates 100 seeded mazes and validates structure (house, door, player start,
full tunnel row), pellets, power pellets, reachability, **no dead ends outside
the house zone**, and determinism.

```
node test-headless.js
```
Headless logic test: ghost-pool sanity (8 unique ghosts, valid named abilities,
deterministic 4-ghost lineups), a 240-second simulated run (bot player, the
level's random four ghosts) checking position validity, no stuck ghosts, house
exits, pellet eating, ability triggers, projectile behaviour, tunnel usage, and
score — plus deterministic scenarios: power pellet → eat a frightened ghost →
eyes return to the house, tunnel wrap in both directions, and the new powers
(blast dart aim/speed, twin clone spawn + opposite heading + expiry, bulwark
immunity, cloak activation + distance-based fade).

```
node test-ui.js
```
Headless test for the per-difficulty high scores (with a stubbed DOM +
localStorage): per-difficulty records, persistence, no-overwrite by lower
scores, the HUD / game-over values following the selected difficulty, and
migration of the legacy single high score into Medium.
