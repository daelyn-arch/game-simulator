// Phone test of the server-less GitHub Pages build, using real touch events.
// Usage: BASE_PATH=/game-simulator/ npm run build:pages && npm run e2e:phone
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'packages/client/dist-pages');
const BASE = process.env.BASE_PATH ?? '/game-simulator/';
const shots = process.env.SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith(BASE)) return res.writeHead(404).end();
  p = p.slice(BASE.length) || 'index.html';
  try {
    const data = await readFile(path.join(dist, p));
    res.writeHead(200, { 'content-type': types[path.extname(p)] ?? 'application/octet-stream' }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(8798, r));
const URL_ = `http://localhost:8798${BASE}`;

const state = (page) => page.evaluate(() => window.__tabletop.client.state);
async function until(page, fn, label, timeout = 6000) {
  const end = Date.now() + timeout;
  for (;;) {
    const s = await state(page);
    if (s?.view && (await fn(s))) return s;
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${label}`);
    await page.waitForTimeout(50);
  }
}
const toClient = (page, x, y) => page.evaluate(([x, y]) => window.__tabletop.renderer.worldToClient(x, y), [x, y]);
const snap = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });

const browser = await chromium.launch();
let failed = false;
try {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { failed = true; console.error('page error:', e); });
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, points) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  async function touchDrag(from, to, steps = 8) {
    await touch('touchStart', [[from.x, from.y]]);
    for (let i = 1; i <= steps; i++)
      await touch('touchMove', [[from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps]]);
    await touch('touchEnd', []);
  }
  async function tap(p) {
    await touch('touchStart', [[p.x, p.y]]);
    await touch('touchEnd', []);
  }

  await page.goto(URL_);
  const s0 = await until(page, (s) => Object.keys(s.view.objects).length > 20, 'demo table loaded');
  assert.equal(s0.mode, 'local');
  await page.waitForFunction(() => window.__tabletop.renderer);
  await page.waitForTimeout(500);
  console.log('✓ loads with no server, demo table ready');
  await snap(page, 'phone-1-start');

  // Drag a tile with one finger.
  const objs = Object.values(s0.view.objects);
  const tile = objs.find((o) => o.kind === 'tile' && o.label === 'Core');
  const from = await toClient(page, tile.x, tile.y);
  const target = await toClient(page, tile.x + 70 * Math.sqrt(3), tile.y);
  await touchDrag(from, { x: target.x + 3, y: target.y + 2 });
  const s1 = await until(page, (s) => s.view.objects[tile.id].x !== tile.x, 'tile moved by touch');
  assert.ok(Math.abs(s1.view.objects[tile.id].x - 70 * Math.sqrt(3)) < 0.01, 'tile snapped');
  console.log('✓ one-finger drag moves and snaps a tile');

  // Long-press the Events deck to open its menu, then draw.
  const deck = objs.find((o) => o.kind === 'deck' && o.name === 'Events');
  const dp = await toClient(page, deck.x, deck.y);
  await touch('touchStart', [[dp.x, dp.y]]);
  await page.waitForTimeout(650);
  await touch('touchEnd', []);
  await page.locator('.context-menu').waitFor();
  await page.waitForTimeout(450);
  await snap(page, 'phone-2-menu');
  await page.getByRole('menuitem', { name: /Draw 1 to hand/ }).tap();
  await until(page, (s) => s.view.hand.length === 1, 'drew a card');
  await page.getByTestId('hand-card').first().waitFor();
  console.log('✓ long-press opens the menu; drew a card');

  // Double-tap a die to roll it.
  const die = objs.find((o) => o.kind === 'die');
  const diep = await toClient(page, die.x, die.y);
  await tap(diep);
  await page.waitForTimeout(80);
  await tap(diep);
  await until(page, (s) => s.view.log.some((l) => /rolled/.test(l.text)), 'die rolled');
  console.log('✓ double-tap rolls a die');

  // Tapping a piece shows the action bar.
  await page.getByTestId('action-bar').waitFor();
  console.log('✓ action bar appears for the selection');

  // Pinch to zoom.
  const before = (await page.evaluate(() => window.__tabletop.renderer.camera)).scale;
  const c = { x: 195, y: 300 };
  await touch('touchStart', [[c.x - 30, c.y], [c.x + 30, c.y]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[c.x - 30 - i * 10, c.y], [c.x + 30 + i * 10, c.y]]);
  await touch('touchEnd', []);
  const after = (await page.evaluate(() => window.__tabletop.renderer.camera)).scale;
  assert.ok(after > before * 1.5, `pinch zoomed (${before} -> ${after})`);
  console.log('✓ pinch zooms in');

  // Pass-and-play: switch to another seat and back; hand is covered until revealed.
  await page.getByRole('button', { name: 'Open panel' }).tap();
  await page.getByTestId('sit-teal').tap();
  await until(page, (s) => s.view.hand.length === 0 && s.players[0].seat === 'teal', 'switched to teal');
  await page.getByTestId('sit-amber').tap();
  await until(page, (s) => s.players[0].seat === 'amber', 'switched back to amber');
  await page.getByRole('button', { name: 'Close panel' }).tap();
  await page.getByTestId('reveal-hand').waitFor();
  assert.equal(await page.getByTestId('hand-card').count(), 0, 'hand hidden until revealed');
  await snap(page, 'phone-3-covered');
  await page.getByTestId('reveal-hand').tap();
  await page.getByTestId('hand-card').first().waitFor();
  console.log('✓ seat switching hides the hand until revealed');

  // Survives a reload.
  await page.reload();
  await until(page, (s) => s.view.hand.length === 1 && s.view.objects[tile.id]?.x === s1.view.objects[tile.id].x, 'state restored after reload');
  console.log('✓ table is kept after reloading the page');
  await page.waitForTimeout(400);
  await snap(page, 'phone-4-reloaded');

  // Box Builder: fill every sheet with the examples and build a 6-player table.
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Open panel' }).tap();
  await page.getByTestId('open-builder').tap();
  await page.getByRole('button', { name: 'Fill all with examples' }).tap();
  await snap(page, 'phone-5-builder');
  await page.getByTestId('build-load').tap();
  const built = await until(page, (s) => s.view.boxName === 'Example', 'built box loaded');
  const kinds = (k) => Object.values(built.view.objects).filter((o) => o.kind === k).length;
  assert.equal(built.view.seats.length, 6);
  assert.equal(kinds('zone'), 6);
  assert.equal(kinds('bag'), 31);
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__tabletop.renderer.fit());
  await page.waitForTimeout(200);
  await snap(page, 'phone-6-built');
  console.log('✓ Box Builder builds a 6-player table from the example sheets');

  // The main view shows only the map side of the table.
  const onMain = await page.evaluate(() => window.__tabletop.renderer.objects().filter((o) => o.board).length);
  assert.equal(onMain, 0, 'no player-board objects on the main map');
  console.log('✓ main view shows only the map (player boards are separate)');

  // Units tray: pick a unit, tap the map to place it.
  await page.getByTestId('units-tab').tap();
  await page.getByTestId('unit-chip').first().tap();
  await page.getByTestId('placing-banner').waitFor();
  const hub = Object.values(built.view.objects).find((o) => o.kind === 'tile' && o.label === 'The Hub');
  const hp = await toClient(page, hub.x, hub.y);
  await tap(hp);
  const placed = await until(page, (s) => Object.values(s.view.objects).some((o) => o.kind === 'token' && o.owner === 'red' && !o.board), 'unit placed on map');
  await page.getByRole('button', { name: 'Done' }).tap();
  console.log('✓ units tray: tap a unit, tap the map to place it');
  await snap(page, 'phone-7-placed');

  // Drag the unit back onto the tray to return it to supply.
  const unit = Object.values(placed.view.objects).find((o) => o.kind === 'token' && o.owner === 'red' && !o.board);
  const up = await toClient(page, unit.x, unit.y);
  const tray = await page.getByTestId('hand').boundingBox();
  await touchDrag(up, { x: tray.x + tray.width / 2, y: tray.y + tray.height / 2 }, 12);
  await until(page, (s) => !s.view.objects[unit.id], 'unit returned to supply');
  console.log('✓ dropping a unit on the tray returns it to supply');

  // Role card: long-press, take it; it moves beside red's home and shows in turn order.
  const role = Object.values(built.view.objects).find((o) => o.kind === 'card' && o.origin && built.view.cards[o.cardId]?.order === 3);
  await page.evaluate(([x, y]) => window.__tabletop.renderer.centerOn(x, y), [role.x, role.y]);
  await page.waitForTimeout(100);
  const rp = await toClient(page, role.x, role.y);
  await touch('touchStart', [[rp.x, rp.y]]);
  await page.waitForTimeout(650);
  await touch('touchEnd', []);
  await page.waitForTimeout(450);
  await page.getByRole('menuitem', { name: /home system/ }).tap();
  const claimed = await until(page, (s) => s.view.objects[role.id].owner === 'red', 'role card taken');
  // Red's home is hex q=0, r=-2 (pointy hexes of size 70).
  const redHome = { x: 70 * Math.sqrt(3) * -1, y: 70 * 1.5 * -2 };
  const rc = claimed.view.objects[role.id];
  assert.ok(Math.hypot(rc.x - redHome.x, rc.y - redHome.y) < 200, 'card sits beside the home system');
  await page.getByTestId('turn-order').getByText(/3 Survey/).waitFor();
  await page.evaluate(() => window.__tabletop.renderer.fit());
  await page.waitForTimeout(200);
  await snap(page, 'phone-8-role');
  console.log('✓ taking a role card puts it by your home system and shows turn order');

  // Player boards view with tabs for every seat.
  await page.getByTestId('open-boards').tap();
  await page.getByTestId('board-view').waitFor();
  assert.equal(await page.getByTestId('board-view').getByRole('tab').count(), 6);
  await page.waitForTimeout(500);
  await snap(page, 'phone-9-board');
  await page.getByTestId('board-view').getByRole('tab', { name: /Blue/ }).tap();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Back to the map' }).tap();
  await page.getByTestId('board-view').waitFor({ state: 'detached' });
  console.log('✓ player boards open full screen with a tab per player');
} catch (e) {
  failed = true;
  console.error('✗', e);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
