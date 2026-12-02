// End-to-end smoke test: two players in one room, using a real browser.
// Usage: npm run build && npm run e2e
// Set SCREENSHOTS=dir to save screenshots.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const shots = process.env.SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });

function startServer() {
  const proc = spawn(process.execPath, ['--import', 'tsx', 'packages/server/src/index.ts'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: mkdtempSync(path.join(os.tmpdir(), 'tabletop-e2e-')) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => {
      if (String(d).includes('tabletop server')) resolve(proc);
    });
    proc.on('exit', (c) => reject(new Error(`server exited ${c}`)));
  });
}

const state = (page) => page.evaluate(() => window.__tabletop.client.state);
const objects = async (page, kind) => Object.values((await state(page)).view.objects).filter((o) => o.kind === kind);
async function until(page, fn, label, timeout = 8000) {
  const end = Date.now() + timeout;
  for (;;) {
    const s = await state(page);
    if (s && (await fn(s))) return s;
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${label}`);
    await page.waitForTimeout(50);
  }
}
const toClient = (page, x, y) => page.evaluate(([x, y]) => window.__tabletop.renderer.worldToClient(x, y), [x, y]);
const snap = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });

const server = await startServer();
const browser = await chromium.launch();
let failed = false;
try {
  const ctxA = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const ctxB = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  for (const p of [a, b]) p.on('pageerror', (e) => { failed = true; console.error('page error:', e); });

  // Alice creates a room.
  await a.goto(BASE);
  await a.getByTestId('nickname').fill('Alice');
  await a.getByTestId('create').click();
  const code = (await a.getByTestId('room-code-display').textContent()).trim();
  assert.match(code, /^[A-Z0-9]{6}$/);
  console.log('✓ room created', code);

  // Bob joins with the invite link.
  await b.goto(`${BASE}/?room=${code}`);
  await b.getByTestId('nickname').fill('Bob');
  await b.getByTestId('join').click();
  await b.getByTestId('room-code-display').waitFor();
  console.log('✓ second player joined');

  // Host loads the demo box; both take seats.
  await a.getByTestId('load-demo').click();
  await until(b, (s) => Object.keys(s.view.objects).length > 20, 'demo loaded for Bob');
  await a.getByTestId('sit-amber').click();
  await b.getByTestId('sit-teal').click();
  await until(b, (s) => s.players.filter((p) => p.seat).length === 2, 'both seated');
  await a.waitForTimeout(400);
  console.log('✓ demo box loaded, players seated');
  await snap(a, '1-loaded');

  // Drag a map tile with the mouse; it should snap to the grid for both players.
  const tile = (await objects(a, 'tile')).find((t) => t.label === 'Core');
  const from = await toClient(a, tile.x, tile.y);
  const scale = (await a.evaluate(() => window.__tabletop.renderer.camera)).scale;
  await a.mouse.move(from.x, from.y);
  await a.mouse.down();
  await a.mouse.move(from.x + 40, from.y + 10, { steps: 5 });
  await a.mouse.move(from.x + 70 * Math.sqrt(3) * scale * 3 + 9, from.y + 7, { steps: 5 });
  await a.mouse.up();
  const sB = await until(b, (s) => s.view.objects[tile.id].x !== tile.x, 'tile moved for Bob');
  const moved = sB.view.objects[tile.id];
  assert.ok(Math.abs(moved.x - 70 * Math.sqrt(3) * 3) < 0.01 && Math.abs(moved.y) < 0.01, `tile snapped (${moved.x}, ${moved.y})`);
  console.log('✓ tile dragged and snapped to grid');

  // Double-click the Events deck to draw a card.
  const deck = (await objects(a, 'deck')).find((d) => d.name === 'Events');
  const dp = await toClient(a, deck.x, deck.y);
  await a.mouse.dblclick(dp.x, dp.y);
  const sA = await until(a, (s) => s.view.hand.length === 1, 'Alice drew a card');
  await a.getByTestId('hand-card').first().waitFor();
  const drawn = sA.view.hand[0];
  const sB2 = await until(b, (s) => s.view.handCounts.amber === 1, 'Bob sees hand count');
  assert.equal(sB2.view.hand.length, 0);
  assert.ok(!JSON.stringify(sB2.view).includes(drawn), "Bob's view must not contain Alice's card");
  assert.ok(!JSON.stringify(sB2.view.objects[deck.id]).includes('"cards"'), 'deck contents hidden');
  console.log('✓ drew to hand; other player only sees the count');

  // Hover a die and press R to roll; Bob sees it in the log.
  const die = (await objects(a, 'die'))[0];
  const diep = await toClient(a, die.x, die.y);
  await a.mouse.move(diep.x, diep.y);
  await a.waitForTimeout(100);
  await a.keyboard.press('r');
  await until(b, (s) => s.view.log.some((l) => /Alice rolled/.test(l.text)), 'roll logged');
  await b.getByTestId('log').getByText(/Alice rolled/).waitFor();
  console.log('✓ dice rolled, log updated');

  // Play the card from hand by dragging it onto the table.
  const target = await toClient(a, 0, 300);
  await a.getByTestId('hand-card').first().dragTo(a.getByTestId('table'), {
    targetPosition: { x: target.x - (await a.getByTestId('table').boundingBox()).x, y: target.y - (await a.getByTestId('table').boundingBox()).y },
  });
  const sB3 = await until(b, (s) => Object.values(s.view.objects).some((o) => o.kind === 'card' && o.faceUp), 'card played face up');
  const played = Object.values(sB3.view.objects).find((o) => o.kind === 'card');
  assert.ok(sB3.view.cards[played.cardId]?.name, 'Bob can read the played card');
  console.log('✓ card dragged from hand to the table');
  await snap(a, '2-played');

  // Save, change something, restore.
  const token = (await state(a)).token;
  const save = await (await fetch(`${BASE}/api/rooms/${code}/save?token=${token}`)).text();
  await a.evaluate(() => {
    const c = window.__tabletop.client;
    const counter = Object.values(c.state.view.objects).find((o) => o.kind === 'counter');
    c.act({ type: 'counterSet', id: counter.id, value: 42 });
  });
  await until(b, (s) => Object.values(s.view.objects).some((o) => o.kind === 'counter' && o.value === 42), 'counter changed');
  const res = await fetch(`${BASE}/api/rooms/${code}/load?token=${token}`, { method: 'POST', body: save });
  assert.equal(res.status, 200);
  await until(b, (s) => !Object.values(s.view.objects).some((o) => o.kind === 'counter' && o.value === 42), 'save restored');
  console.log('✓ save downloaded and restored');

  // Bob reloads the page and comes back in the same seat.
  await b.reload();
  await b.getByTestId('nickname').fill('Bob');
  await b.getByTestId('join').click();
  await until(b, (s) => s.players.find((p) => p.id === s.playerId)?.seat === 'teal', 'Bob kept his seat');
  console.log('✓ reconnect keeps seat');
  await snap(b, '3-bob');
} catch (e) {
  failed = true;
  console.error('✗', e);
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
