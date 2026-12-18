"use client";

import { useEffect, useRef } from "react";

interface PetalConfig {
  id: number;
  left: string;
  top: string;
  size: number;
  baseRotate: number;
  speedY: number;
  speedX: number;
  speedRotate: number;
  opacity: number;
}

const PETALS: PetalConfig[] = [
  { id: 1, left: "44%", top: "14%", size: 34, baseRotate: -18, speedY: 68, speedX: -42, speedRotate: 35, opacity: 0.55 },
  { id: 2, left: "58%", top: "10%", size: 26, baseRotate: 28, speedY: 92, speedX: 34, speedRotate: -48, opacity: 0.45 },
  { id: 3, left: "72%", top: "22%", size: 40, baseRotate: 42, speedY: 54, speedX: 52, speedRotate: 28, opacity: 0.5 },
  { id: 4, left: "40%", top: "42%", size: 24, baseRotate: -45, speedY: 110, speedX: -36, speedRotate: -55, opacity: 0.42 },
  { id: 5, left: "66%", top: "48%", size: 30, baseRotate: 15, speedY: 80, speedX: 44, speedRotate: 40, opacity: 0.48 },
  { id: 6, left: "52%", top: "64%", size: 22, baseRotate: -10, speedY: 120, speedX: -24, speedRotate: -32, opacity: 0.38 },
  { id: 7, left: "78%", top: "58%", size: 28, baseRotate: 64, speedY: 74, speedX: 28, speedRotate: 50, opacity: 0.4 },
];

export default function ScrollFlower() {
  const containerRef = useRef<HTMLDivElement>(null);
  const flowerRef = useRef<HTMLImageElement>(null);
  const petalRefs = useRef<(SVGSVGElement | null)[]>([]);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReducedMotion) return;

    let rafId = 0;

    const updatePositions = () => {
      rafId = 0;
      const container = containerRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      // Normalized scroll progress (-1 to +1) as the section moves through viewport
      const progress = Math.max(
        -1,
        Math.min(1.5, (vh - rect.top) / (vh + rect.height))
      );
      const offset = progress - 0.5;

      if (flowerRef.current) {
        const ty = offset * 48;
        const rot = offset * 6.5;
        const scale = 1 + Math.abs(offset) * 0.025;
        flowerRef.current.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
      }

      petalRefs.current.forEach((el, idx) => {
        if (!el) return;
        const cfg = PETALS[idx];
        const x = offset * cfg.speedX;
        const y = offset * cfg.speedY;
        const r = cfg.baseRotate + offset * cfg.speedRotate;
        el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${r.toFixed(2)}deg)`;
      });
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updatePositions);
      }
    };

    updatePositions();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div ref={containerRef} className="about__flower-layer" aria-hidden="true">
      <img
        ref={flowerRef}
        className="about__flower"
        src="/images/flower.png"
        alt=""
      />

      {PETALS.map((petal, idx) => (
        <svg
          key={petal.id}
          ref={(el) => {
            petalRefs.current[idx] = el;
          }}
          viewBox="0 0 48 64"
          width={petal.size}
          height={(petal.size * 64) / 48}
          className="about__petal"
          style={{
            left: petal.left,
            top: petal.top,
            opacity: petal.opacity,
            transform: `rotate(${petal.baseRotate}deg)`,
          }}
        >
          <defs>
            <linearGradient
              id={`petal-grad-${petal.id}`}
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#111111" stopOpacity="0.85" />
              <stop offset="60%" stopColor="#555555" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#999999" stopOpacity="0.15" />
            </linearGradient>
          </defs>
          <path
            d="M24 2 C37 14, 44 34, 24 62 C4 34, 11 14, 24 2 Z"
            fill={`url(#petal-grad-${petal.id})`}
          />
          <path
            d="M24 8 C25 24, 25 40, 24 56"
            stroke="#000000"
            strokeOpacity="0.22"
            strokeWidth="1"
            fill="none"
          />
        </svg>
      ))}
    </div>
  );
}
