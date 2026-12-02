# Box Builder

The Box Builder turns a spreadsheet of your game's contents into a playable table, and generates placeholder art for you. It defaults to **6 seats**: the hex map sits in the middle, the player areas are in two columns of three, the decks are above the map, and shared supplies and dice are below it.

Open it from the side panel (☰ on a phone): **Box Builder…**

## Workflow (works from a phone)

1. Make a Google Sheet with one tab per sheet listed below. **Download templates** in the builder gives you a CSV of each one with example rows.
2. Fill the tabs in from your own game materials. Keep the header row exactly as in the template.
3. Get each tab into the builder, either way:
   - **Paste:** in Google Sheets, select the tab's cells (header row included), copy, and paste into that sheet's box in the builder. Tab-separated paste works.
   - **Upload:** in Google Sheets, choose File → Download → CSV for each tab, then use **Upload .csv files**. A file named like `My Game - pieces.csv` goes to the **Pieces** sheet automatically.
4. Tap **Build & load table**.
   - If anything is wrong, you get a list like `Map row 12: unknown tile "rift"` to fix.
   - Your sheets are remembered in the browser between visits.
5. Optionally, **Download box (.zip)** to keep a copy, or to load it into the multiplayer server version with **Import box (.zip)…**.

## Sheets

Columns marked * are required. Colours are hex codes such as `#3366ff`.

| Sheet | Columns | Notes |
|---|---|---|
| **Seats** | id*, name, color* | Leave empty for 6 default seats. |
| **Tiles** | id*, name, color, notes, image | One row per kind of tile. The placeholder hex shows the name, with notes as small text underneath (planets, values, special rules…). |
| **Map** | tile*, q*, r*, rotation, locked | Where tiles start, in axial hex coordinates (`0,0` is the centre; see below). The same tile can be used more than once. If you leave it empty, every tile is laid out in a spiral. |
| **Pieces** | id*, name, code, shape, size, supply, scope, color | Units and tokens. `scope`: `player` (default) or `shared`. Each `player` piece gets a supply bag in every player area, and its pieces come out in that player's colour. `code` is the short text printed on the piece (for example `CR`). `supply` is how many each bag holds; leave it blank for unlimited. |
| **Counters** | id*, name, start, scope | Numbers with −/+ buttons. `player` counters (the default) appear in every player area. |
| **Cards** | deck*, name*, text, count, color, image | One row per card. Rows with the same deck name make one deck. `count` makes copies. |
| **Deck options** | deck*, back_color, layout, shuffled, face_up | Set `layout` to `spread` to lay a deck's cards out face up in a row instead of a stack. Use it for things like role cards or public objectives that players pick up and pass around. |
| **Dice** | faces*, count, color | Placed below the map. |

### Hex coordinates

Tiles are pointy-topped. From a tile at `q,r`, its six neighbours are:

```
        (q, r-1)   (q+1, r-1)
   (q-1, r)    (q, r)    (q+1, r)
        (q-1, r+1) (q, r+1)
```

So ring 1 around the centre is `1,-1  1,0  0,1  -1,1  -1,0  0,-1`, and ring 2 adds the 12 tiles at distance 2. A 6-player map with three rings uses everything with `max(|q|, |r|, |q+r|) ≤ 3`.

## Swapping in real art later

Any tile or card row can have an `image` column with a URL (`https://…`) or a path inside a box zip. To change art later without rebuilding, download the box zip, add your images, edit `box.json` (see [game-box-format.md](game-box-format.md)), and import the zip.
