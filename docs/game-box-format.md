# Game box format

A **game box** is a `.zip` (or folder) that holds a `box.json` manifest and the images it refers to. The host imports it from the side panel, and the server checks it and builds the starting table.

```
my-game.zip
├── box.json
└── img/
    ├── card-back.png
    ├── tiles/home.png
    └── ...
```

`box.json` can sit at the root of the zip or inside a single top-level folder. Image paths are relative to `box.json`. They can also be full `https://` URLs or `data:` URLs. PNG, JPEG, WebP, GIF and SVG are all supported.

[`examples/demo-box/`](../examples/demo-box) is a complete working example. To try your own folder quickly, zip it and use **Import box (.zip)…**.

If the box has problems, the import shows the errors with their path, for example `setup.12: unknown template "fightr"`. It also lists any images the box references but doesn't contain.

## Top level

| Field       | Type                         | Notes |
|-------------|------------------------------|-------|
| `name`      | string                       | Shown in the side panel. |
| `seats`     | `{ id, name, color }[]`      | 1–12 player seats. `color` is a hex string (`#rrggbb`). Each seat has its own private hand. |
| `grid`      | `{ size, orientation?, originX?, originY? }` | Optional hex grid. `size` is the centre-to-corner radius. `orientation` is `"pointy"` (default) or `"flat"`. Tiles with `snap: true` snap to it. |
| `templates` | `{ [id]: Template }`         | Reusable piece definitions: tiles, tokens, dice and counters. |
| `decks`     | `{ [id]: Deck }`             | Card sets. |
| `setup`     | `SetupEntry[]`               | What is on the table at the start. |

Ids may use letters, digits, `_`, `.` and `-`.

## Templates

Every template has a `kind`. Every template can also take the optional fields `label`, `owner` (a seat id), `rotation` (degrees) and `locked`.

| kind      | Fields |
|-----------|--------|
| `tile`    | `shape` (`"hex"`/`"square"`), `size`, `image`, `color`, `snap` (default `true`) |
| `token`   | `shape` (`"circle"`/`"square"`), `size`, `image`, `color`, `count` (stack size, shown as ×N) |
| `die`     | `faces` (2–100), `value`, `size`, `color` |
| `counter` | `value`, `color` |

A token that has an `image` is tinted with its `color`, or with its owner's seat colour if it has no `color`. To get one piece in every player's colour, draw it in white.

## Decks

```json
"actions": {
  "name": "Action deck",
  "back": "img/action-back.png",
  "w": 100, "h": 140,
  "cards": [
    { "name": "Card name", "text": "Rules text…", "front": "img/actions/001.png", "count": 2 }
  ]
}
```

Each card can have:
- `front`: an image for the card face. If there is no `front`, the card is drawn with its `name` and `text` on a `color` background, which is handy while you're prototyping.
- `count`: how many copies of the card the deck contains.

The `name` and `text` also show up in hover tooltips and the log.

## Setup entries

Each entry is positioned with either `x`/`y` (table pixels) or `q`/`r`. The `q`/`r` form uses axial hex coordinates and needs a `grid`. `0,0` is the middle of the table.

| type    | Fields |
|---------|--------|
| `piece` | `template`, plus overrides: `label`, `owner`, `rotation`, `locked`, `count`, `value` |
| `deck`  | `deck`, `faceUp` (default `false`), `shuffled` (default `true`), `label`, `locked` |
| `bag`   | `template`, `remaining` (omit or `null` for unlimited), `owner`, `label`, `size`, `color`, `image`, `locked` (default `true`) |
| `zone`  | `w`, `h`, `color`, `image`, `label`, `owner`, `locked` (default `true`). Zones are drawn underneath everything else, which suits player boards and discard areas. |

Pieces that come out of a bag take the bag's `owner`. Dropping a piece back onto a bag returns it to the bag.

## Tips

- Lock things that shouldn't move, such as the map or player boards (`"locked": true`). Dragging a locked piece pans the view instead, so it can't be knocked out of place.
- You can unlock anything later from the right-click menu.
- Card images look best at about 2–3× their on-table size. For example, 250×350 px for a 100×140 card.
