# KEELWORLD

[![Make Minecraft entry](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/c/make-minecraft-01)
[![Rank in Make Minecraft](https://make.fun/badge/make-minecraft-01/ehzugzvn/minecraft-keelworld/rank.svg)](https://make.fun/c/make-minecraft-01)
[![Reward in Make Minecraft](https://make.fun/badge/make-minecraft-01/ehzugzvn/minecraft-keelworld/reward.svg)](https://make.fun/c/make-minecraft-01)

A voxel raft floating above the sea, and one bent rule: **gravity is local to the raft.**

Every block you place moves the island's centre of mass. The whole raft rolls toward that mass,
and "down" rolls with it — the horizon slides, your feet stay on the deck, and past **34&deg;** the
keel gives up and the world capsizes.

- **Goal:** build a 20-block tower at the centre of the raft.
- **Lose:** tilt past the capsize angle, or step off the edge.
- **Explore:** five buried charms sit along the rim. Break one for three heavy ballast blocks —
  ballast counters weight, but it is also the fastest way to roll the island over.

## Play

Open `game/index.html` in desktop Chrome. No build step, no network requests; three.js is vendored
under `game/vendor/`.

| Input | Action |
| --- | --- |
| WASD | walk |
| Space | hop |
| Mouse | look (click once to lock the pointer) |
| Left click | break block |
| Right click | place block |
| 1 / 2 | plank / ballast |
| R | restart |

## Files

- `game/` — static game: `index.html`, the single-file engine `src/main.js`, vendored `three.min.js`.
- `screenshots/` — four real Chromium renders (`?shot=start|build|tilt|win`), first by name is the cover.
- `shots.json` — the staged scene behind each screenshot.
- `main.ts` — copies `game/` and `screenshots/` to the output directory and writes `dossier.json`.
- `serve.ts` — `node serve.ts` to play locally on http://localhost:8080.
- `shots.mjs` — Playwright script that re-takes the screenshots at 1280x720.

## Hand in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed.
