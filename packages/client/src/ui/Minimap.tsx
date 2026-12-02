import { useEffect, useRef } from 'react';
import type { TableView } from '@tabletop/shared';
import type { TableRenderer } from '../table/renderer';
import { extents } from '../table/draw';
import { client } from '../net/store';

const W = 180;
const H = 130;

export function Minimap({ renderer, view, tick }: { renderer: TableRenderer; view: TableView; tick: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mapping = useRef<{ s: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const b = renderer.bounds();
    if (!canvas || !b) return;
    const ctx = canvas.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const pad = 200;
    const minX = b.minX - pad, minY = b.minY - pad;
    const s = Math.min(W / (b.maxX - b.minX + pad * 2), H / (b.maxY - b.minY + pad * 2));
    const ox = (W - (b.maxX - b.minX + pad * 2) * s) / 2 - minX * s;
    const oy = (H - (b.maxY - b.minY + pad * 2) * s) / 2 - minY * s;
    mapping.current = { s, ox, oy };

    const objs = Object.values(view.objects).filter((o) => renderer.visible(o)).sort((a, b) => a.z - b.z);
    for (const o of objs) {
      const { hw, hh } = extents(o);
      const color =
        client.seatColor(o.owner) ??
        ('color' in o && o.color ? o.color : o.kind === 'card' || o.kind === 'deck' ? '#c8d0e0' : '#5a6275');
      ctx.globalAlpha = o.kind === 'zone' ? 0.25 : 0.9;
      ctx.fillStyle = color;
      ctx.fillRect(ox + (o.x - hw) * s, oy + (o.y - hh) * s, Math.max(2, hw * 2 * s), Math.max(2, hh * 2 * s));
    }
    ctx.globalAlpha = 1;

    // Current viewport.
    const { w, h } = renderer.screenSize;
    const tl = renderer.screenToWorld(0, 0);
    const br = renderer.screenToWorld(w, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ox + tl.x * s, oy + tl.y * s, (br.x - tl.x) * s, (br.y - tl.y) * s);
  }, [renderer, view, tick]);

  const jump = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const m = mapping.current;
    if (!m) return;
    const r = e.currentTarget.getBoundingClientRect();
    renderer.centerOn((e.clientX - r.left - m.ox) / m.s, (e.clientY - r.top - m.oy) / m.s);
  };

  if (!Object.values(view.objects).some((o) => renderer.visible(o))) return null;
  return (
    <canvas
      ref={ref}
      className="minimap"
      style={{ width: W, height: H }}
      title="Minimap — click or drag to move the view"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        jump(e);
      }}
      onPointerMove={(e) => e.buttons && jump(e)}
    />
  );
}
