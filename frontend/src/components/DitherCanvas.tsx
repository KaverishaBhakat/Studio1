"use client";

import { useEffect, useRef } from "react";

type Mode = "blobs" | "dissolve";

type Props = {
  mode: Mode;
  className?: string;
  /** number of dot columns across the canvas */
  columns?: number;
};

const hash = (x: number, y: number) => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Halftone renderer for the dotted visuals:
 *  - "blobs": drifting light/dark blobs (top-right card image)
 *  - "dissolve": black → white wavy dot dissolve (bottom of the black card)
 */
export default function DitherCanvas({ mode, className, columns = 84 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let visible = true;
    let cols = columns;
    let rows = 1;
    let cell = 1;

    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      cols = columns;
      cell = canvas.width / cols;
      rows = Math.ceil(canvas.height / (cell / 2)) + 1;
    };

    // brightness field 0..1 (1 = white)
    const blobs = [
      { x: 0.55, y: 0.22, r: 0.4, ax: 0.07, ay: 0.05, sp: 0.21, ph: 0.0 },
      { x: 0.28, y: 0.92, r: 0.4, ax: 0.06, ay: 0.04, sp: 0.17, ph: 1.7 },
      { x: 0.97, y: 0.82, r: 0.22, ax: 0.04, ay: 0.07, sp: 0.25, ph: 3.1 },
      { x: -0.02, y: 0.32, r: 0.14, ax: 0.04, ay: 0.05, sp: 0.19, ph: 4.4 },
    ];
    const field = (u: number, v: number, t: number) => {
      if (mode === "blobs") {
        let s = 0;
        for (const b of blobs) {
          const bx = b.x + Math.sin(t * b.sp + b.ph) * b.ax;
          const by = b.y + Math.cos(t * b.sp * 0.8 + b.ph) * b.ay;
          const dx = (u - bx) / b.r;
          const dy = (v - by) / (b.r * 0.85);
          s += Math.exp(-(dx * dx + dy * dy) * 1.6);
        }
        s += 0.08 * Math.sin(u * 7 + t * 0.4) * Math.cos(v * 6 - t * 0.3);
        return smooth(0.1, 1.05, s);
      }
      // dissolve: wavy edge, black above, white below
      const wave =
        0.1 * Math.sin(u * 7 + t * 0.8) +
        0.05 * Math.sin(u * 17 - t * 1.1) +
        0.03 * Math.cos(u * 3 + t * 0.4);
      const edge = 0.16 + wave;
      return smooth(edge, edge + 0.5, v);
    };

    // AM halftone on a staggered (45°) lattice: square dots whose size follows
    // the brightness. Dark areas read as small white specks, light areas as
    // small black specks between merged dots — the look in the recording.
    const draw = (time: number) => {
      const t = time / 1000;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      if (mode === "blobs") {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, h);
      }
      ctx.fillStyle = "#fff";
      const half = cell / 2;
      for (let j = 0; j < rows; j++) {
        const cy = j * half;
        const v = cy / h;
        const shift = j & 1 ? half : 0;
        for (let i = -1; i <= cols; i++) {
          const cx = i * cell + shift + half;
          const u = cx / w;
          let val = field(Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v)), t);
          if (mode === "dissolve") val = Math.min(1, Math.max(0, val + (hash(i, j) - 0.5) * 0.2 * (1 - Math.abs(val * 2 - 1))));
          if (val <= 0.02) continue;
          const side = val >= 0.98 ? cell : cell * Math.min(1, Math.sqrt(val) * 0.72 + (val > 0.6 ? (val - 0.6) * 0.75 : 0));
          ctx.fillRect(cx - side / 2, cy - side / 2, side, side);
        }
      }
    };

    let last = 0;
    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible) return;
      if (time - last < 50) return; // ~20fps is plenty for a slow drift
      last = time;
      draw(time);
    };

    resize();
    draw(0);
    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    ro.observe(canvas);
    const io = new IntersectionObserver((e) => (visible = e[0]?.isIntersecting ?? true));
    io.observe(canvas);
    if (!reduce) raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, [mode, columns]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
