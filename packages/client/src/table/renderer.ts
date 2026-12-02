import { Application, Assets, Container, Graphics, Rectangle, type FederatedPointerEvent, type Texture } from 'pixi.js';
import {
  hexCorners,
  hexToPixel,
  snapToGrid,
  type Action,
  type ObjectView,
  type TableView,
} from '@tabletop/shared';
import { drawObject, extents, type DrawCtx } from './draw';

export interface RendererCallbacks {
  act(a: Action): void;
  onSelect(ids: string[]): void;
  onContextMenu(ids: string[], clientX: number, clientY: number): void;
  onHover(id: string | null, clientX: number, clientY: number): void;
  onCamera(): void;
  /** True when a client point is over the hand tray (drop target for cards). */
  isOverHand(clientX: number, clientY: number): boolean;
  assetUrl(p: string | undefined): string | undefined;
  seatColor(seat: string | undefined | null): string | undefined;
  canAct(): boolean;
}

interface Drag {
  kind: 'objects' | 'pan' | 'marquee' | 'bag';
  startClient: { x: number; y: number };
  startWorld: { x: number; y: number };
  moved: boolean;
  /** For object drags: original positions. */
  origins?: Map<string, { x: number; y: number }>;
  camStart?: { x: number; y: number };
  bagId?: string;
  pointerId: number;
}

const DRAG_THRESHOLD = 4;
const MIN_ZOOM = 0.12;
const MAX_ZOOM = 4;

export class TableRenderer {
  app = new Application();
  private world = new Container();
  private gridLayer = new Graphics();
  private objLayer = new Container();
  private overlay = new Container();
  private selectionG = new Graphics();
  private ghostG = new Graphics();
  private marqueeG = new Graphics();
  private pingLayer = new Container();

  private nodes = new Map<string, { node: Container; key: string }>();
  private textures = new Map<string, Texture | 'loading' | 'failed'>();
  view: TableView | null = null;
  selection = new Set<string>();
  private drag: Drag | null = null;
  private lastTap = { id: '', time: 0 };
  private hoverId: string | null = null;
  private lastPointer = { x: 0, y: 0 };
  private fitted = false;
  private destroyed = false;
  private ready = false;
  /** Active touch/pen/mouse pointers on the canvas, for pinch zoom. */
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { dist: number; scale: number; world: { x: number; y: number } } | null = null;
  private longPress: ReturnType<typeof setTimeout> | null = null;

  /** Pending "tap the table to place" action (e.g. placing a unit from the tray). */
  placing: ((x: number, y: number) => void) | null = null;

  /**
   * @param board Seat id of the player board this renderer shows, or null for the main map.
   */
  constructor(
    private cb: RendererCallbacks,
    readonly board: string | null = null,
  ) {}

  /** Whether an object belongs on this renderer's surface (map or a player board). */
  visible(o: ObjectView): boolean {
    return (o.board ?? null) === this.board;
  }

  /** Objects shown on this surface. */
  objects(): ObjectView[] {
    return Object.values(this.view?.objects ?? {}).filter((o) => this.visible(o));
  }

  async init(host: HTMLElement) {
    await this.app.init({
      resizeTo: host,
      background: '#12141a',
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
    });
    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }
    host.appendChild(this.app.canvas);
    this.app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.app.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.app.canvas.addEventListener('pointerdown', this.trackDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);

    this.objLayer.sortableChildren = true;
    this.overlay.addChild(this.selectionG, this.ghostG, this.marqueeG, this.pingLayer);
    this.world.addChild(this.gridLayer, this.objLayer, this.overlay);
    this.app.stage.addChild(this.world);
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = new Rectangle(-1e6, -1e6, 2e6, 2e6);
    this.app.stage.on('pointerdown', this.onStageDown);
    this.world.position.set(this.app.screen.width / 2, this.app.screen.height / 2);
    this.world.scale.set(0.7);
    this.ready = true;
    if (this.view) this.update(this.view);
  }

  destroy() {
    this.destroyed = true;
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.cancelLongPress();
    if (this.ready) this.app.destroy(true, { children: true });
  }

  // ---------- camera ----------

  get camera() {
    return { x: this.world.position.x, y: this.world.position.y, scale: this.world.scale.x };
  }

  get screenSize() {
    return { w: this.app.screen.width, h: this.app.screen.height };
  }

  clientToWorld(cx: number, cy: number) {
    const r = this.app.canvas.getBoundingClientRect();
    return this.screenToWorld(cx - r.left, cy - r.top);
  }

  screenToWorld(sx: number, sy: number) {
    const s = this.world.scale.x;
    return { x: (sx - this.world.position.x) / s, y: (sy - this.world.position.y) / s };
  }

  worldToClient(x: number, y: number) {
    const r = this.app.canvas.getBoundingClientRect();
    const s = this.world.scale.x;
    return { x: r.left + this.world.position.x + x * s, y: r.top + this.world.position.y + y * s };
  }

  centerOn(x: number, y: number) {
    const s = this.world.scale.x;
    this.world.position.set(this.app.screen.width / 2 - x * s, this.app.screen.height / 2 - y * s);
    this.cb.onCamera();
  }

  zoomBy(factor: number, sx = this.app.screen.width / 2, sy = this.app.screen.height / 2) {
    const before = this.screenToWorld(sx, sy);
    const s = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.world.scale.x * factor));
    this.world.scale.set(s);
    this.world.position.set(sx - before.x * s, sy - before.y * s);
    this.cb.onCamera();
  }

  /** Bounds of everything on the table. */
  bounds() {
    if (!this.view) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const o of this.objects()) {
      const { hw, hh } = extents(o);
      minX = Math.min(minX, o.x - hw);
      minY = Math.min(minY, o.y - hh);
      maxX = Math.max(maxX, o.x + hw);
      maxY = Math.max(maxY, o.y + hh);
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, minY, maxX, maxY };
  }

  fit() {
    const b = this.bounds();
    if (!b || !this.ready) return;
    const pad = 60;
    const s = Math.min(
      MAX_ZOOM,
      Math.max(
        MIN_ZOOM,
        Math.min((this.app.screen.width - pad * 2) / (b.maxX - b.minX), (this.app.screen.height - pad * 2) / (b.maxY - b.minY)),
      ),
    );
    this.world.scale.set(s);
    this.centerOn((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = this.app.canvas.getBoundingClientRect();
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
      this.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    } else {
      this.world.position.x -= e.deltaX;
      this.cb.onCamera();
    }
  };

  // ---------- textures ----------

  private texture = (path: string | undefined): Texture | null => {
    const url = this.cb.assetUrl(path);
    if (!url) return null;
    const t = this.textures.get(url);
    if (t === 'loading' || t === 'failed') return null;
    if (t) return t;
    this.textures.set(url, 'loading');
    const isSvg = /\.svg(\?|$)/i.test(url);
    Assets.load<Texture>(isSvg ? { src: url, data: { resolution: 3 } } : url)
      .then((tex) => {
        this.textures.set(url, tex);
        this.redrawAll();
      })
      .catch(() => this.textures.set(url, 'failed'));
    return null;
  };

  private redrawAll() {
    for (const n of this.nodes.values()) n.key = '';
    if (this.view) this.update(this.view);
  }

  // ---------- state sync ----------

  update(view: TableView) {
    this.view = view;
    if (!this.ready) return;
    this.drawGrid();
    const ctx: DrawCtx = {
      view,
      texture: this.texture,
      seatColor: (s) => this.cb.seatColor(s),
    };
    const dragging = this.drag?.kind === 'objects' && this.drag.moved ? this.drag.origins : undefined;
    for (const [id, o] of Object.entries(view.objects)) {
      if (!this.visible(o)) continue;
      const key = this.keyFor(o, view);
      let entry = this.nodes.get(id);
      if (!entry) {
        const node = new Container();
        node.label = id;
        node.eventMode = 'static';
        node.cursor = 'pointer';
        node.on('pointerdown', (e) => this.onObjectDown(id, e));
        node.on('pointerover', (e) => {
          if (e.pointerType === 'touch') return;
          this.hoverId = id;
          this.cb.onHover(id, e.clientX, e.clientY);
        });
        node.on('pointerout', (e) => {
          if (this.hoverId === id) this.hoverId = null;
          this.cb.onHover(null, e.clientX, e.clientY);
        });
        this.objLayer.addChild(node);
        entry = { node, key: '' };
        this.nodes.set(id, entry);
      }
      if (entry.key !== key) {
        for (const child of entry.node.removeChildren()) child.destroy({ children: true });
        entry.node.addChild(drawObject(o, ctx));
        entry.key = key;
      }
      if (!dragging?.has(id)) {
        entry.node.position.set(o.x, o.y);
        entry.node.zIndex = o.z;
      }
      entry.node.angle = o.rotation;
    }
    for (const [id, entry] of this.nodes) {
      if (!view.objects[id] || !this.visible(view.objects[id])) {
        entry.node.destroy({ children: true });
        this.nodes.delete(id);
        this.selection.delete(id);
      }
    }
    this.drawSelection();
    if (!this.fitted && this.objects().length) {
      this.fitted = true;
      this.fit();
    }
  }

  /** Re-fit the camera next time a table with objects arrives (e.g. after loading a box). */
  refitOnNextUpdate() {
    this.fitted = false;
  }

  private keyFor(o: ObjectView, view: TableView): string {
    const { x: _x, y: _y, z: _z, rotation: _r, ...rest } = o;
    let extra = '';
    if (o.kind === 'card' && o.faceUp) extra = JSON.stringify(view.cards[o.cardId]);
    if (o.kind === 'deck' && o.top) extra = JSON.stringify(view.cards[o.top]);
    if (o.owner) extra += this.cb.seatColor(o.owner);
    if (o.kind === 'tile') extra += view.grid?.orientation;
    return JSON.stringify(rest) + extra;
  }

  private gridKey = '';
  private drawGrid() {
    // Player boards are free-form surfaces: no hex grid behind them.
    const grid = this.board === null ? this.view?.grid : null;
    const key = JSON.stringify(grid);
    if (key === this.gridKey) return;
    this.gridKey = key;
    this.gridLayer.clear();
    if (!grid) return;
    const corners = hexCorners(grid.size, grid.orientation);
    const R = 9;
    for (let q = -R; q <= R; q++) {
      for (let r = -R; r <= R; r++) {
        if (Math.abs(q + r) > R) continue;
        const { x, y } = hexToPixel(grid, { q, r });
        this.gridLayer.poly(corners.map((v, i) => v + (i % 2 === 0 ? x : y)));
      }
    }
    this.gridLayer.stroke({ width: 1, color: '#ffffff', alpha: 0.06 });
  }

  private drawSelection() {
    const g = this.selectionG;
    g.clear();
    if (!this.view) return;
    for (const id of this.selection) {
      const o = this.view.objects[id];
      const node = this.nodes.get(id)?.node;
      if (!o || !node) continue;
      const { hw, hh } = extents(o);
      g.roundRect(node.x - hw - 5, node.y - hh - 5, hw * 2 + 10, hh * 2 + 10, 8);
    }
    g.stroke({ width: 3 / this.world.scale.x, color: '#4da3ff' });
  }

  setSelection(ids: Iterable<string>) {
    this.selection = new Set(ids);
    this.drawSelection();
    this.cb.onSelect([...this.selection]);
  }

  // ---------- pings ----------

  ping(x: number, y: number, color: string) {
    const g = new Graphics();
    g.position.set(x, y);
    this.pingLayer.addChild(g);
    const start = performance.now();
    const tick = () => {
      const t = (performance.now() - start) / 2200;
      if (t >= 1 || g.destroyed) {
        this.app.ticker.remove(tick);
        if (!g.destroyed) g.destroy();
        return;
      }
      g.clear();
      const s = 1 / this.world.scale.x;
      for (let i = 0; i < 3; i++) {
        const p = (t * 2 + i / 3) % 1;
        g.circle(0, 0, (10 + p * 50) * s).stroke({ width: 4 * s, color, alpha: (1 - p) * (1 - t * 0.5) });
      }
      g.circle(0, 0, 6 * s).fill({ color });
    };
    this.app.ticker.add(tick);
  }

  // ---------- pointer interaction ----------

  get hovered() {
    return this.hoverId;
  }

  get pointerWorld() {
    return this.clientToWorld(this.lastPointer.x, this.lastPointer.y);
  }

  private onStageDown = (e: FederatedPointerEvent) => {
    if (e.target !== this.app.stage) return;
    this.startBackgroundDrag(e);
  };

  private startBackgroundDrag(e: FederatedPointerEvent) {
    const shift = e.shiftKey;
    if (e.button === 2) {
      this.setSelection([]);
      return;
    }
    const world = this.clientToWorld(e.clientX, e.clientY);
    this.drag = {
      kind: e.button === 0 && shift ? 'marquee' : 'pan',
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      camStart: { x: this.world.position.x, y: this.world.position.y },
      moved: false,
      pointerId: e.pointerId,
    };
  }

  private onObjectDown(id: string, e: FederatedPointerEvent) {
    const o = this.view?.objects[id];
    if (!o) return;
    e.stopPropagation();

    // Counter +/- buttons.
    const lbl = (e.target as Container | null)?.label;
    if (o.kind === 'counter' && (lbl === 'counter-inc' || lbl === 'counter-dec') && e.button === 0) {
      this.cb.act({ type: 'counterSet', id, value: o.value + (lbl === 'counter-inc' ? 1 : -1) });
      return;
    }

    if (e.button === 2) {
      if (!this.selection.has(id)) this.setSelection([id]);
      this.cb.onContextMenu([...this.selection], e.clientX, e.clientY);
      return;
    }
    if (e.button === 1) {
      this.startBackgroundDrag(e);
      return;
    }
    if (this.placing) {
      // While placing, taps anywhere (including on tiles) drop the piece there.
      this.startBackgroundDrag(e);
      return;
    }

    // Touch: long-press opens the options menu (there is no right-click).
    if (e.pointerType === 'touch') {
      this.cancelLongPress();
      const { clientX, clientY } = e;
      this.longPress = setTimeout(() => {
        this.longPress = null;
        if (this.pinch || (this.drag && this.drag.moved)) return;
        this.drag = null;
        if (!this.selection.has(id)) this.setSelection([id]);
        this.cb.onContextMenu([...this.selection], clientX, clientY);
      }, 450);
    }

    // Double click.
    const now = performance.now();
    const isDouble = this.lastTap.id === id && now - this.lastTap.time < 320;
    this.lastTap = { id, time: now };
    if (isDouble) {
      this.onDoubleClick(id);
      return;
    }

    if (e.shiftKey) {
      const next = new Set(this.selection);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      this.setSelection(next);
    } else if (!this.selection.has(id)) {
      this.setSelection([id]);
    }

    const world = this.clientToWorld(e.clientX, e.clientY);
    if (o.kind === 'bag') {
      this.drag = { kind: 'bag', bagId: id, startClient: { x: e.clientX, y: e.clientY }, startWorld: world, moved: false, pointerId: e.pointerId };
      return;
    }
    if (o.locked) {
      // Locked things (the map, player areas) behave like the table: drag pans.
      this.startBackgroundDrag(e);
      return;
    }
    const origins = new Map<string, { x: number; y: number }>();
    for (const sid of this.selection) {
      const so = this.view!.objects[sid];
      if (so && !so.locked && so.kind !== 'bag') origins.set(sid, { x: so.x, y: so.y });
    }
    this.drag = { kind: 'objects', origins, startClient: { x: e.clientX, y: e.clientY }, startWorld: world, moved: false, pointerId: e.pointerId };
  }

  /** Send pieces back to the matching supply bag (same template and owner). Returns false if none matched. */
  private returnToSupply(objs: ObjectView[]): boolean {
    if (!this.view) return false;
    const bags = Object.values(this.view.objects).filter((o) => o.kind === 'bag');
    const byBag = new Map<string, string[]>();
    for (const o of objs) {
      const bag = bags.find((b) => b.kind === 'bag' && b.template === o.template && (b.owner ?? null) === (o.owner ?? null));
      if (!bag) return false;
      byBag.set(bag.id, [...(byBag.get(bag.id) ?? []), o.id]);
    }
    for (const [bagId, ids] of byBag) this.cb.act({ type: 'toBag', ids, bagId });
    return byBag.size > 0;
  }

  private onDoubleClick(id: string) {
    const o = this.view?.objects[id];
    if (!o) return;
    switch (o.kind) {
      case 'deck':
        if (o.count > 0) this.cb.act({ type: 'draw', deckId: id, n: 1, to: 'hand' });
        break;
      case 'card':
        this.cb.act({ type: 'flip', ids: [id] });
        break;
      case 'die': {
        const dice = [...this.selection].filter((s) => this.view!.objects[s]?.kind === 'die');
        this.cb.act({ type: 'roll', ids: dice.includes(id) ? dice : [id] });
        break;
      }
      case 'bag':
        this.cb.act({ type: 'spawnFromBag', bagId: id, x: o.x + o.size, y: o.y, board: this.board });
        break;
      case 'tile':
        if (!o.locked) this.cb.act({ type: 'rotate', ids: [id], delta: 60 });
        break;
    }
  }

  private cancelLongPress() {
    if (this.longPress) clearTimeout(this.longPress);
    this.longPress = null;
  }

  private pinchGeometry() {
    const [a, b] = [...this.pointers.values()];
    const r = this.app.canvas.getBoundingClientRect();
    return {
      dist: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)),
      mid: { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top },
    };
  }

  private trackDown = (e: PointerEvent) => {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size !== 2) return;
    // Second finger: abandon any drag and start pinch-zooming.
    this.cancelLongPress();
    const d = this.drag;
    if (d?.kind === 'objects' && d.origins) {
      for (const [id, p] of d.origins) this.nodes.get(id)?.node.position.set(p.x, p.y);
      this.drawSelection();
    }
    this.drag = null;
    this.ghostG.clear();
    this.marqueeG.clear();
    const g = this.pinchGeometry();
    this.pinch = { dist: g.dist, scale: this.world.scale.x, world: this.screenToWorld(g.mid.x, g.mid.y) };
  };

  private onPointerMove = (e: PointerEvent) => {
    this.lastPointer = { x: e.clientX, y: e.clientY };
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.pointers.size >= 2) {
      const g = this.pinchGeometry();
      const s = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (this.pinch.scale * g.dist) / this.pinch.dist));
      this.world.scale.set(s);
      this.world.position.set(g.mid.x - this.pinch.world.x * s, g.mid.y - this.pinch.world.y * s);
      this.drawSelection();
      this.cb.onCamera();
      return;
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    const dx = e.clientX - d.startClient.x;
    const dy = e.clientY - d.startClient.y;
    const threshold = e.pointerType === 'touch' ? DRAG_THRESHOLD * 2.5 : DRAG_THRESHOLD;
    if (!d.moved && Math.hypot(dx, dy) < threshold) return;
    d.moved = true;
    this.cancelLongPress();
    const world = this.clientToWorld(e.clientX, e.clientY);
    switch (d.kind) {
      case 'pan':
        this.world.position.set(d.camStart!.x + dx, d.camStart!.y + dy);
        this.cb.onCamera();
        break;
      case 'marquee': {
        const g = this.marqueeG;
        g.clear();
        g.rect(
          Math.min(d.startWorld.x, world.x),
          Math.min(d.startWorld.y, world.y),
          Math.abs(world.x - d.startWorld.x),
          Math.abs(world.y - d.startWorld.y),
        )
          .fill({ color: '#4da3ff', alpha: 0.12 })
          .stroke({ width: 1.5 / this.world.scale.x, color: '#4da3ff' });
        break;
      }
      case 'objects': {
        const wx = world.x - d.startWorld.x;
        const wy = world.y - d.startWorld.y;
        let z = 1e6;
        for (const [id, p] of d.origins!) {
          const node = this.nodes.get(id)?.node;
          if (!node) continue;
          node.position.set(p.x + wx, p.y + wy);
          node.zIndex = z++;
        }
        this.drawSelection();
        this.drawGhost(d, wx, wy);
        break;
      }
      case 'bag': {
        const g = this.ghostG;
        g.clear();
        g.circle(world.x, world.y, 18).fill({ color: '#ffffff', alpha: 0.35 }).stroke({ width: 2, color: '#fff' });
        break;
      }
    }
  };

  private drawGhost(d: Drag, wx: number, wy: number) {
    const g = this.ghostG;
    g.clear();
    const grid = this.view?.grid;
    if (!grid || !d.origins || d.origins.size !== 1) return;
    const [id, p] = [...d.origins][0];
    const o = this.view!.objects[id];
    if (o?.kind !== 'tile' || !o.snap) return;
    const s = snapToGrid(grid, p.x + wx, p.y + wy);
    g.poly(hexCorners(o.size, grid.orientation).map((v, i) => v + (i % 2 === 0 ? s.x : s.y)))
      .fill({ color: '#ffffff', alpha: 0.1 })
      .stroke({ width: 3 / this.world.scale.x, color: '#ffffff', alpha: 0.7 });
  }

  /** Id of the top deck under a client point, if any. */
  deckAt(clientX: number, clientY: number): string | null {
    const p = this.clientToWorld(clientX, clientY);
    return this.objectAt(p.x, p.y, ['deck'], new Set())?.id ?? null;
  }

  private objectAt(wx: number, wy: number, kinds: ObjectView['kind'][], exclude: Set<string>): ObjectView | null {
    if (!this.view) return null;
    let best: ObjectView | null = null;
    for (const o of this.objects()) {
      if (!kinds.includes(o.kind) || exclude.has(o.id)) continue;
      const { hw, hh } = extents(o);
      if (Math.abs(wx - o.x) <= hw && Math.abs(wy - o.y) <= hh && (!best || o.z > best.z)) best = o;
    }
    return best;
  }

  private onPointerUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.cancelLongPress();
    if (this.pinch) {
      if (this.pointers.size < 2) this.pinch = null;
      this.drag = null;
      return;
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    this.drag = null;
    this.ghostG.clear();
    this.marqueeG.clear();
    const world = this.clientToWorld(e.clientX, e.clientY);

    if (d.kind === 'pan') {
      if (!d.moved && this.placing) this.placing(Math.round(world.x), Math.round(world.y));
      else if (!d.moved) this.setSelection([]);
      return;
    }
    if (d.kind === 'marquee') {
      const x0 = Math.min(d.startWorld.x, world.x), x1 = Math.max(d.startWorld.x, world.x);
      const y0 = Math.min(d.startWorld.y, world.y), y1 = Math.max(d.startWorld.y, world.y);
      const hits = this.objects()
        .filter((o) => !o.locked && o.x >= x0 && o.x <= x1 && o.y >= y0 && o.y <= y1)
        .map((o) => o.id);
      this.setSelection(new Set([...this.selection, ...hits]));
      return;
    }
    if (d.kind === 'bag') {
      if (d.moved && !this.cb.isOverHand(e.clientX, e.clientY))
        this.cb.act({ type: 'spawnFromBag', bagId: d.bagId!, x: world.x, y: world.y, board: this.board });
      return;
    }

    // Object drag.
    if (!d.moved || !d.origins || d.origins.size === 0) return;
    const ids = [...d.origins.keys()];
    const objs = ids.map((id) => this.view!.objects[id]).filter(Boolean);
    const restore = () => {
      for (const [id, p] of d.origins!) this.nodes.get(id)?.node.position.set(p.x, p.y);
      this.drawSelection();
    };
    if (!this.cb.canAct()) {
      restore();
      return;
    }
    const allCards = objs.every((o) => o.kind === 'card');

    if (!allCards && this.cb.isOverHand(e.clientX, e.clientY)) {
      // Pieces dropped on the tray go back to their owner's supply bag.
      const returned = this.returnToSupply(objs);
      if (returned) return;
      restore();
      return;
    }
    if (allCards && this.cb.isOverHand(e.clientX, e.clientY)) {
      this.cb.act({ type: 'toHand', ids });
      return;
    }
    if (allCards) {
      const deck = this.objectAt(world.x, world.y, ['deck'], new Set(ids));
      if (deck) {
        this.cb.act({ type: 'toDeck', ids, deckId: deck.id, position: 'top' });
        return;
      }
    }
    if (objs.every((o) => o.kind === 'token' || o.kind === 'die' || o.kind === 'tile' || o.kind === 'counter')) {
      const bag = this.objectAt(world.x, world.y, ['bag'], new Set(ids));
      if (bag) {
        this.cb.act({ type: 'toBag', ids, bagId: bag.id });
        return;
      }
    }
    const wx = world.x - d.startWorld.x;
    const wy = world.y - d.startWorld.y;
    this.cb.act({
      type: 'move',
      moves: [...d.origins].map(([id, p]) => ({ id, x: Math.round(p.x + wx), y: Math.round(p.y + wy) })),
    });
  };
}
