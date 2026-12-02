# Box Builder

The Box Builder turns a spreadsheet of your game's contents into a playable table, and generates placeholder art for you. It defaults to **6 seats**.

## How the table is laid out

- **Main view: the map.** It has the decks above it and the role cards in a row below it, followed by the shared supplies and dice.
- **Player boards.** Each player's supply bags and counters live on their own board. Open the boards with the **Player boards** button; there's a tab for each player, and yours opens first.
- **Units tray.** The bottom tray has a **Units** tab with your supply. Tap a unit, then tap the map to place one at a time. The banner shows how many are left, and **Done** ends placing. Drag a piece back onto the tray to return it to its bag.
- **Role cards.** Long-press a card in the role row, or right-click it on desktop, and choose **Take**. The card moves next to your home system. The strip at the top of the map lists the players in turn order, lowest card number first, with the cards they hold. Tap an entry to jump to that player's cards. Use **Return to the row** to give a card back.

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
| **Seats** | id*, name, color*, home_q, home_r | Leave empty for 6 default seats. `home_q`/`home_r` set the hex of the seat's home system, and taken role cards sit beside it. Seats without a home are spread around the outer ring of the map. |
| **Tiles** | id*, name, color, notes, image | One row per kind of tile. The placeholder hex shows the name, with notes as small text underneath (planets, values, special rules…). |
| **Map** | tile*, q*, r*, rotation, locked | Where tiles start, in axial hex coordinates (`0,0` is the centre; see below). The same tile can be used more than once. If you leave it empty, every tile is laid out in a spiral. |
| **Pieces** | id*, name, code, shape, size, supply, scope, color | Units and tokens. `scope`: `player` (default) or `shared`. Each `player` piece gets a supply bag on every player board, and its pieces come out in that player's colour. `code` is the short text printed on the piece (for example `CR`). `supply` is how many each bag holds; leave it blank for unlimited. |
| **Counters** | id*, name, start, scope | Numbers with −/+ buttons. `player` counters (the default) appear on every player board. |
| **Cards** | deck*, name*, text, count, color, image, order | One row per card. Rows with the same deck name make one deck. `count` makes copies. `order` is the turn-order number for role cards. |
| **Deck options** | deck*, back_color, layout, shuffled, face_up | `layout` can be:<br>• `deck` (default): a stack.<br>• `spread`: cards laid out face up in a row, e.g. public objectives.<br>• `roles`: a face-up row below the map whose cards players take to their home system. These drive the turn-order strip. |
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
