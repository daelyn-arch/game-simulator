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

  // Pull a unit out of a player's supply bag by dragging.
  const bag = Object.values(built.view.objects).find((o) => o.kind === 'bag' && o.owner === 'red');
  const bp = await toClient(page, bag.x, bag.y);
  await touchDrag(bp, { x: bp.x + 60, y: bp.y + 40 });
  await until(page, (s) => Object.values(s.view.objects).some((o) => o.kind === 'token' && o.owner === 'red'), 'unit taken from bag');
  console.log('✓ dragging from a supply bag places a unit in the player colour');
} catch (e) {
  failed = true;
  console.error('✗', e);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
