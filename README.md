# Tabletop

A browser-based virtual tabletop for playing board games with friends. Everyone joins a private room with a code. You move pieces, draw and play cards, roll dice and track counters on a shared 2D table, and all changes appear for everyone live. The table has no rules engine, so it works like a real tabletop: the players decide what is legal.

Build your own game's table from a spreadsheet with the **Box Builder**, which generates placeholder art and defaults to 6 players. See [docs/box-builder.md](docs/box-builder.md).

Games come as **game boxes**: a `box.json` plus images, zipped. See [docs/game-box-format.md](docs/game-box-format.md) for the format. The repo includes an original demo box in [examples/demo-box](examples/demo-box).

## Running it

Requires Node 20 or later.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173, enter a name and click **Create a new room**. Send friends the invite link from the side panel. The host can then **Load demo box** or **Import box (.zip)…**.

To run it for real (one process serving the built client and the server on port 8787):

```bash
npm run build && npm start
```

To play across the internet, run it on a machine your friends can reach, for example a small VPS behind HTTPS. Rooms autosave to `data/` and reload when someone rejoins with the code.

## Try it on any device (GitHub Pages)

Every push to `main` publishes a server-less version to GitHub Pages: https://daelyn-arch.github.io/game-simulator/

It runs entirely in the browser on one device:
- **Pass-and-play.** Switch seats from the ☰ panel. A player's hand stays hidden until they tap to reveal it.
- **Saves itself.** The table is kept in the browser, and you can still import boxes (.zip) and download saves.
- **Touch controls:**
  - drag with one finger, pinch to zoom
  - long-press a piece for its options
  - double-tap a deck to draw or a die to roll
  - tap a hand card to play it

You can also run the local mode from the normal app with `?local=1`, or with the **Try it on this device** button in the lobby.

```bash
BASE_PATH=/game-simulator/ npm run build:pages && npm run e2e:phone
```

That command builds the Pages version and tests it on an emulated phone.

## Features

- **Private rooms**: 6-character codes and invite links. Reconnecting puts you back in your seat.
- **Hidden information is kept on the server**:
  - Deck order is never sent to clients.
  - Face-down cards carry no identity.
  - Other players' hands show only as counts.
  - Shuffles give cards fresh ids, so a card can't be tracked through a shuffle.
- **Pieces**:
  - hex or square tiles that snap to the grid
  - tokens with stack counts and owner colours
  - cards and decks: draw, deal, shuffle, peek, flip, gather into piles
  - dice
  - counters
  - zones (player areas)
  - bags (supply piles you drag pieces from)
- **Controls**:
  - drag to move, Shift+drag to box-select
  - right-click menus
  - hotkeys (F flip, Q/E rotate, R roll, S shuffle, D draw, H to hand, Z preview, P ping, Ctrl+Z undo)
  - minimap and zoom
- **Hand tray**: drag cards from your hand onto the table, or table cards into your hand.
- **Log**: an action log shows who did what.
- **Undo**: the last 50 changes can be undone.
- **Saves**: download a full save (including the box images) and load it later.

## Project layout

```
packages/shared   Table model, actions, reducer, redaction, box manifest schema (zod)
packages/server   Node HTTP + WebSocket server: rooms, box import, saves, autosave
packages/client   React UI + PixiJS canvas
examples/demo-box Original sample game box
e2e/smoke.mjs     Two-browser end-to-end test
```

The server is authoritative. Clients send actions such as `move`, `draw` and `flip`. The shared reducer (`packages/shared/src/reducer.ts`) applies each action, and every player then receives a view redacted for their seat (`redact.ts`).

## Tests

```bash
npm test
```

This runs the unit tests: the reducer, redaction, manifest validation, rooms and persistence.

```bash
npm run typecheck
```

```bash
npm run build && npm run e2e
```

The last command runs a two-browser end-to-end test with Playwright.
