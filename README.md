# Tidebound — The Drowned Atlas

A roguelike deckbuilder for the desktop browser. You are **Maren Voss**,
cartographer-diver, descending a flooded trench-cathedral to chart the last
blank page of the atlas — twelve depths of branching chambers ending at
**The First Cartographer**, who drew the first map and never surfaced.

## Play

Open `game/index.html` in a desktop browser (or serve this folder with
`node serve.ts` and visit <http://localhost:8080>). No network, no build step.

- **Breath 🫧** is your energy: 3 per turn, draw 5 cards, discard the rest.
- Enemies telegraph **intents** — attacks with exact damage, blocks, buffs,
  venom and debuffs. Block resets each turn; Venom ignores it.
- Win combats to draft 1 of 3 cards (or skip: lean decks cycle faster).
  Elites drop **relics**. Air pockets heal or upgrade a card. The Shell
  Market sells cards, relics and card removal. Unknown chambers are fortune
  or teeth.
- 24 cards (all upgradeable), 8 relics, 11 creatures, 4 events, seeded runs
  with permadeath, run save/continue, WebAudio sound.
- Controls: click cards and targets, or keys **1–9** play a card, **A/B/C**
  pick a target, **E** ends the turn, **D** shows your deck, **Esc** closes.

## Structure

- `game/` — the playable game (`index.html`, `style.css`, `app.js`), static
  files only, all art is inline SVG/CSS, all sound is WebAudio.
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to `/output`
  and writes `dossier.json` via `vendor/makefun-game.ts` (from the kit).
- `screenshots/` — real renders via `?shot=start|combat|map|boss&seed=7`.

MIT licensed. Built for the make.fun roguelike deckbuilder bounty
(best-roguelike-deckbuilder-game-20261212-1600).
