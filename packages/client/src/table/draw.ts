import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { hexCorners, type CardDef, type ObjectView, type TableView } from '@tabletop/shared';

export interface DrawCtx {
  view: TableView;
  /** Returns a loaded texture, or null while it is still loading. */
  texture(path: string | undefined): Texture | null;
  seatColor(seat: string | undefined): string | undefined;
}

const FONT = 'system-ui, -apple-system, Segoe UI, sans-serif';

function text(s: string, size: number, opts: Partial<{ color: string; bold: boolean; wrap: number; align: 'left' | 'center' }> = {}) {
  const t = new Text({
    text: s,
    style: {
      fontFamily: FONT,
      fontSize: size,
      fill: opts.color ?? '#ffffff',
      fontWeight: opts.bold ? '700' : '400',
      wordWrap: opts.wrap !== undefined,
      wordWrapWidth: opts.wrap ?? 0,
      align: opts.align ?? 'center',
      breakWords: true,
    },
    resolution: 3,
  });
  return t;
}

function badge(label: string, x: number, y: number): Container {
  const c = new Container();
  const t = text(label, 12, { bold: true });
  t.anchor.set(0.5);
  const w = Math.max(20, t.width + 10);
  const g = new Graphics().roundRect(-w / 2, -10, w, 20, 10).fill({ color: '#111' }).stroke({ width: 2, color: '#fff' });
  c.addChild(g, t);
  c.position.set(x, y);
  return c;
}

/** An image sprite stretched to w×h and centred. */
function sized(tex: Texture, w: number, h: number): Sprite {
  const s = new Sprite(tex);
  s.anchor.set(0.5);
  s.width = w;
  s.height = h;
  return s;
}

function cardFace(c: Container, def: CardDef | undefined, w: number, h: number, ctx: DrawCtx) {
  const tex = ctx.texture(def?.front);
  if (tex) {
    const s = sized(tex, w, h);
    const mask = new Graphics().roundRect(-w / 2, -h / 2, w, h, 6).fill('#fff');
    s.mask = mask;
    c.addChild(mask, s);
    c.addChild(new Graphics().roundRect(-w / 2, -h / 2, w, h, 6).stroke({ width: 1.5, color: '#000', alpha: 0.6 }));
    return;
  }
  c.addChild(
    new Graphics()
      .roundRect(-w / 2, -h / 2, w, h, 6)
      .fill({ color: def?.color ?? '#3a3f4b' })
      .stroke({ width: 2, color: '#e8e8e8' }),
  );
  if (def?.name) {
    const n = text(def.name, Math.max(9, w * 0.11), { bold: true, wrap: w - 10 });
    n.anchor.set(0.5, 0);
    n.position.set(0, -h / 2 + 6);
    c.addChild(n);
  }
  if (def?.text) {
    const t = text(def.text, Math.max(7, w * 0.085), { wrap: w - 12, color: '#dddddd' });
    t.anchor.set(0.5, 0);
    t.position.set(0, -h / 2 + h * 0.3);
    c.addChild(t);
  }
}

function cardBack(c: Container, back: string, w: number, h: number, ctx: DrawCtx) {
  const tex = ctx.texture(back);
  if (tex) {
    c.addChild(sized(tex, w, h));
    return;
  }
  c.addChild(
    new Graphics()
      .roundRect(-w / 2, -h / 2, w, h, 6)
      .fill({ color: '#26314a' })
      .stroke({ width: 2, color: '#9fb3d9' })
      .roundRect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16, 4)
      .stroke({ width: 1, color: '#9fb3d9', alpha: 0.6 }),
  );
}

function ownerRing(g: Graphics, color: string | undefined) {
  if (color) g.stroke({ width: 4, color, alpha: 0.95 });
}

/** Build the visual for one object, centred at 0,0. */
export function drawObject(o: ObjectView, ctx: DrawCtx): Container {
  const c = new Container();
  const ownerColor = ctx.seatColor(o.owner);
  switch (o.kind) {
    case 'tile': {
      const orientation = ctx.view.grid?.orientation ?? 'pointy';
      const shape = new Graphics();
      if (o.shape === 'hex') shape.poly(hexCorners(o.size, orientation));
      else shape.rect(-o.size / 2, -o.size / 2, o.size, o.size);
      shape.fill({ color: o.color ?? '#33384a' });
      c.addChild(shape);
      const tex = ctx.texture(o.image);
      if (tex) {
        const d = o.shape === 'hex' ? o.size * 2 : o.size;
        const s = sized(tex, d, d);
        const mask = new Graphics();
        if (o.shape === 'hex') mask.poly(hexCorners(o.size, orientation)).fill('#fff');
        else mask.rect(-o.size / 2, -o.size / 2, o.size, o.size).fill('#fff');
        s.mask = mask;
        c.addChild(mask, s);
      }
      const edge = new Graphics();
      if (o.shape === 'hex') edge.poly(hexCorners(o.size - 1, orientation));
      else edge.rect(-o.size / 2, -o.size / 2, o.size, o.size);
      edge.stroke({ width: 2, color: ownerColor ?? '#0b0d12', alpha: ownerColor ? 1 : 0.8 });
      c.addChild(edge);
      break;
    }
    case 'token': {
      const r = o.size / 2;
      const fill = o.color ?? ownerColor ?? '#cccccc';
      const tex = ctx.texture(o.image);
      const shape = new Graphics();
      if (o.shape === 'circle') shape.circle(0, 0, r);
      else shape.roundRect(-r, -r, o.size, o.size, 4);
      if (tex) {
        shape.fill({ color: '#000', alpha: 0.35 });
        ownerRing(shape, ownerColor);
        c.addChild(shape);
        const s = sized(tex, o.size * 0.85, o.size * 0.85);
        s.tint = fill;
        c.addChild(s);
      } else {
        shape.fill({ color: fill }).stroke({ width: 2, color: '#000', alpha: 0.6 });
        c.addChild(shape);
        if (ownerColor && ownerColor !== fill) {
          const ring = new Graphics();
          if (o.shape === 'circle') ring.circle(0, 0, r + 2);
          else ring.roundRect(-r - 2, -r - 2, o.size + 4, o.size + 4, 5);
          ownerRing(ring, ownerColor);
          c.addChild(ring);
        }
      }
      if (o.count > 1) c.addChild(badge(`×${o.count}`, r * 0.8, -r * 0.8));
      break;
    }
    case 'card': {
      if (o.faceUp) cardFace(c, ctx.view.cards[o.cardId], o.w, o.h, ctx);
      else cardBack(c, o.back, o.w, o.h, ctx);
      if (ownerColor) {
        c.addChild(new Graphics().roundRect(-o.w / 2 - 3, -o.h / 2 - 3, o.w + 6, o.h + 6, 8).stroke({ width: 3, color: ownerColor }));
      }
      break;
    }
    case 'deck': {
      const layers = Math.min(4, Math.ceil(o.count / 6));
      for (let i = layers; i > 0; i--) {
        c.addChild(
          new Graphics()
            .roundRect(-o.w / 2 + i * 2, -o.h / 2 + i * 2, o.w, o.h, 6)
            .fill({ color: '#111' })
            .stroke({ width: 1, color: '#666' }),
        );
      }
      if (o.count === 0) {
        c.addChild(
          new Graphics()
            .roundRect(-o.w / 2, -o.h / 2, o.w, o.h, 6)
            .fill({ color: '#000', alpha: 0.25 })
            .stroke({ width: 2, color: '#888', alpha: 0.8 }),
        );
      } else if (o.faceUp && o.top) cardFace(c, ctx.view.cards[o.top], o.w, o.h, ctx);
      else cardBack(c, o.back, o.w, o.h, ctx);
      c.addChild(badge(String(o.count), o.w / 2 - 4, -o.h / 2 + 4));
      const name = text(o.name, 13, { bold: true });
      name.anchor.set(0.5, 0);
      name.position.set(0, o.h / 2 + 8);
      c.addChild(name);
      break;
    }
    case 'die': {
      const s = o.size;
      c.addChild(
        new Graphics()
          .roundRect(-s / 2, -s / 2, s, s, s * 0.18)
          .fill({ color: o.color ?? '#eeeeee' })
          .stroke({ width: 2, color: ownerColor ?? '#222' }),
      );
      const v = text(String(o.value), s * 0.5, { bold: true, color: '#111' });
      v.anchor.set(0.5);
      c.addChild(v);
      const f = text(`d${o.faces}`, s * 0.2, { color: '#555' });
      f.anchor.set(1, 1);
      f.position.set(s / 2 - 3, s / 2 - 1);
      c.addChild(f);
      break;
    }
    case 'counter': {
      const w = 130;
      const h = 60;
      c.addChild(
        new Graphics()
          .roundRect(-w / 2, -h / 2, w, h, 10)
          .fill({ color: '#1d2230' })
          .stroke({ width: 2, color: ownerColor ?? o.color ?? '#8a93a8' }),
      );
      const l = text(o.label ?? 'Counter', 11, { color: '#b8c0d4', wrap: w - 10 });
      l.anchor.set(0.5, 0);
      l.position.set(0, -h / 2 + 4);
      const v = text(String(o.value), 26, { bold: true });
      v.anchor.set(0.5);
      v.position.set(0, 8);
      c.addChild(l, v);
      for (const [sign, x] of [['−', -w / 2 + 18], ['+', w / 2 - 18]] as const) {
        const b = new Container();
        b.addChild(new Graphics().circle(0, 0, 13).fill({ color: '#33394d' }).stroke({ width: 1, color: '#8a93a8' }));
        const t = text(sign, 18, { bold: true });
        t.anchor.set(0.5);
        b.addChild(t);
        b.position.set(x, 8);
        b.label = sign === '+' ? 'counter-inc' : 'counter-dec';
        b.eventMode = 'static';
        b.cursor = 'pointer';
        c.addChild(b);
      }
      break;
    }
    case 'zone': {
      const color = ownerColor ?? o.color ?? '#556677';
      c.addChild(
        new Graphics()
          .roundRect(-o.w / 2, -o.h / 2, o.w, o.h, 12)
          .fill({ color, alpha: 0.12 })
          .stroke({ width: 2, color, alpha: 0.7 }),
      );
      const tex = ctx.texture(o.image);
      if (tex) {
        const s = sized(tex, o.w, o.h);
        s.alpha = 0.9;
        c.addChild(s);
      }
      if (o.label) {
        const t = text(o.label, 14, { bold: true, color, align: 'left' });
        t.position.set(-o.w / 2 + 10, -o.h / 2 + 6);
        c.addChild(t);
      }
      break;
    }
    case 'bag': {
      const r = o.size / 2;
      const color = o.color ?? ownerColor ?? '#8a6a3a';
      const tex = ctx.texture(o.image);
      const g = new Graphics()
        .circle(0, 4, r)
        .fill({ color: '#1a1a1a' })
        .stroke({ width: 3, color })
        .moveTo(-r * 0.5, -r * 0.75)
        .lineTo(r * 0.5, -r * 0.75)
        .stroke({ width: 4, color });
      c.addChild(g);
      const tpl = ctx.view.templates[o.template];
      const icon = tex ?? (tpl && 'image' in tpl ? ctx.texture(tpl.image) : null);
      if (icon) {
        const s = sized(icon, r, r);
        if (!tex) s.tint = color;
        s.position.set(0, -2);
        c.addChild(s);
      }
      const n = text(o.remaining === null ? '∞' : String(o.remaining), 13, { bold: true });
      n.anchor.set(0.5);
      n.position.set(0, r * 0.55);
      c.addChild(n);
      if (o.label) {
        const t = text(o.label, 11, { color: '#ccc' });
        t.anchor.set(0.5, 0);
        t.position.set(0, r + 8);
        c.addChild(t);
      }
      break;
    }
  }
  return c;
}

/** Rough world-space half-extents (ignores rotation) used for hit tests and the minimap. */
export function extents(o: ObjectView): { hw: number; hh: number } {
  switch (o.kind) {
    case 'tile':
      return o.shape === 'hex' ? { hw: o.size, hh: o.size } : { hw: o.size / 2, hh: o.size / 2 };
    case 'token':
    case 'die':
    case 'bag':
      return { hw: o.size / 2, hh: o.size / 2 };
    case 'card':
    case 'deck':
    case 'zone':
      return { hw: o.w / 2, hh: o.h / 2 };
    case 'counter':
      return { hw: 65, hh: 30 };
  }
}
